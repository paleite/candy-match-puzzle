import { describe, expect, it } from 'vitest'

import { gameFromState, snapshotFromGame } from '../../src/campaign/game-state'
import { clearAttempt, loadAttempt, saveAttempt } from '../../src/campaign/progress'
import {
  buildReplayExport,
  createWinningReplay,
  loadWinningReplays,
  REPLAY_ENGINE_REVISION,
  ReplayExportSchema,
  saveWinningReplays,
  type WinningReplay,
  WinningReplaySchema,
} from '../../src/campaign/replays'
import { createGame } from '../../src/domain/core'
import { isFailedSwapAttempt, type SwapCommand, validateCommand } from '../../src/domain/interaction'
import { resolveSwapTurn } from '../../src/domain/recording'
import { levels } from '../../src/levels/campaign'
import type { Level } from '../../src/levels/schema'
import { checkHumanReplay } from '../../src/simulation/replay-assessment'

const HUMAN_SEED = 3542734900
const HUMAN_SWAPS = [[35, 43], [45, 53], [27, 19], [27, 35], [37, 38], [52, 60]] as const

function withFakeStorage(run: () => void) {
  const storage = new Map<string, string>()
  const fakeStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value) },
    removeItem: (key: string) => { storage.delete(key) },
    clear: () => { storage.clear() },
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() { return storage.size },
  } as Storage
  const scope = globalThis as { localStorage?: Storage }
  const previous = scope.localStorage
  scope.localStorage = fakeStorage
  try {
    run()
  } finally {
    if (previous === undefined) delete scope.localStorage
    else scope.localStorage = previous
  }
}

function historicalLevel(current: Level): Level {
  return { ...current, moves: 10, starThresholds: [5325, 9836] }
}

function humanReplay(overrides: Partial<WinningReplay> = {}): WinningReplay {
  const current = levels[0]!
  const originalLevel = historicalLevel(current)
  const initialGame = createGame(HUMAN_SEED, originalLevel)
  const snapshot = snapshotFromGame(initialGame)
  let game = initialGame
  const swaps = HUMAN_SWAPS.map(([firstIndex, secondIndex]) => {
    const command: SwapCommand = {
      first: { index: firstIndex, id: game.board[firstIndex]!.id },
      second: { index: secondIndex, id: game.board[secondIndex]!.id },
    }
    game = resolveSwapTurn(game, command).game
    return { kind: 'swap' as const, command }
  })
  expect(game.status).toBe('won')
  expect(game.result).toMatchObject({ score: 47250, stars: 3, movesRemaining: 4 })
  return WinningReplaySchema.parse({
    version: 1,
    levelId: 'level-1',
    wonAt: '2027-01-01T21:31:44.188Z',
    initialGame: snapshot,
    moves: swaps,
    result: { score: 47250, stars: 3, movesRemaining: 4 },
    ...overrides,
  })
}

describe('[architectural-invariant] human replay compatibility across engine and budget changes', () => {
  it('validates the exported Level 1 human replay against historical definitions and current move budgets', () => {
    const current = levels[0]!
    const originalLevel = historicalLevel(current)
    const replay = humanReplay()
    expect(checkHumanReplay(replay, current, originalLevel)).toBe('fits')
    expect(checkHumanReplay(replay, { ...current, moves: 6 }, originalLevel)).toBe('fits')
    expect(checkHumanReplay(replay, { ...current, moves: 5 }, originalLevel)).toBe('overBudget')
    expect(checkHumanReplay({ ...replay, engineRevision: REPLAY_ENGINE_REVISION + 1 }, current, originalLevel)).toBe('engineChanged')
    expect(checkHumanReplay(replay, { ...current, targetCount: current.targetCount - 1 }, originalLevel)).toBe('levelChanged')
    expect(checkHumanReplay(replay, current, undefined)).toBe('levelChanged')
    expect(checkHumanReplay({ ...replay, moves: [...replay.moves, { kind: 'booster', command: { booster: 'extraMoves' } }] }, current, originalLevel)).toBe('boosterExcluded')
  })

  it('allows historical failed swap attempts and does not treat command count as move budget', () => {
    const current = levels[0]!
    const originalLevel = historicalLevel(current)
    const replay = humanReplay()
    const game = gameFromState(replay.initialGame, originalLevel)
    let failed: SwapCommand | undefined
    for (let index = 0; index < 64 && !failed; index++) {
      const first = game.board[index]
      if (!first) continue
      const neighbors = [index % 8 < 7 ? index + 1 : -1, index + 8 < 64 ? index + 8 : -1]
      for (const secondIndex of neighbors) {
        if (secondIndex < 0 || failed) continue
        const second = game.board[secondIndex]
        if (!second) continue
        const command: SwapCommand = { first: { index, id: first.id }, second: { index: secondIndex, id: second.id } }
        if (validateCommand(game, new Set(), command, 8)) continue
        if (isFailedSwapAttempt(game, new Set(), command, 8)) failed = command
      }
    }
    expect(failed).toBeDefined()
    if (!failed) return
    const extended = { ...replay, moves: [{ kind: 'swap' as const, command: failed }, ...replay.moves] }
    expect(checkHumanReplay(extended, current, originalLevel)).toBe('fits')
    expect(checkHumanReplay(extended, { ...current, moves: 5 }, originalLevel)).toBe('overBudget')
  })
})

describe('[architectural-invariant] replay engine revision persistence and legacy parsing', () => {
  it('stamps new replays and exports while parsing unversioned historical exports', () => {
    const replay = humanReplay({ engineRevision: REPLAY_ENGINE_REVISION })
    const exported = JSON.parse(buildReplayExport([replay])) as Record<string, unknown>
    expect(exported.engineRevision).toBe(REPLAY_ENGINE_REVISION)
    const parsed = ReplayExportSchema.parse(exported)
    expect(parsed.replays[0]?.engineRevision).toBe(REPLAY_ENGINE_REVISION)

    const legacy = humanReplay()
    delete (legacy as { engineRevision?: number }).engineRevision
    const legacyExport = { version: 1, exportedAt: '2027-01-01T21:33:15.593Z', levels: { 'level-1': levels[0]! }, replays: [legacy] }
    expect(ReplayExportSchema.parse(legacyExport).replays[0]?.engineRevision).toBeUndefined()
  })

  it('creates versioned winning replays and preserves legacy stored replays', () => {
    withFakeStorage(() => {
      const initial = createGame(HUMAN_SEED, levels[0])
      const created = createWinningReplay('level-1', initial, [], { levelId: 'level-1', score: 12000, stars: 3, movesRemaining: 2 })
      expect(created.engineRevision).toBe(REPLAY_ENGINE_REVISION)
      const legacy = humanReplay()
      delete (legacy as { engineRevision?: number }).engineRevision
      expect(saveWinningReplays([legacy, created])).toBe(true)
      const loaded = loadWinningReplays()
      expect(loaded.storageFailed).toBe(false)
      expect(loaded.replays).toHaveLength(2)
      expect(loaded.replays[0]?.engineRevision).toBeUndefined()
      expect(loaded.replays[1]?.engineRevision).toBe(REPLAY_ENGINE_REVISION)
    })
  })

  it('restores a saved tracked attempt with its replay and finishes the same winning run', () => {
    withFakeStorage(() => {
      const current = levels[0]!
      const originalLevel = historicalLevel(current)
      const initial = createGame(HUMAN_SEED, originalLevel)
      let game = initial
      let savedGame = initial
      const moves: { kind: 'swap'; command: SwapCommand }[] = []
      for (const [firstIndex, secondIndex] of HUMAN_SWAPS) {
        const command: SwapCommand = {
          first: { index: firstIndex, id: game.board[firstIndex]!.id },
          second: { index: secondIndex, id: game.board[secondIndex]!.id },
        }
        game = resolveSwapTurn(game, command).game
        moves.push({ kind: 'swap', command })
        if (moves.length === 2) {
          savedGame = game
          expect(saveAttempt(game, { initial, moves: [...moves] })).toBe(true)
        }
      }
      const loaded = loadAttempt()
      expect(loaded).not.toBeNull()
      if (!loaded) return
      expect(loaded.game.board).toEqual(savedGame.board)
      expect(loaded.replay?.moves).toEqual(moves.slice(0, 2))
      expect(loaded.replay?.initial.board).toEqual(initial.board)
      expect(loaded.replay?.initial.nextId).toBe(initial.nextId)
      let resumed = loaded.game
      for (const move of moves.slice(2)) resumed = resolveSwapTurn(resumed, move.command).game
      expect(resumed.status).toBe('won')
      expect(resumed.result).toMatchObject({ score: 47250, stars: 3, movesRemaining: 4 })
      expect(clearAttempt()).toBe(true)
    })
  })

  it('rejects active attempts recorded under an incompatible engine revision and restores compatible ones', () => {
    withFakeStorage(() => {
      const level = levels[0]!
      const game = createGame(HUMAN_SEED, level)
      expect(saveAttempt(game, { initial: game, moves: [] })).toBe(true)
      expect(loadAttempt()?.game.board).toEqual(game.board)

      const storageKey = 'candy-match-puzzle:attempt:v1'
      const raw = JSON.parse(localStorage.getItem(storageKey)!) as Record<string, unknown>
      raw.engineRevision = REPLAY_ENGINE_REVISION + 1
      localStorage.setItem(storageKey, JSON.stringify(raw))
      expect(loadAttempt()).toBeNull()
      expect(localStorage.getItem(storageKey)).toBeNull()
      expect(clearAttempt()).toBe(true)
    })
  })
})
