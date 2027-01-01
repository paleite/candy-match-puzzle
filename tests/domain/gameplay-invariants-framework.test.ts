import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'

import { type BoosterInventory,emptyBoosterInventory } from '../../src/domain/boosters'
import type { Game } from '../../src/domain/core'
import { validateCommand } from '../../src/domain/interaction'
import { nextRandom } from '../../src/domain/random'
import { resolveSwapTurn } from '../../src/domain/recording'
import { groups } from '../../src/domain/specials'
import { levels } from '../../src/levels/campaign'
import type { Level } from '../../src/levels/schema'
import { gameMachine } from '../../src/machine/game-machine'
import { buildFailureArtifact,FailureArtifactSchema } from '../../src/verification/artifact'
import { DEFAULT_STRESS_MODES, runStressCampaign } from '../../src/verification/campaign'
import { canonicalJson, levelFingerprint } from '../../src/verification/fingerprint'
import { hasLegalSwap } from '../../src/verification/legal-swaps'
import { minimizeFailure, reproduceFailure, runScript } from '../../src/verification/replay'
import { VerifiedSession } from '../../src/verification/session'
import { choosePolicyCommand } from '../../src/verification/strategies'
import { boardLayout, createFixture } from './fixtures'

const INVENTORY: BoosterInventory = { hammer: 1, shuffle: 1, extraMoves: 1 }
const NO_INVENTORY: BoosterInventory = { ...emptyBoosterInventory }

function swapCommand(game: Game, firstIndex: number, secondIndex: number) {
  const first = game.board[firstIndex]
  const second = game.board[secondIndex]
  if (!first || !second) throw new Error('Swap probe requires two occupants')
  return {
    first: { index: firstIndex, id: first.id },
    second: { index: secondIndex, id: second.id },
  }
}

function makeSwapFixture() {
  return createFixture({
    layout: boardLayout({ '0,2': 'R', '1,1': 'R' }),
    seed: 11,
  })
}

function makeFourMatchFixture() {
  return createFixture({
    layout: boardLayout({ '0,2': 'R', '0,3': 'R', '1,1': 'R' }),
    seed: 19,
  })
}

function gameResources(game: Game) {
  return {
    board: game.board,
    jelly: game.jelly,
    frosting: game.frosting,
    chocolate: game.chocolate,
    overlay: game.overlay,
    seed: game.seed,
    itemRng: game.itemRng,
    nextId: game.nextId,
    moves: game.moves,
    remaining: game.remaining,
    score: game.score,
    result: game.result,
    shuffles: game.shuffles,
    status: game.status,
  }
}

describe('[verification-framework] ordinary swap invariants', () => {
  it('charges exactly one move for an accepted ordinary swap', () => {
    const fixture = makeSwapFixture()
    const command = swapCommand(fixture.game, fixture.index(0, 1), fixture.index(1, 1))
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: NO_INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const outcome = session.applyCommand({ kind: 'swap', command })
    expect(session.failureDetail()).toBeNull()
    expect(outcome.accepted).toBe(true)
    expect(session.game.moves).toBe(fixture.game.moves - 1)
    expect(session.game.score).toBeGreaterThanOrEqual(fixture.game.score)
    expect(session.game.remaining).toBeLessThanOrEqual(fixture.game.remaining)
    expect(session.game.result).toBeNull()
  })

  it('preserves gameplay resources and RNG for rejected swaps', () => {
    const fixture = makeSwapFixture()
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const before = session.game
    const nonAdjacent = swapCommand(before, fixture.index(0, 0), fixture.index(0, 3))
    const outcome = session.applyCommand({ kind: 'swap', command: nonAdjacent })
    expect(session.failureDetail()).toBeNull()
    expect(outcome.accepted).toBe(false)
    expect(canonicalJson(gameResources(session.game))).toBe(canonicalJson(gameResources(before)))
    expect(session.game.lastSwap).toEqual(before.lastSwap)
    expect(session.inventory).toEqual(INVENTORY)

    const adjacentNoMatch = swapCommand(session.game, fixture.index(0, 0), fixture.index(0, 1))
    expect(validateCommand(session.game, new Set(), adjacentNoMatch, 8)).toBe(false)
    const second = session.applyCommand({ kind: 'swap', command: adjacentNoMatch })
    expect(session.failureDetail()).toBeNull()
    expect(second.accepted).toBe(false)
    expect(canonicalJson(gameResources(session.game))).toBe(canonicalJson(gameResources(before)))
    expect(session.game.lastSwap?.failed).toBe(true)
    expect(session.inventory).toEqual(INVENTORY)
  })
})

describe('[verification-framework] booster invariants', () => {
  it('consumes accepted booster inventory exactly once and rejects reuse', () => {
    const fixture = makeSwapFixture()
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const before = session.game
    const extra = session.applyCommand({ kind: 'booster', command: { booster: 'extraMoves' } })
    expect(session.failureDetail()).toBeNull()
    expect(extra.accepted).toBe(true)
    expect(session.inventory).toEqual({ hammer: 1, shuffle: 1, extraMoves: 0 })
    expect(session.game.moves).toBe(before.moves + 3)
    expect(canonicalJson(gameResources(session.game).board)).toBe(canonicalJson(before.board))
    expect(session.game.seed).toBe(before.seed)
    expect(session.game.itemRng).toEqual(before.itemRng)

    const repeatedGame = session.game
    const repeated = session.applyCommand({ kind: 'booster', command: { booster: 'extraMoves' } })
    expect(session.failureDetail()).toBeNull()
    expect(repeated.accepted).toBe(false)
    expect(session.inventory).toEqual({ hammer: 1, shuffle: 1, extraMoves: 0 })
    expect(canonicalJson(gameResources(session.game))).toBe(canonicalJson(gameResources(repeatedGame)))
  })

  it('accepts hammer and shuffle once while rejecting invalid or empty boosters', () => {
    const hammerFixture = makeSwapFixture()
    const hammerSession = new VerifiedSession({
      level: hammerFixture.level,
      initialGame: hammerFixture.game,
      inventory: INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const target = hammerSession.game.board[hammerFixture.index(0, 0)]!
    const hammer = hammerSession.applyCommand({
      kind: 'booster',
      command: { booster: 'hammer', target: { index: hammerFixture.index(0, 0), id: target.id } },
    })
    expect(hammerSession.failureDetail()).toBeNull()
    expect(hammer.accepted).toBe(true)
    expect(hammerSession.inventory.hammer).toBe(0)
    expect(hammerSession.game.board.some(occupant => occupant?.id === target.id)).toBe(false)
    expect(hammerSession.game.moves).toBe(hammerFixture.game.moves)

    const afterHammer = hammerSession.game
    const secondHammer = hammerSession.applyCommand({
      kind: 'booster',
      command: { booster: 'hammer', target: { index: hammerFixture.index(0, 1), id: afterHammer.board[hammerFixture.index(0, 1)]!.id } },
    })
    expect(hammerSession.failureDetail()).toBeNull()
    expect(secondHammer.accepted).toBe(false)
    expect(hammerSession.inventory.hammer).toBe(0)
    expect(canonicalJson(gameResources(hammerSession.game))).toBe(canonicalJson(gameResources(afterHammer)))

    const shuffleFixture = createFixture({ layout: boardLayout({ '0,2': 'R', '1,1': 'R' }), seed: 29 })
    const shuffleSession = new VerifiedSession({
      level: shuffleFixture.level,
      initialGame: shuffleFixture.game,
      inventory: INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const shuffle = shuffleSession.applyCommand({ kind: 'booster', command: { booster: 'shuffle' } })
    expect(shuffleSession.failureDetail()).toBeNull()
    expect(shuffle.accepted).toBe(true)
    expect(shuffleSession.inventory.shuffle).toBe(0)
    expect(canonicalJson(shuffleSession.game.board)).not.toBe(canonicalJson(shuffleFixture.game.board))
    expect(groups(shuffleSession.game.board, 8)).toEqual([])
    expect(hasLegalSwap(shuffleSession.game)).toBe(true)

    const afterShuffle = shuffleSession.game
    const secondShuffle = shuffleSession.applyCommand({ kind: 'booster', command: { booster: 'shuffle' } })
    expect(shuffleSession.failureDetail()).toBeNull()
    expect(secondShuffle.accepted).toBe(false)
    expect(shuffleSession.inventory.shuffle).toBe(0)
    expect(canonicalJson(gameResources(shuffleSession.game))).toBe(canonicalJson(gameResources(afterShuffle)))
  })

  it('preserves state for invalid hammer targets and no-inventory rejections', () => {
    const fixture = makeSwapFixture()
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: NO_INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const occupant = session.game.board[0]!
    const invalidTarget = session.applyCommand({
      kind: 'booster',
      command: { booster: 'hammer', target: { index: 0, id: occupant.id + 1 } },
    })
    expect(session.failureDetail()).toBeNull()
    expect(invalidTarget.accepted).toBe(false)
    expect(canonicalJson(gameResources(session.game))).toBe(canonicalJson(gameResources(fixture.game)))
    expect(session.inventory).toEqual(NO_INVENTORY)

    const noInventory = session.applyCommand({ kind: 'booster', command: { booster: 'extraMoves' } })
    expect(session.failureDetail()).toBeNull()
    expect(noInventory.accepted).toBe(false)
    expect(canonicalJson(gameResources(session.game))).toBe(canonicalJson(gameResources(fixture.game)))
    expect(session.inventory).toEqual(NO_INVENTORY)
  })

  it('machine integration spends one receipt per accepted booster and rejects without spending', () => {
    const fixture = makeSwapFixture()
    const extraActor = createActor(gameMachine, {
      input: { level: fixture.level, game: fixture.game, boosters: { ...INVENTORY } },
    }).start()
    extraActor.send({ type: 'USE_BOOSTER', command: { booster: 'extraMoves' } })
    const extraContext = extraActor.getSnapshot().context
    expect(extraContext.boosters).toEqual({ hammer: 1, shuffle: 1, extraMoves: 0 })
    expect(extraContext.boosterReceipts).toEqual([{ sequence: 1, booster: 'extraMoves' }])
    expect(extraContext.game.moves).toBe(fixture.game.moves + 3)
    extraActor.send({ type: 'PRESENTATION_COMPLETE', attempt: 0, turn: 1 })
    const afterExtra = extraContext.game
    extraActor.send({ type: 'USE_BOOSTER', command: { booster: 'extraMoves' } })
    const rejectedContext = extraActor.getSnapshot().context
    expect(rejectedContext.boosterError).toBe('no-inventory')
    expect(rejectedContext.boosters).toEqual({ hammer: 1, shuffle: 1, extraMoves: 0 })
    expect(rejectedContext.boosterReceipts).toHaveLength(1)
    expect(rejectedContext.game).toBe(afterExtra)
    extraActor.stop()

    const hammerActor = createActor(gameMachine, {
      input: { level: fixture.level, game: fixture.game, boosters: { ...INVENTORY } },
    }).start()
    const target = fixture.game.board[fixture.index(0, 0)]!
    hammerActor.send({ type: 'USE_BOOSTER', command: { booster: 'hammer', target: { index: fixture.index(0, 0), id: target.id } } })
    const hammerContext = hammerActor.getSnapshot().context
    expect(hammerContext.boosters).toEqual({ hammer: 0, shuffle: 1, extraMoves: 1 })
    expect(hammerContext.boosterReceipts).toEqual([{ sequence: 1, booster: 'hammer' }])
    expect(hammerContext.game.board.some(occupant => occupant?.id === target.id)).toBe(false)
    hammerActor.stop()
  })
})

describe('[verification-framework] identity preservation during conversion', () => {
  it('keeps the matched anchor occupant id when creating a special in place', () => {
    const fixture = makeFourMatchFixture()
    expect(groups(fixture.game.board, 8)).toEqual([])
    const beforeIds = new Set(fixture.game.board.flatMap(occupant => occupant ? [occupant.id] : []))
    const command = swapCommand(fixture.game, fixture.index(0, 1), fixture.index(1, 1))
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: NO_INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const outcome = session.applyCommand({ kind: 'swap', command })
    expect(session.failureDetail()).toBeNull()
    expect(outcome.accepted).toBe(true)
    const createdSpecials = session.game.board.flatMap(occupant => occupant?.special !== undefined ? [occupant] : [])
    expect(createdSpecials.length).toBeGreaterThan(0)
    expect(createdSpecials.some(occupant => beforeIds.has(occupant.id))).toBe(true)
  })
})

describe('[verification-framework] temporary wrapped lifecycle', () => {
  it('completes wrapped first and second blasts without orphaned temporary occupants', () => {
    const fixture = createFixture({
      layout: boardLayout({ '0,2': 'R', '1,1': 'R:w' }),
      seed: 23,
    })
    expect(groups(fixture.game.board, 8)).toEqual([])
    const command = swapCommand(fixture.game, fixture.index(0, 1), fixture.index(1, 1))
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: NO_INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const outcome = session.applyCommand({ kind: 'swap', command })
    expect(session.failureDetail()).toBeNull()
    expect(outcome.accepted).toBe(true)
    expect(session.game.status).toBe('playing')
    expect(session.game.board.some(occupant => occupant?.temporary !== undefined)).toBe(false)
  })
})

describe('[verification-framework] deterministic replay', () => {
  it('replays identical initial states and commands to identical traces in every mode', () => {
    const fixture = makeSwapFixture()
    const level = fixture.level
    const seed = 131
    const probe = new VerifiedSession({
      level,
      seed,
      inventory: NO_INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const commands = []
    let policySeed = 777
    while (probe.failureDetail() === null && probe.game.status === 'playing' && commands.length < 5) {
      const [value, nextSeed] = nextRandom(policySeed)
      policySeed = nextSeed
      const command = choosePolicyCommand(probe.game, 'random', value)
      if (!command) break
      const move = { kind: 'swap' as const, command }
      commands.push(move)
      probe.applyCommand(move)
    }
    expect(probe.failureDetail()).toBeNull()
    expect(commands.length).toBeGreaterThan(0)

    for (const mode of DEFAULT_STRESS_MODES) {
      const config = {
        level,
        seed,
        matchEligibility: mode,
        inventory: NO_INVENTORY,
        gitRevision: 'rev-test',
        engineFingerprint: 'engine-test',
      }
      const first = runScript(config, commands)
      const second = runScript(config, commands)
      expect(first.failureDetail()).toBeNull()
      expect(second.failureDetail()).toBeNull()
      expect(second.trace).toEqual(first.trace)
      expect(second.digest()).toBe(first.digest())
      expect(second.commands).toEqual(commands)
    }

    const baseline = runScript({ level, seed, inventory: NO_INVENTORY }, commands)
    const corrupted = [...baseline.trace]
    corrupted[0] = 'corrupted-digest'
    const mismatch = runScript({ level, seed, inventory: NO_INVENTORY }, commands, corrupted)
    expect(mismatch.failureDetail()?.invariant).toBe('deterministic-replay')
  })

  it('finds identical seeded runs through production resolveSwapTurn', () => {
    const fixture = makeSwapFixture()
    const command = swapCommand(fixture.game, fixture.index(0, 1), fixture.index(1, 1))
    const first = resolveSwapTurn(fixture.game, command)
    const second = resolveSwapTurn(fixture.game, command)
    expect(canonicalJson(first.game)).toBe(canonicalJson(second.game))
    expect(levelFingerprint(fixture.level)).toBe(levelFingerprint({ ...fixture.level }))
  })

  it('produces stable level fingerprints independent of object key order', () => {
    const fixture = makeSwapFixture()
    const level = fixture.level
    const reversed = Object.fromEntries(Object.entries(level).reverse()) as unknown as Level
    expect(levelFingerprint(reversed)).toBe(levelFingerprint(level))
    expect(levelFingerprint({ ...level, title: level.title + '!' })).not.toBe(levelFingerprint(level))
  })
})

describe('[verification-framework] failure artifacts, reproduction and minimization', () => {
  it('reproduces and minimizes a command-sequence failure artifact', () => {
    const fixture = makeSwapFixture()
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: INVENTORY,
      maxTicksPerTurn: 1,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    const rejectedSwap = session.applyCommand({
      kind: 'swap',
      command: swapCommand(session.game, fixture.index(0, 0), fixture.index(0, 3)),
    })
    expect(rejectedSwap.accepted).toBe(false)
    expect(session.failureDetail()).toBeNull()
    const invalidHammer = session.applyCommand({
      kind: 'booster',
      command: { booster: 'hammer', target: { index: 0, id: session.game.board[0]!.id + 1 } },
    })
    expect(invalidHammer.accepted).toBe(false)
    expect(session.failureDetail()).toBeNull()
    const accepted = session.applyCommand({
      kind: 'swap',
      command: swapCommand(session.game, fixture.index(0, 1), fixture.index(1, 1)),
    })
    expect(accepted.accepted).toBe(false)
    expect(session.failureDetail()?.invariant).toBe('bounded-event-processing')
    expect(session.failureDetail()?.commandIndex).toBe(2)
    expect(session.failureDetail()?.tick).toBe(0)
    expect(session.failureDetail()?.phase).toBe('transport')

    const artifact = buildFailureArtifact(session)
    expect(artifact.levelId).toBe(fixture.level.id)
    expect(artifact.levelFingerprint).toBe(levelFingerprint(fixture.level))
    expect(artifact.gitRevision).toBe('rev-test')
    expect(artifact.engineFingerprint).toBe('engine-test')
    expect(artifact.initialSeed).toBe(fixture.game.seed)
    expect(artifact.initialRngState).toEqual({ seed: fixture.game.seed, itemRng: fixture.game.itemRng })
    expect(artifact.commands).toHaveLength(3)
    expect(artifact.failingCommandIndex).toBe(2)
    expect(artifact.failedInvariant).toBe('bounded-event-processing')
    expect(artifact.boardState.resolution.tick).toBe(0)
    expect(artifact.eventHistory.length).toBeGreaterThan(0)
    expect(FailureArtifactSchema.parse(artifact)).toEqual(artifact)
    expect(FailureArtifactSchema.safeParse({ ...artifact, version: 2 }).success).toBe(false)

    const reproduction = reproduceFailure(artifact, fixture.level)
    expect(reproduction.reproduced).toBe(true)
    expect(reproduction.matchesArtifact).toBe(true)
    expect(reproduction.failure?.invariant).toBe('bounded-event-processing')

    const minimized = minimizeFailure(artifact, fixture.level)
    expect(minimized.reproduced).toBe(true)
    expect(minimized.originalCommands).toBe(3)
    expect(minimized.minimizedCommands).toBe(1)
    expect(minimized.removed).toBe(2)
    expect(minimized.artifact.commands).toHaveLength(1)
    expect(minimized.artifact.commands[0]?.kind).toBe('swap')
    const minimizedReproduction = reproduceFailure(minimized.artifact, fixture.level)
    expect(minimizedReproduction.reproduced).toBe(true)
    expect(minimizedReproduction.matchesArtifact).toBe(true)
  })

  it('reproduces an initial-state failure artifact with zero commands', () => {
    const fixture = createFixture({ layout: boardLayout({ '0,0': 'R', '0,1': 'R', '0,2': 'R' }) })
    const session = new VerifiedSession({
      level: fixture.level,
      initialGame: fixture.game,
      inventory: NO_INVENTORY,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    expect(session.failureDetail()?.invariant).toBe('unresolved-matches-on-settled-board')
    const artifact = buildFailureArtifact(session)
    expect(artifact.failingCommandIndex).toBe(-1)
    expect(artifact.commands).toEqual([])
    expect(artifact.failingPhase).toBe('initial')
    const reproduction = reproduceFailure(artifact, fixture.level)
    expect(reproduction.reproduced).toBe(true)
    expect(reproduction.matchesArtifact).toBe(true)
    const minimized = minimizeFailure(artifact, fixture.level)
    expect(minimized.reproduced).toBe(true)
    expect(minimized.minimizedCommands).toBe(0)
  })
})

describe('[verification-framework] seeded campaign stress runner', () => {
  it('runs selected levels across strategies and baseline/experimental modes with replay checks', () => {
    const level = levels[0]!
    const result = runStressCampaign({
      levels: [level],
      runs: 1,
      strategies: ['random'],
      modes: DEFAULT_STRESS_MODES,
      inventory: INVENTORY,
      probeBoosters: true,
      verifyReplay: true,
      maxFailures: 1,
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    expect(result.artifacts).toEqual([])
    expect(result.summary.attempts).toBe(3)
    expect(result.summary.failures).toBe(0)
    expect(result.summary.failureIndex).toEqual([])
    expect(result.summary.levels).toEqual([
      {
        levelId: level.id,
        levelFingerprint: levelFingerprint(level),
        attempts: 3,
        wins: result.summary.wins,
        losses: result.summary.losses,
        incomplete: 0,
        failures: 0,
      },
    ])
    expect(result.summary.wins + result.summary.losses).toBe(3)
  })

  it('emits a reproducible artifact when a configured limit fails an attempt', () => {
    const level = levels[0]!
    const result = runStressCampaign({
      levels: [level],
      runs: 1,
      strategies: ['random'],
      modes: [{ mode: 'baseline', threshold: 1 }],
      inventory: INVENTORY,
      probeBoosters: true,
      verifyReplay: true,
      maxFailures: 1,
      limits: { maxTicksPerTurn: 1 },
      gitRevision: 'rev-test',
      engineFingerprint: 'engine-test',
    })
    expect(result.summary.failures).toBe(1)
    expect(result.artifacts).toHaveLength(1)
    const failure = result.artifacts[0]!
    expect(failure.filename).toContain(`seed-${result.artifacts[0]!.artifact.initialSeed}`)
    expect(failure.artifact.failedInvariant).toBe('bounded-event-processing')
    expect(result.summary.failureIndex).toHaveLength(1)
    expect(result.summary.failureIndex[0]?.filename).toBe(failure.filename)
    const reproduction = reproduceFailure(failure.artifact, level)
    expect(reproduction.reproduced).toBe(true)
  })
})
