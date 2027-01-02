import { describe, expect, it } from 'vitest'

import { snapshotFromGame } from '../../src/campaign/game-state'
import { createGame, type Game } from '../../src/domain/core'
import { legalCommands } from '../../src/domain/legal-commands'
import { deriveItemRng } from '../../src/domain/random'
import { resolveSwapTurn } from '../../src/domain/recording'
import { attemptResult } from '../../src/domain/scoring'
import { levels } from '../../src/levels/campaign'
import { seedForRun } from '../../src/simulation/simulator'
import { choosePolicyCommand, normalizeCombinationParameters } from '../../src/solver/policies'
import { runPolicyAssessment, summarizePolicyEvents } from '../../src/solver/policy-runner'
import {
  evaluateVisibleCommand,
  specialPairPotential,
  type VisiblePolicyGame,
  visiblePolicyState,
} from '../../src/solver/policy-scoring'
import { levelFingerprint, stableDigest } from '../../src/verification/fingerprint'
import { boardLayout, createFixture, type Fixture,makeLevel, verticalTopology } from './fixtures'

const DEADLOCK = [
  'R B G Y R B G Y',
  'B G Y R B G Y R',
  'G Y R B G Y R B',
  'Y R B G Y R B G',
  'R B G Y R B G Y',
  'B G Y R B G Y R',
  'G Y R B G Y R B',
  'Y R B G Y R B G',
] as const

function deadlockWith(overrides: Readonly<Record<string, string>>): string[] {
  const grid = DEADLOCK.map(row => row.split(' '))
  for (const [key, token] of Object.entries(overrides)) {
    const [rowText, columnText] = key.split(',')
    grid[Number(rowText)]![Number(columnText)] = token
  }
  return grid.map(row => row.join(' '))
}

function swapAt(fixture: Fixture, firstRow: number, firstColumn: number, secondRow: number, secondColumn: number) {
  return {
    first: { index: fixture.index(firstRow, firstColumn), id: fixture.idAt(firstRow, firstColumn) },
    second: { index: fixture.index(secondRow, secondColumn), id: fixture.idAt(secondRow, secondColumn) },
  }
}

function swappedVisible(state: VisiblePolicyGame, firstIndex: number, secondIndex: number): VisiblePolicyGame {
  const board = [...state.board]
  board[firstIndex] = state.board[secondIndex] ?? null
  board[secondIndex] = state.board[firstIndex] ?? null
  return { ...state, board }
}

const UNIT_PARAMETERS = { samples: 1, setupDepth: 2, beamWidth: 4 } as const

describe('[architectural-invariant] shared policy assessment contract', () => {
  const level = levels[0]!

  it('shares openings, records replayable commands and deterministic terminal digests', () => {
    const options = {
      split: 'evaluation' as const,
      runs: 1,
      decisionSeeds: 1,
      policies: ['random', 'special', 'combination'] as const,
      combination: UNIT_PARAMETERS,
      revision: 'test-revision',
      engineFingerprint: 'test-engine',
      sourceFingerprint: 'test-source',
    }
    const report = runPolicyAssessment([level], options)
    expect(report.seedAware).toBe(false)
    expect(report.policyVersion).toBe(1)
    expect(report.revision).toBe('test-revision')
    expect(report.engineFingerprint).toBe('test-engine')
    expect(report.sourceFingerprint).toBe('test-source')
    expect(report.levels).toHaveLength(1)
    const levelReport = report.levels[0]!
    expect(levelReport.level).toBe(level.id)
    expect(levelReport.levelFingerprint).toBe(levelFingerprint(level))
    expect(levelReport.openings).toHaveLength(1)
    expect(levelReport.pairs).toHaveLength(3)
    expect(levelReport.attempts).toHaveLength(3)
    const seed = seedForRun(level.seed, 'evaluation', 0)
    const opening = createGame(seed, level)
    const openingDigest = stableDigest(visiblePolicyState(opening))
    for (const attempt of levelReport.attempts) {
      expect(attempt.seed).toBe(seed)
      expect(attempt.run).toBe(0)
      expect(attempt.openingDigest).toBe(openingDigest)
      expect(attempt.decisionSeedIndex).toBe(0)
      expect(attempt.status === 'won' || attempt.status === 'lost').toBe(true)
      expect(attempt.spareMoves).toBe(attempt.status === 'won' ? attempt.movesLeft : null)
      let replayed = createGame(attempt.seed, level)
      for (const move of attempt.commands) {
        expect(move.accepted).toBe(true)
        expect(move.command.first.id).toBe(replayed.board[move.command.first.index]?.id)
        expect(move.command.second.id).toBe(replayed.board[move.command.second.index]?.id)
        expect(move.axis).toBe(Math.floor(move.firstIndex / 8) === Math.floor(move.secondIndex / 8) ? 'horizontal' : 'vertical')
        expect(move.activationOrigin).toBe(move.secondIndex)
        replayed = resolveSwapTurn(replayed, move.command).game
      }
      expect(stableDigest({ snapshot: snapshotFromGame(replayed), status: replayed.status, result: replayed.result })).toBe(attempt.finalDigest)
      expect(stableDigest({ seed: replayed.seed, itemRng: replayed.itemRng })).toBe(attempt.rngDigest)
      expect(attemptResult(replayed).score).toBe(attempt.score)
      expect(attemptResult(replayed).stars).toBe(attempt.stars)
      expect(attempt.shuffles).toBe(replayed.shuffles)
      expect(attempt.objectiveShortfall).toBe(attempt.objective.targetRemaining + attempt.objective.jellyRemaining + attempt.objective.frostingRemaining)
      expect(attempt.movesUsed).toBe(level.moves - attempt.movesLeft)
    }
    for (const policy of options.policies) {
      const openingReport = levelReport.openings[0]!.policies[policy]
      expect(openingReport?.attempts).toBe(1)
      expect(openingReport?.decisionOutcomes).toHaveLength(1)
      const summary = levelReport.policies[policy]!
      expect(summary.attempts).toBe(1)
      expect(summary.validAttempts).toBe(1)
      expect(summary.wins + summary.losses).toBe(1)
      expect(summary.winRate).toBe(summary.wins / 1)
      expect(summary.engineFailures).toBe(0)
      expect(summary.timeouts).toBe(0)
      expect(summary.inconclusive).toBe(0)
      expect(summary.movesSpent).toBe(levelReport.attempts.find(attempt => attempt.policy === policy)!.movesUsed)
      expect(summary.setupConversions).toBeLessThanOrEqual(summary.setupAttempts)
      expect(summary.progressPerCombo).toBe(summary.comboActivations ? summary.comboObjectiveProgress / summary.comboActivations : null)
      expect(summary.creationsByType).toEqual(levelReport.attempts.find(attempt => attempt.policy === policy)!.creationsByType)
      expect(summary.openingWinRateStdDev).toBe(0)
    }
    for (const pair of levelReport.pairs) {
      expect(pair.pairedAttempts).toBe(1)
      expect(pair.validPairs).toBe(1)
      expect(pair.bothWins + pair.leftOnlyWins + pair.rightOnlyWins + pair.neitherWins).toBe(1)
    }
    expect(runPolicyAssessment([level], options)).toEqual(report)
  })

  it('reports loss, engine failure and timeout separately', () => {
    const playable = Array<boolean>(64).fill(false)
    playable[0] = true
    const failing = makeLevel({ topology: verticalTopology(playable), targetCount: 1, moves: 5 })
    const failingReport = runPolicyAssessment([failing], {
      split: 'calibration', runs: 1, decisionSeeds: 1, policies: ['random', 'special', 'combination'],
      combination: UNIT_PARAMETERS,
    })
    for (const policy of ['random', 'special', 'combination'] as const) {
      expect(failingReport.levels[0]!.policies[policy]).toMatchObject({
        attempts: 1, validAttempts: 0, wins: 0, losses: 0, engineFailures: 1, timeouts: 0, inconclusive: 0, winRate: null,
      })
    }
    expect(failingReport.levels[0]!.pairs[0]).toMatchObject({ validPairs: 0 })

    const losing = makeLevel({ moves: 1, targetCount: 500 })
    const losingReport = runPolicyAssessment([losing], {
      split: 'evaluation', runs: 1, decisionSeeds: 1, policies: ['random', 'special', 'combination'],
      combination: UNIT_PARAMETERS,
    })
    for (const policy of ['random', 'special', 'combination'] as const) {
      expect(losingReport.levels[0]!.policies[policy]).toMatchObject({
        attempts: 1, validAttempts: 1, wins: 0, losses: 1, engineFailures: 0, timeouts: 0, inconclusive: 0, winRate: 0,
      })
    }
    expect(losingReport.levels[0]!.attempts.every(attempt => attempt.status === 'lost' && attempt.spareMoves === null)).toBe(true)

    const timedOut = runPolicyAssessment([losing], {
      split: 'evaluation', runs: 1, decisionSeeds: 1, policies: ['combination'], maxSearchCost: 1,
      combination: UNIT_PARAMETERS,
    })
    expect(timedOut.levels[0]!.policies.combination).toMatchObject({
      attempts: 1, validAttempts: 0, wins: 0, losses: 0, engineFailures: 0, timeouts: 1, inconclusive: 0, winRate: null,
    })
    expect(timedOut.levels[0]!.attempts[0]).toMatchObject({ status: 'timeout', commands: [], movesUsed: 0 })
  })

  it('groups attempts by opening seed with decision spread and Wilson uncertainty', () => {
    const losing = makeLevel({ moves: 2, targetCount: 500 })
    const report = runPolicyAssessment([losing], {
      split: 'evaluation', start: 1, runs: 2, decisionSeeds: 3, policies: ['random', 'special'], combination: UNIT_PARAMETERS,
    })
    const levelReport = report.levels[0]!
    expect(levelReport.attempts).toHaveLength(12)
    expect(levelReport.openings).toHaveLength(2)
    for (const [index, opening] of levelReport.openings.entries()) {
      expect(opening.seed).toBe(seedForRun(losing.seed, 'evaluation', index + 1))
      expect(opening.policies.random?.attempts).toBe(3)
      expect(opening.policies.random?.decisionOutcomes).toEqual([0, 0, 0])
      expect(opening.policies.random?.decisionOutcomeSpread).toBe(0)
      expect(opening.policies.random?.wilson95[0]).toBeLessThanOrEqual(opening.policies.random!.wilson95[1])
      expect(opening.policies.special?.attempts).toBe(3)
    }
    expect(levelReport.pairs).toEqual([
      { left: 'random', right: 'special', pairedAttempts: 6, validPairs: 6, bothWins: 0, leftOnlyWins: 0, rightOnlyWins: 0, neitherWins: 6 },
    ])
    const seeds = new Set(levelReport.attempts.map(attempt => attempt.seed))
    expect(seeds.size).toBe(2)
    for (const seed of seeds) {
      const decisionSeeds = levelReport.attempts.filter(attempt => attempt.seed === seed).map(attempt => attempt.decisionSeed)
      expect(new Set(decisionSeeds).size).toBe(3)
    }
    expect(levelReport.policies.random).toMatchObject({
      attempts: 6, validAttempts: 6, wins: 0, losses: 6, engineFailures: 0, timeouts: 0, inconclusive: 0,
      winRate: 0, medianSpareMovesOnWins: null, meanSpareMovesOnWins: null,
      overHalfLeftWins: 0, shareOfValidAttemptsWithOverHalfLeft: 0, shareOfWinsWithOverHalfLeft: null,
    })
    expect(levelReport.policies.random?.openingWinRateStdDev).toBe(0)
    expect(levelReport.policies.random?.openingWinRateStdError).toBe(0)
    expect(levelReport.policies.special).toMatchObject({ attempts: 6, validAttempts: 6, wins: 0, losses: 6 })
  })
})

describe('[reference-conformance] random legal-move policy', () => {
  it('samples uniformly over directed legal commands with a reproducible stream', () => {
    const fixture = createFixture({ layout: deadlockWith({ '3,3': 'G:h', '3,4': 'Y:v' }) })
    const visible = visiblePolicyState(fixture.game)
    const commands = [...legalCommands(visible)]
    expect(commands).toHaveLength(2)
    expect(commands.map(command => `${command.first.index}->${command.second.index}`)).toEqual(['27->28', '28->27'])
    const seen = new Set<string>()
    for (let seed = 1; seed <= 80; seed++) {
      const first = choosePolicyCommand('random', visible, seed, { turn: 0 })
      const again = choosePolicyCommand('random', visible, seed, { turn: 0 })
      expect(first).toEqual(again)
      expect(first.searchCost).toBe(2)
      expect(first.mode).toBe('ordinary')
      expect(first.command).toBeDefined()
      seen.add(`${first.command!.first.index}->${first.command!.second.index}`)
    }
    expect([...seen].sort()).toEqual(['27->28', '28->27'])
  })

  it('returns no command without a legal move or outside a playing game', () => {
    const empty = createFixture({ layout: Array<string>(8).fill('# # # # # # # #') })
    expect([...legalCommands(empty.game)]).toEqual([])
    expect(choosePolicyCommand('random', visiblePolicyState(empty.game), 7, { turn: 0 })).toMatchObject({
      command: undefined, randomState: 7, searchCost: 0, mode: 'ordinary',
    })
    const fixture = createFixture({ layout: deadlockWith({ '3,3': 'G:h', '3,4': 'Y:v' }) })
    for (const status of ['won', 'lost', 'failed'] as const) {
      const terminal: Game = { ...fixture.game, status }
      expect(choosePolicyCommand('random', visiblePolicyState(terminal), 7, { turn: 0 }).command).toBeUndefined()
    }
  })
})

describe('[reference-conformance] special-seeking policy', () => {
  it('prefers creating a special from a four-match over an ordinary triple', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '0,0': 'G', '0,1': 'Y', '0,2': 'G', '0,3': 'G',
        '1,1': 'G',
        '6,0': 'G', '6,1': 'Y', '6,2': 'G', '7,1': 'G',
      }),
    })
    const visible = visiblePolicyState(fixture.game)
    const four = swapAt(fixture, 0, 1, 1, 1)
    const triple = swapAt(fixture, 0, 0, 0, 1)
    const fourEvaluation = evaluateVisibleCommand(visible, four)
    const tripleEvaluation = evaluateVisibleCommand(visible, triple)
    expect(fourEvaluation.creations.vertical).toBe(1)
    expect(tripleEvaluation.creations).toEqual({})
    expect(tripleEvaluation.matchCells).toBeGreaterThanOrEqual(3)
    expect(fourEvaluation.specialScore).toBeGreaterThan(tripleEvaluation.specialScore)
    const choice = choosePolicyCommand('special', visible, 99, { turn: 0 })
    expect(choice.command).toEqual(four)
    expect(choice.mode).toBe('ordinary')
    expect(choosePolicyCommand('special', visible, 99, { turn: 0 })).toEqual(choice)
  })

  it('handles a five-match containing an existing special and counts events once', () => {
    const wrappedFive = createFixture({
      layout: boardLayout({
        '2,1': 'B:w',
        '3,1': 'G', '3,2': 'B', '3,3': 'B', '3,4': 'B', '3,5': 'B',
      }),
    })
    const visible = visiblePolicyState(wrappedFive.game)
    const command = swapAt(wrappedFive, 2, 1, 3, 1)
    const evaluation = evaluateVisibleCommand(visible, command)
    expect(evaluation.creations).toEqual({ bomb: 1 })
    expect(evaluation.activations).toEqual({ wrapped: 1 })
    expect(choosePolicyCommand('special', visible, 1, { turn: 0 }).command).toEqual(command)
    const resolved = resolveSwapTurn(wrappedFive.game, command)
    const events = resolved.recording.events
    const creationEvents = events.filter(event => event.kind === 'creation')
    expect(creationEvents).toHaveLength(1)
    const creation = creationEvents[0]!
    expect(creation.kind).toBe('creation')
    expect(creation.special).toBe('bomb')
    expect(wrappedFive.game.board.some(occupant => occupant?.id === creation.occupantId)).toBe(true)
    const summary = summarizePolicyEvents(events)
    expect(summary.creationsByType).toEqual({ bomb: 1 })
    expect(summary.activationsByType).toEqual({ wrapped: 1 })
  })
})

describe('[reference-conformance] combination-seeking policy', () => {
  it.each([
    ['bomb + wrapped', { '3,3': 'G:b', '3,4': 'Y:w' }, 'bomb-wrapped'],
    ['bomb + striped', { '3,3': 'G:b', '3,4': 'Y:h' }, 'bomb-striped'],
    ['striped + wrapped', { '3,3': 'G:h', '3,4': 'Y:w' }, 'wrapped-striped'],
    ['wrapped + wrapped', { '3,3': 'G:w', '3,4': 'Y:w' }, 'double-wrapped'],
    ['bomb + bomb', { '3,3': 'G:b', '3,4': 'Y:b' }, 'double-bomb'],
    ['fish + wrapped', { '3,3': 'G:f', '3,4': 'Y:w' }, 'fish-wrapped'],
    ['fish + striped', { '3,3': 'G:f', '3,4': 'Y:h' }, 'fish-striped'],
    ['fish + fish', { '3,3': 'G:f', '3,4': 'Y:f' }, 'double-fish'],
    ['bomb + fish', { '3,3': 'G:b', '3,4': 'Y:f' }, 'bomb-fish'],
  ] as const)('activates an immediate %s combination from both origins', (_name, overrides, expectedKind) => {
    const fixture = createFixture({ layout: deadlockWith(overrides) })
    const visible = visiblePolicyState(fixture.game)
    const commands = [...legalCommands(visible)]
    const pairCommands = commands.filter(command => {
      const left = visible.board[command.first.index]
      const right = visible.board[command.second.index]
      return left?.special && right?.special
    })
    expect(pairCommands).toHaveLength(2)
    for (const command of pairCommands) {
      expect(evaluateVisibleCommand(visible, command).combo?.kind).toBe(expectedKind)
    }
    const choice = choosePolicyCommand('combination', visible, 12, { turn: 0, combination: UNIT_PARAMETERS })
    expect(choice.mode).toBe('immediate-combo')
    expect(choice.command && pairCommands.map(command => `${command.first.index}->${command.second.index}`).includes(`${choice.command.first.index}->${choice.command.second.index}`)).toBe(true)
    expect(choosePolicyCommand('combination', visible, 12, { turn: 0, combination: UNIT_PARAMETERS })).toEqual(choice)
  })

  it('compares both activation origins using directional combination footprints', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,3': 'G:w', '3,4': 'Y:w',
        '1,1': 'G:jelly1', '2,1': 'Y:jelly1', '3,1': 'R:jelly1', '4,1': 'B:jelly1', '5,1': 'G:jelly1',
      }),
    })
    const visible = visiblePolicyState(fixture.game)
    const forward = swapAt(fixture, 3, 3, 3, 4)
    const reverse = swapAt(fixture, 3, 4, 3, 3)
    expect(evaluateVisibleCommand(visible, reverse).combo!.score).toBeGreaterThan(evaluateVisibleCommand(visible, forward).combo!.score)
    expect(choosePolicyCommand('combination', visible, 1, { turn: 0, combination: UNIT_PARAMETERS })).toMatchObject({
      command: reverse, mode: 'immediate-combo',
    })
  })

  it('chooses a setup that sacrifices immediate progress when it enables a combination', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '2,1': 'Y', '3,1': 'G:h', '3,2': 'Y', '3,3': 'R:w', '4,1': 'Y',
      }),
    })
    const visible = visiblePolicyState(fixture.game)
    const setup = swapAt(fixture, 3, 1, 3, 2)
    const immediate = swapAt(fixture, 2, 2, 2, 3)
    expect(evaluateVisibleCommand(visible, setup).combinationScore).toBeLessThan(evaluateVisibleCommand(visible, immediate).combinationScore)
    const choice = choosePolicyCommand('combination', visible, 12345, { turn: 0, combination: UNIT_PARAMETERS })
    expect(choice.command).toEqual(setup)
    expect(choice.mode).toBe('setup')
    const resolved = resolveSwapTurn(fixture.game, choice.command!)
    const after = visiblePolicyState(resolved.game)
    expect(after.board[26]?.special).toBe('horizontal')
    expect(after.board[27]?.special).toBe('wrapped')
    const next = choosePolicyCommand('combination', after, choice.randomState, { turn: 1, combination: UNIT_PARAMETERS })
    expect(next.mode).toBe('immediate-combo')
    expect(next.command && [next.command.first.index, next.command.second.index].sort()).toEqual([26, 27])
  })

  it('does not count a setup whose intended partner is destroyed by the resolving cascade', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '3,0': 'Y', '3,1': 'Y:w', '3,2': 'G', '3,3': 'Y', '3,4': 'R',
        '2,2': 'Y',
        '4,2': 'R:w',
      }),
    })
    const visible = visiblePolicyState(fixture.game)
    const apparent = swapAt(fixture, 3, 1, 3, 2)
    const partnerId = fixture.idAt(4, 2)
    const triggerId = fixture.idAt(3, 1)
    expect(specialPairPotential(swappedVisible(visible, apparent.first.index, apparent.second.index))).toBeGreaterThan(0)
    const resolved = resolveSwapTurn(fixture.game, apparent)
    const after = visiblePolicyState(resolved.game)
    expect(after.board.some(occupant => occupant?.id === partnerId || occupant?.id === triggerId)).toBe(false)
    expect([...legalCommands(after)].filter(command => after.board[command.first.index]?.special && after.board[command.second.index]?.special)).toEqual([])
    const choice = choosePolicyCommand('combination', visible, 12345, {
      turn: 0, combination: { samples: 1, setupDepth: 2, beamWidth: 8 },
    })
    expect(choice.mode).toBe('ordinary')
    expect(choice.command).not.toEqual(apparent)
  })
})

describe('[architectural-invariant] visible policies ignore hidden streams', () => {
  it('chooses identical actions when only seed, refill RNG, nextId, result or shuffle fields change', () => {
    const fixture = createFixture({
      layout: deadlockWith({
        '2,1': 'Y', '3,1': 'G:h', '3,2': 'Y', '3,3': 'R:w', '4,1': 'Y',
      }),
    })
    const visible = visiblePolicyState(fixture.game)
    const alteredSeed = (fixture.game.seed + 777) >>> 0
    const altered: Game = {
      ...fixture.game,
      seed: alteredSeed,
      itemRng: deriveItemRng(alteredSeed),
      nextId: fixture.game.nextId + 50,
      shuffles: 12,
      result: { levelId: fixture.level.id, score: 999, stars: 3, movesRemaining: 0 },
    }
    expect(visible).not.toHaveProperty('seed')
    expect(visible).not.toHaveProperty('itemRng')
    expect(visible).not.toHaveProperty('nextId')
    expect(visible).not.toHaveProperty('result')
    expect(visible).not.toHaveProperty('shuffles')
    expect(visiblePolicyState(altered)).toEqual(visible)
    for (const policy of ['random', 'special', 'combination'] as const) {
      const parameters = normalizeCombinationParameters(UNIT_PARAMETERS)
      const base = choosePolicyCommand(policy, visible, 4242, { turn: 2, combination: parameters })
      const changed = choosePolicyCommand(policy, visiblePolicyState(altered), 4242, { turn: 2, combination: parameters })
      expect(changed).toEqual(base)
    }
  })
})
