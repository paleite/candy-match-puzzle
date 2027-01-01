import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'

import { consumeBooster, loadProgress, saveProgress } from '../../src/campaign/progress'
import { type BoosterInventory, submitBooster } from '../../src/domain/boosters'
import type { Board, Game } from '../../src/domain/core'
import { gameplayRules, hasLegalCommand } from '../../src/domain/gameplay-rules'
import { nextRandom } from '../../src/domain/random'
import { resolveBoosterTurn } from '../../src/domain/recording'
import { createResolution } from '../../src/domain/resolution'
import { shuffleEligible } from '../../src/domain/shuffle'
import { groups } from '../../src/domain/specials'
import { gameMachine } from '../../src/machine/game-machine'
import { boardLayout, createFixture } from './fixtures'

const inventory: BoosterInventory = { hammer: 1, shuffle: 1, extraMoves: 1 }

function stripeLayout(rows: readonly string[], special = 'v'): string[] {
  return rows.map(row => row.split(' ').map(token => `${token}:${special}`).join(' '))
}

function transformLayout(rows: readonly string[], transform: (token: string, row: number, column: number) => string): string[] {
  return rows.map((row, rowIndex) => row.split(' ').map((token, column) => transform(token, rowIndex, column)).join(' '))
}

function visibleDifference(before: Board, after: Board): number {
  let count = 0
  for (let index = 0; index < before.length; index++) {
    const left = before[index], right = after[index]
    if (!left || !right) {
      if (left !== right) count++
      continue
    }
    if (left.color !== right.color || left.special !== right.special || left.licorice !== right.licorice) count++
  }
  return count
}

const deadlockColors = ['R', 'G', 'Y', 'P', 'B', 'O'] as const
const deadlockLayout = Array.from({ length: 8 }, (_row, row) =>
  Array.from({ length: 8 }, (_column, column) => deadlockColors[(row + column) % deadlockColors.length]).join(' '))

describe('shuffle booster correctness', () => {
  it('rejects the all-striped known reproduction without mutating state', () => {
    const fixture = createFixture({ layout: stripeLayout(boardLayout()), seed: 41 })
    const initial = fixture.game
    expect(groups(initial.board, 8)).toEqual([])
    expect(hasLegalCommand(initial)).toBe(true)

    const direct = submitBooster(createResolution(initial), { booster: 'shuffle' }, inventory, gameplayRules)
    expect(direct.accepted).toBe(false)
    if (direct.accepted) return
    expect(direct.reason).toBe('unsafe-shuffle')
    expect(direct.resolution.game).toEqual(initial)

    const turn = resolveBoosterTurn(initial, { booster: 'shuffle' }, inventory)
    expect(turn.accepted).toBe(false)
    if (turn.accepted) return
    expect(turn.reason).toBe('unsafe-shuffle')
    expect(turn.game).toEqual(initial)
    expect(turn.resolution.game).toEqual(initial)
  })

  it('rejects special-only boards for every special type', () => {
    for (const special of ['v', 'h', 'w', 'f', 'b'] as const) {
      const fixture = createFixture({ layout: stripeLayout(boardLayout(), special), seed: 43 })
      expect(groups(fixture.game.board, 8)).toEqual([])
      expect(hasLegalCommand(fixture.game)).toBe(true)
      const shuffled = shuffleEligible(fixture.game)
      expect(shuffled.game).toBeNull()
      expect(shuffled.seed).toBe(fixture.game.seed)
      const turn = resolveBoosterTurn(fixture.game, { booster: 'shuffle' }, inventory)
      expect(turn.accepted).toBe(false)
      if (!turn.accepted) expect(turn.reason).toBe('unsafe-shuffle')
      expect(turn.game).toEqual(fixture.game)
    }
  })

  it('rejects boards with zero or one shuffleable candy', () => {
    const striped = stripeLayout(boardLayout())
    const oneEligible = transformLayout(striped, (token, row, column) => row === 0 && column === 0 ? token.split(':')[0]! : token)
    const oneFixture = createFixture({ layout: oneEligible, seed: 47 })
    expect(groups(oneFixture.game.board, 8)).toEqual([])
    expect(hasLegalCommand(oneFixture.game)).toBe(true)
    const oneTurn = resolveBoosterTurn(oneFixture.game, { booster: 'shuffle' }, inventory)
    expect(oneTurn.accepted).toBe(false)
    if (!oneTurn.accepted) expect(oneTurn.reason).toBe('unsafe-shuffle')
    expect(oneTurn.game).toEqual(oneFixture.game)

    const overlayLocked = transformLayout(boardLayout(), (token, row, column) => row === 0 && column < 2 ? `${token}:v` : `${token}:overlay1`)
    const overlayFixture = createFixture({ layout: overlayLocked, seed: 49 })
    expect(groups(overlayFixture.game.board, 8)).toEqual([])
    expect(hasLegalCommand(overlayFixture.game)).toBe(true)
    const overlayTurn = resolveBoosterTurn(overlayFixture.game, { booster: 'shuffle' }, inventory)
    expect(overlayTurn.accepted).toBe(false)
    if (!overlayTurn.accepted) expect(overlayTurn.reason).toBe('unsafe-shuffle')
    expect(overlayTurn.game).toEqual(overlayFixture.game)
  })

  it('rejects identical-colored candies exchanging identities without visible change', () => {
    const sameColorEligible = transformLayout(boardLayout(), token => token === 'R' ? token : `${token}:v`)
    const fixture = createFixture({ layout: sameColorEligible, seed: 53 })
    expect(groups(fixture.game.board, 8)).toEqual([])
    expect(hasLegalCommand(fixture.game)).toBe(true)
    expect(fixture.game.board.filter(occupant => occupant && !occupant.special).every(occupant => occupant?.color === 'red')).toBe(true)

    const shuffled = shuffleEligible(fixture.game)
    expect(shuffled.game).toBeNull()
    expect(shuffleEligible(fixture.game)).toEqual(shuffled)
    const turn = resolveBoosterTurn(fixture.game, { booster: 'shuffle' }, inventory)
    expect(turn.accepted).toBe(false)
    if (!turn.accepted) expect(turn.reason).toBe('unsafe-shuffle')
    expect(turn.game).toEqual(fixture.game)
    expect(turn.game.seed).toBe(fixture.game.seed)
  })

  it('keeps locked, overlay, special and temporary wrapped occupants fixed during an accepted shuffle', () => {
    const layout = boardLayout({
      '0,0': 'R:overlay1',
      '0,1': 'G:l',
      '1,0': 'Y:w',
      '1,1': 'P:temp',
    })
    const fixture = createFixture({ layout, seed: 59 })
    const before = fixture.game
    const protectedIndexes = [0, 1, 8, 9]
    const protectedIds = new Set(protectedIndexes.map(index => before.board[index]!.id))

    const direct = shuffleEligible(before)
    expect(direct.game).not.toBeNull()
    if (!direct.game) return
    expect(direct.game.seed).not.toBe(before.seed)
    expect(visibleDifference(before.board, direct.game.board)).toBeGreaterThan(0)
    expect(groups(direct.game.board, 8)).toEqual([])
    expect(hasLegalCommand(direct.game)).toBe(true)
    for (const index of protectedIndexes) expect(direct.game.board[index]).toEqual(before.board[index])
    expect(direct.game.overlay).toEqual(before.overlay)
    expect(direct.game.jelly).toEqual(before.jelly)
    expect(direct.game.frosting).toEqual(before.frosting)
    expect(direct.game.chocolate).toEqual(before.chocolate)

    const turn = resolveBoosterTurn(before, { booster: 'shuffle' }, inventory)
    expect(turn.accepted).toBe(true)
    if (!turn.accepted) return
    const moves = turn.recording.events.filter(event => event.kind === 'move' && event.reason === 'shuffle')
    expect(moves.length).toBeGreaterThan(0)
    for (const move of moves) {
      expect(move.kind).toBe('move')
      if (move.kind !== 'move') continue
      expect(protectedIds.has(move.occupantId)).toBe(false)
    }
    for (const index of protectedIndexes) expect(turn.game.board[index]).toEqual(before.board[index])
  })

  it('preserves temporary wrapped candies across accepted shuffles and rejects temp-only boards', () => {
    const withTemporary = createFixture({ layout: boardLayout({ '0,0': 'R:temp', '0,1': 'G:temp' }), seed: 61 })
    const before = withTemporary.game
    const shuffled = shuffleEligible(before)
    expect(shuffled.game).not.toBeNull()
    if (!shuffled.game) return
    expect(shuffled.game.board[0]).toEqual(before.board[0])
    expect(shuffled.game.board[1]).toEqual(before.board[1])
    expect(groups(shuffled.game.board, 8)).toEqual([])
    expect(hasLegalCommand(shuffled.game)).toBe(true)
    expect(visibleDifference(before.board, shuffled.game.board)).toBeGreaterThan(0)

    const tempOnly = transformLayout(boardLayout(), (token, row, column) =>
      row === 0 && column < 2 ? `${token}:v` : `${token}:temp`)
    const tempFixture = createFixture({ layout: tempOnly, seed: 67 })
    expect(groups(tempFixture.game.board, 8)).toEqual([])
    expect(hasLegalCommand(tempFixture.game)).toBe(true)
    const rejected = resolveBoosterTurn(tempFixture.game, { booster: 'shuffle' }, inventory)
    expect(rejected.accepted).toBe(false)
    if (!rejected.accepted) expect(rejected.reason).toBe('unsafe-shuffle')
    expect(rejected.game).toEqual(tempFixture.game)
  })

  it('accepts a visibly changed, match-free, playable manual shuffle without spending moves or auto-shuffle accounting', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 29 })
    const initial = fixture.game
    const turn = resolveBoosterTurn(initial, { booster: 'shuffle' }, inventory)
    expect(turn.accepted).toBe(true)
    if (!turn.accepted) return
    const after = turn.game
    expect(after.board).not.toEqual(initial.board)
    expect(visibleDifference(initial.board, after.board)).toBeGreaterThanOrEqual(2)
    expect(groups(after.board, 8)).toEqual([])
    expect(hasLegalCommand(after)).toBe(true)
    expect(after.moves).toBe(initial.moves)
    expect(after.remaining).toBe(initial.remaining)
    expect(after.score).toBe(initial.score)
    expect(after.shuffles).toBe(initial.shuffles)
    expect(after.nextId).toBe(initial.nextId)
    expect(after.itemRng).toEqual(initial.itemRng)
    expect(after.jelly).toEqual(initial.jelly)
    expect(after.frosting).toEqual(initial.frosting)
    expect(after.chocolate).toEqual(initial.chocolate)
    expect(after.overlay).toEqual(initial.overlay)
    expect(after.seed).not.toBe(initial.seed)
    expect(turn.recording.events.some(event => event.kind === 'move' && event.reason === 'shuffle')).toBe(true)
  })

  it('is deterministic and advances the seeded RNG across repeated accepted shuffles', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 29 })
    const initial = fixture.game
    const first = shuffleEligible(initial)
    expect(first.game).not.toBeNull()
    expect(shuffleEligible(initial)).toEqual(first)
    if (!first.game) return
    expect(first.game.seed).not.toBe(initial.seed)
    expect(visibleDifference(initial.board, first.game.board)).toBeGreaterThan(0)

    const second = shuffleEligible(first.game)
    expect(second.game).not.toBeNull()
    if (!second.game) return
    expect(second.game.seed).not.toBe(first.game.seed)
    expect(visibleDifference(first.game.board, second.game.board)).toBeGreaterThan(0)
    expect(shuffleEligible(first.game)).toEqual(second)
  })

  it('bounds failed shuffle attempts deterministically and leaves rejection state untouched', () => {
    const base = boardLayout({ '1,1': 'R', '2,1': 'R' })
    const layout = transformLayout(base, (token, row, column) =>
      row === 0 && column < 2 ? token : `${token}:v`)
    const fixture = createFixture({ layout, seed: 71 })
    const game = fixture.game
    expect(groups(game.board, 8)).toEqual([])
    expect(hasLegalCommand(game)).toBe(true)
    expect(game.board.filter(occupant => occupant && !occupant.special)).toHaveLength(2)

    const oneAttempt = shuffleEligible(game, 1)
    expect(oneAttempt.game).toBeNull()
    expect(oneAttempt.seed).toBe(nextRandom(game.seed)[1])

    let expectedSeed = game.seed
    for (let attempt = 0; attempt < 100; attempt++) expectedSeed = nextRandom(expectedSeed)[1]
    const exhausted = shuffleEligible(game)
    expect(exhausted.game).toBeNull()
    expect(exhausted.seed).toBe(expectedSeed)
    expect(shuffleEligible(game)).toEqual(exhausted)

    const submission = submitBooster(createResolution(game), { booster: 'shuffle' }, inventory, gameplayRules)
    expect(submission.accepted).toBe(false)
    if (submission.accepted) return
    expect(submission.reason).toBe('unsafe-shuffle')
    expect(submission.resolution.game).toEqual(game)
  })
})

describe('automatic dead-board recovery shuffle semantics', () => {
  it('recovers a deadlock with a visible, match-free, playable shuffle and increments the auto-shuffle counter', () => {
    const fixture = createFixture({ layout: deadlockLayout, seed: 53 })
    const initial: Game = fixture.game
    expect(groups(initial.board, 8)).toEqual([])
    expect(hasLegalCommand(initial)).toBe(false)

    const resolved = gameplayRules.terminal(createResolution(initial))
    expect(resolved.game.status).toBe('playing')
    expect(resolved.game.shuffles).toBe(initial.shuffles + 1)
    expect(visibleDifference(initial.board, resolved.game.board)).toBeGreaterThan(0)
    expect(groups(resolved.game.board, 8)).toEqual([])
    expect(hasLegalCommand(resolved.game)).toBe(true)
    expect(resolved.game.seed).not.toBe(initial.seed)
    expect(resolved.game.moves).toBe(initial.moves)
    expect(resolved.presentation.events.some(event => event.kind === 'move' && event.reason === 'shuffle')).toBe(true)

    const second = gameplayRules.terminal(createResolution(initial))
    expect(second.game).toEqual(resolved.game)
    expect(second.presentation.events).toEqual(resolved.presentation.events)
  })

  it('finalizes explicitly as failed when no meaningful auto-shuffle is possible', () => {
    const tempOnly = createFixture({ layout: stripeLayout(deadlockLayout, 'temp'), seed: 57 })
    expect(tempOnly.game.status).toBe('playing')
    expect(groups(tempOnly.game.board, 8)).toEqual([])
    expect(hasLegalCommand(tempOnly.game)).toBe(false)

    const resolved = gameplayRules.terminal(createResolution(tempOnly.game))
    expect(resolved.game.status).toBe('failed')
    expect(resolved.game.shuffles).toBe(tempOnly.game.shuffles)
    expect(resolved.game.seed).toBe(tempOnly.game.seed)
  })
})

describe('shuffle booster inventory integration', () => {
  it('rejects unsafe shuffle through the machine without spending inventory or emitting a receipt', () => {
    const fixture = createFixture({ layout: stripeLayout(boardLayout()), seed: 41 })
    const actor = createActor(gameMachine, {
      input: { level: fixture.level, game: fixture.game, boosters: inventory },
    }).start()
    actor.send({ type: 'USE_BOOSTER', command: { booster: 'shuffle' } })
    const context = actor.getSnapshot().context
    expect(context.boosterError).toBe('unsafe-shuffle')
    expect(context.game).toEqual(fixture.game)
    expect(context.boosters).toEqual(inventory)
    expect(context.boosterReceipts).toEqual([])
    expect(context.presenting).toBe(false)
    expect(context.turn).toBe(0)
    actor.stop()
  })

  it('spends one booster on accepted shuffle and persists the matching campaign inventory decrement', () => {
    const fixture = createFixture({ layout: boardLayout(), seed: 29 })
    const boosters: BoosterInventory = { hammer: 0, shuffle: 1, extraMoves: 0 }
    const actor = createActor(gameMachine, {
      input: { level: fixture.level, game: fixture.game, boosters },
    }).start()
    actor.send({ type: 'USE_BOOSTER', command: { booster: 'shuffle' } })
    const context = actor.getSnapshot().context
    expect(context.boosterError).toBeNull()
    expect(context.boosters).toEqual({ hammer: 0, shuffle: 0, extraMoves: 0 })
    expect(context.boosterReceipts).toEqual([{ sequence: 1, booster: 'shuffle' }])
    expect(context.game.board).not.toEqual(fixture.game.board)
    expect(groups(context.game.board, 8)).toEqual([])
    expect(hasLegalCommand(context.game)).toBe(true)
    actor.stop()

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
      const loaded = loadProgress()
      expect(loaded.storageFailed).toBe(false)
      const started = { ...loaded.progress, boosters: { hammer: 0, shuffle: 1, extraMoves: 0 } }
      expect(saveProgress(started)).toBe(true)
      expect(loadProgress().progress.boosters.shuffle).toBe(1)

      const applied = context.boosterReceipts.reduce(
        (progress, receipt) => consumeBooster(progress, receipt.booster),
        loadProgress().progress,
      )
      expect(saveProgress(applied)).toBe(true)
      expect(loadProgress().progress.boosters.shuffle).toBe(0)
    } finally {
      if (previous === undefined) delete scope.localStorage
      else scope.localStorage = previous
    }
  })
})
