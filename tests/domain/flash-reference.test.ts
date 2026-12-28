import { describe, expect, it } from 'vitest'

import { clearAttempt, loadAttempt, saveAttempt } from '../../src/campaign/progress'
import { acceptCommand } from '../../src/domain/command-resolution'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { createSwapDescriptor, type SwapCommand, validateCommand } from '../../src/domain/interaction'
import { resolveMatches } from '../../src/domain/match-resolution'
import type { PresentationEffectEvent } from '../../src/domain/presentation'
import { deriveItemRng } from '../../src/domain/random'
import { advanceResolution, createResolution, enqueueCommand, type Resolution } from '../../src/domain/resolution'
import { groups } from '../../src/domain/specials'
import { levels } from '../../src/levels/campaign'
import { createFixture, type Fixture } from './fixtures'

// 9x9 fixture rows from docs/research/flash-reference-fixtures.json, cropped to
// the production 8x8 board. Every causal cell is within columns 0..7 and rows 0..7.
const FLASH_A_ROWS = [
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
  'BGBPRYBGO',
  'OBRBBGOPR',
  'RYBGOPRYB',
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
]
const FLASH_B_ROWS = [
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
  'BGOBRYBGO',
  'OBBRBGOPR',
  'RYBGOPRYB',
  'BGOPRYBGO',
  'OPRYBGOPR',
  'RYBGOPRYB',
]

type Cell = readonly [x: number, y: number]

function flashLayout(rows: readonly string[], wrapped: readonly Cell[], overrides: Readonly<Record<string, string>> = {}): string[] {
  const wrappedSet = new Set(wrapped.map(([x, y]) => `${x},${y}`))
  return rows.slice(0, 8).map((row, y) =>
    [...row.slice(0, 8)].map((char, x) => `${overrides[`${x},${y}`] ?? char}${wrappedSet.has(`${x},${y}`) ? ':w' : ''}`).join(' '),
  )
}

function flashFixture(rows: readonly string[], wrapped: readonly Cell[], seed: number, overrides: Readonly<Record<string, string>> = {}): Fixture {
  const fixture = createFixture({ layout: flashLayout(rows, wrapped, overrides), seed })
  expect(groups(fixture.game.board, 8)).toEqual([])
  return fixture
}

function at(fixture: Fixture, [x, y]: Cell): number {
  return fixture.index(y, x)
}

function commandBetween(fixture: Fixture, source: Cell, destination: Cell): SwapCommand {
  return {
    first: { index: at(fixture, source), id: fixture.idAt(source[1], source[0]) },
    second: { index: at(fixture, destination), id: fixture.idAt(destination[1], destination[0]) },
  }
}

function accepted(rows: readonly string[], wrapped: readonly Cell[], seed: number, source: Cell, destination: Cell, overrides: Readonly<Record<string, string>> = {}) {
  const fixture = flashFixture(rows, wrapped, seed, overrides)
  const command = commandBetween(fixture, source, destination)
  expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
  return { fixture, command, state: acceptCommand(createResolution(fixture.game), command) }
}

function wrappedEvents(state: Resolution, phase?: 'first' | 'second'): PresentationEffectEvent[] {
  return state.presentation.events.flatMap(event => event.kind === 'special' && event.special === 'wrapped' && (phase === undefined || event.phase === phase) ? [event] : [])
}

function specialEvents(state: Resolution, special: 'horizontal' | 'vertical'): PresentationEffectEvent[] {
  return state.presentation.events.flatMap(event => event.kind === 'special' && event.special === special ? [event] : [])
}

function sortedTargetCells(event: PresentationEffectEvent | undefined): number[] {
  if (!event || event.kind !== 'special') return []
  return [...(event.targetCells ?? [])].sort((first, second) => first - second)
}

function advanceUntil(state: Resolution, predicate: (state: Resolution) => boolean, maxTick = 50): Resolution {
  let current = state
  for (let tick = Math.max(0, current.queue.tick); tick <= maxTick; tick++) {
    current = advanceResolution(current, tick, gameplayRules)
    if (predicate(current)) return current
  }
  throw new Error('Expected resolution condition was not reached')
}

function advanceUntilBeforeCountdown(state: Resolution): Resolution {
  return advanceUntil(state, current => {
    const temporary = current.game.board.find(occupant => occupant?.temporary?.kind === 'wrapped')
    return !!temporary && temporary.temporary?.countdown === 5 && current.moving.size === 0 && current.settling.size === 0 && current.stability.previousReasonableStable
  })
}

function advanceUntilSecondBlast(state: Resolution): Resolution {
  return advanceUntil(state, current => wrappedEvents(current, 'second').length > 0)
}

function sparseLayout(cells: Readonly<Record<string, string>>): string[] {
  const grid = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => '.'))
  for (const [key, token] of Object.entries(cells)) {
    const [row, column] = key.split(',').map(Number)
    grid[row!]![column!] = token
  }
  return grid.map(row => row.join(' '))
}

describe('[reference-conformance] Flash straight-four wrapped fixtures through production resolution', () => {
  it('Variant A: regular candy enters the gap; anchor B4, first blast, gravity, second blast and activation', () => {
    const fixture = flashFixture(FLASH_A_ROWS, [[3, 4]], 12345)
    const wrappedId = fixture.idAt(4, 3)
    const command = commandBetween(fixture, [2, 3], [2, 4])
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(true)
    const acceptedState = acceptCommand(createResolution(fixture.game), command)

    expect(acceptedState.game.lastSwap).toMatchObject({ axis: 'vertical', failed: false, from: { index: 26 }, to: { index: 34 } })
    const first = wrappedEvents(acceptedState, 'first')
    expect(first).toHaveLength(1)
    expect(first[0]).toMatchObject({ special: 'wrapped', phase: 'first', anchor: 35, occupantId: wrappedId })
    expect(sortedTargetCells(first[0])).toEqual([26, 27, 28, 34, 36, 42, 43, 44])

    const creation = acceptedState.presentation.events.find(event => event.kind === 'creation')
    expect(creation).toMatchObject({ kind: 'creation', anchor: 34, color: 'blue', special: 'vertical' })
    if (!creation) throw new Error('Expected creation event')
    expect(acceptedState.game.board[34]).toMatchObject({ id: creation.occupantId, special: 'vertical', color: 'blue' })
    expect(acceptedState.game.board[35]).toMatchObject({ color: 'blue', temporary: { kind: 'wrapped', countdown: 5, radius: 1, sourceId: wrappedId } })
    expect(acceptedState.game.board.some(occupant => occupant?.id === wrappedId)).toBe(false)
    const damageSequences = acceptedState.presentation.events.flatMap(event => event.kind === 'damage' ? [event.sequence] : [])
    expect(creation.sequence).toBeGreaterThan(Math.max(...damageSequences))
    expect(first[0]?.sequence).toBeLessThan(creation.sequence)

    const beforeCountdown = advanceUntilBeforeCountdown(acceptedState)
    expect(beforeCountdown.game.board[42]).toMatchObject({ id: creation.occupantId, special: 'vertical', color: 'blue' })
    expect(beforeCountdown.game.board[43]).toMatchObject({ color: 'blue', temporary: { kind: 'wrapped', countdown: 5 } })
    expect(wrappedEvents(beforeCountdown, 'second')).toHaveLength(0)

    const decremented = advanceResolution(beforeCountdown, beforeCountdown.queue.tick + 1, gameplayRules)
    expect(decremented.game.board[43]?.temporary).toMatchObject({ countdown: 4 })
    expect(wrappedEvents(decremented, 'second')).toHaveLength(0)

    const secondState = advanceUntilSecondBlast(decremented)
    const second = wrappedEvents(secondState, 'second')
    expect(second).toHaveLength(1)
    expect(second[0]).toMatchObject({ special: 'wrapped', phase: 'second', anchor: 43, occupantId: wrappedId })
    expect(sortedTargetCells(second[0])).toEqual([34, 35, 36, 42, 44, 50, 51, 52])
    const activations = specialEvents(secondState, 'vertical')
    expect(activations).toHaveLength(1)
    expect(activations[0]).toMatchObject({ special: 'vertical', anchor: 42 })
    expect(sortedTargetCells(activations[0])).toEqual([2, 10, 18, 26, 34, 42, 50, 58])
    expect(second[0]!.sequence).toBeLessThan(activations[0]!.sequence)
    expect(secondState.game.board.some(occupant => occupant?.temporary?.kind === 'wrapped')).toBe(false)
  })

  it.each([
    [12345, 34, 42, 42, {}],
    [2, 33, 33, null, {}],
    // Non-causal row-2 cell changed from blue to red so the refill does not
    // create a pre-second-blast cascade through the temporary wrapped. The
    // causal match, first blast, gravity support and second blast are unchanged.
    [3, 36, 44, 44, { '2,2': 'R' }],
  ] as const)('Variant B seed %i: anchor %i, settled anchor %i, activation %s', (seed, anchor, settledAnchor, activationAnchor, overrides) => {
    const state = accepted(FLASH_B_ROWS, [[3, 3]], seed, [3, 3], [3, 4], overrides)
    expect(wrappedEvents(state.state, 'first')[0]).toMatchObject({ anchor: 35 })
    const creation = state.state.presentation.events.find(event => event.kind === 'creation')
    expect(creation).toMatchObject({ kind: 'creation', anchor, special: 'vertical', color: 'blue' })
    if (!creation) throw new Error('Expected creation event')

    const before = advanceUntilBeforeCountdown(state.state)
    expect(before.game.board[settledAnchor]).toMatchObject({ id: creation.occupantId, special: 'vertical', color: 'blue' })
    expect(before.game.board[43]).toMatchObject({ color: 'blue', temporary: { kind: 'wrapped', countdown: 5 } })
    const secondState = advanceUntilSecondBlast(before)
    expect(wrappedEvents(secondState, 'second')).toHaveLength(1)
    expect(wrappedEvents(secondState, 'second')[0]).toMatchObject({ anchor: 43 })
    if (activationAnchor === null) {
      expect(specialEvents(secondState, 'vertical')).toHaveLength(0)
      expect(secondState.game.board[settledAnchor]).toMatchObject({ id: creation.occupantId, special: 'vertical' })
    } else {
      expect(specialEvents(secondState, 'vertical')).toMatchObject([{ anchor: activationAnchor }])
      expect(specialEvents(secondState, 'vertical')[0]!.sequence).toBeGreaterThan(wrappedEvents(secondState, 'second')[0]!.sequence)
      const column = activationAnchor % 8
      expect(sortedTargetCells(specialEvents(secondState, 'vertical')[0])).toEqual(
        Array.from({ length: 8 }, (_, row) => row * 8 + column),
      )
    }
  })

  it('Mirrored Variant B seed 2: wrapped at B4, anchor C4, activation at settled C4', () => {
    const state = accepted(FLASH_A_ROWS, [[2, 3]], 2, [2, 3], [2, 4])
    const creation = state.state.presentation.events.find(event => event.kind === 'creation')
    expect(creation).toMatchObject({ kind: 'creation', anchor: 35, special: 'vertical', color: 'blue' })
    const before = advanceUntilBeforeCountdown(state.state)
    expect(before.game.board[43]?.special).toBe('vertical')
    expect(before.game.board[42]?.temporary).toMatchObject({ kind: 'wrapped', countdown: 5 })
    const second = advanceUntilSecondBlast(before)
    expect(wrappedEvents(second, 'second')[0]).toMatchObject({ anchor: 42 })
    expect(specialEvents(second, 'vertical')).toMatchObject([{ anchor: 43 }])
    expect(sortedTargetCells(specialEvents(second, 'vertical')[0])).toEqual([3, 11, 19, 27, 35, 43, 51, 59])
  })

  it('endpoint wrapped at A4: boundary-clipped first blast and second blast activate the B4 stripe', () => {
    const state = accepted(FLASH_A_ROWS, [[1, 4]], 12345, [2, 3], [2, 4])
    const first = wrappedEvents(state.state, 'first')
    expect(first[0]).toMatchObject({ anchor: 33 })
    expect(sortedTargetCells(first[0])).toEqual([24, 25, 26, 32, 34, 40, 41, 42])
    expect(state.state.presentation.events.find(event => event.kind === 'creation')).toMatchObject({ anchor: 34, special: 'vertical' })
    const before = advanceUntilBeforeCountdown(state.state)
    expect(before.game.board[41]?.temporary).toMatchObject({ countdown: 5 })
    expect(before.game.board[42]?.special).toBe('vertical')
    const second = advanceUntilSecondBlast(before)
    expect(wrappedEvents(second, 'second')[0]).toMatchObject({ anchor: 41 })
    expect(sortedTargetCells(wrappedEvents(second, 'second')[0])).toEqual([32, 33, 34, 40, 42, 48, 49, 50])
    expect(specialEvents(second, 'vertical')).toMatchObject([{ anchor: 42 }])
    expect(sortedTargetCells(specialEvents(second, 'vertical')[0])).toEqual([2, 10, 18, 26, 34, 42, 50, 58])
  })

  it('multi-row gravity settles the creation and temporary wrapped before the second blast', () => {
    const state = accepted(FLASH_A_ROWS, [[3, 4]], 12345, [2, 3], [2, 4], { '2,6': '.', '3,6': '.' })
    const creation = state.state.presentation.events.find(event => event.kind === 'creation')
    expect(creation).toMatchObject({ anchor: 34, special: 'vertical' })
    if (!creation) throw new Error('Expected creation event')
    const before = advanceUntilBeforeCountdown(state.state)
    expect(before.game.board[50]).toMatchObject({ id: creation.occupantId, special: 'vertical' })
    expect(before.game.board[51]).toMatchObject({ temporary: { countdown: 5 } })
    const second = advanceUntilSecondBlast(before)
    expect(wrappedEvents(second, 'second')[0]).toMatchObject({ anchor: 51 })
    expect(sortedTargetCells(wrappedEvents(second, 'second')[0])).toEqual([42, 43, 44, 50, 52, 58, 59, 60])
    expect(specialEvents(second, 'vertical')).toMatchObject([{ anchor: 50 }])
  })

  it('activates an existing special inside the first blast while the new creation still survives', () => {
    const state = accepted(FLASH_A_ROWS, [[3, 4]], 12345, [2, 3], [2, 4], { '4,3': 'R:v' })
    const events = state.state.presentation.events
    const first = wrappedEvents(state.state, 'first')
    const existing = specialEvents(state.state, 'vertical').find(event => event.kind === 'special' && event.anchor === 28)
    const creation = events.find(event => event.kind === 'creation')
    expect(first[0]).toMatchObject({ anchor: 35 })
    expect(existing).toMatchObject({ special: 'vertical', anchor: 28 })
    expect(creation).toMatchObject({ kind: 'creation', anchor: 34, special: 'vertical' })
    expect(existing!.sequence).toBeLessThan(creation!.sequence)
    expect(state.state.game.board[34]).toMatchObject({ special: 'vertical' })
    expect(state.state.game.board[35]).toMatchObject({ temporary: { kind: 'wrapped' } })
  })

  it('allows the temporary wrapped color to participate in a later match before countdown expiry (documented static-probe choice)', () => {
    const state = accepted(FLASH_B_ROWS, [[3, 3]], 3, [3, 3], [3, 4])
    const second = advanceUntilSecondBlast(state.state)
    const vertical = specialEvents(second, 'vertical')
    expect(vertical).toMatchObject([{ anchor: 44 }])
    expect(vertical[0]!.sequence).toBeLessThan(wrappedEvents(second, 'second')[0]!.sequence)
    expect(wrappedEvents(second, 'second')).toHaveLength(1)
  })

  it('activates multiple existing specials inside the second blast exactly once each', () => {
    const state = accepted(FLASH_B_ROWS, [[3, 3]], 2, [3, 3], [3, 4], { '2,6': 'O:v', '4,6': 'R:h' })
    const before = advanceUntilBeforeCountdown(state.state)
    const second = advanceUntilSecondBlast(before)
    expect(wrappedEvents(second, 'second')).toHaveLength(1)
    expect(specialEvents(second, 'vertical')).toMatchObject([{ anchor: 50 }])
    expect(specialEvents(second, 'horizontal')).toMatchObject([{ anchor: 52 }])
    expect(sortedTargetCells(specialEvents(second, 'vertical')[0])).toEqual([2, 10, 18, 26, 34, 42, 50, 58])
    expect(sortedTargetCells(specialEvents(second, 'horizontal')[0])).toEqual([48, 49, 50, 51, 52, 53, 54, 55])
    expect(second.presentation.events.filter(event => event.kind === 'special' && event.special === 'vertical').every(event => event.kind === 'special' && event.anchor !== 33)).toBe(true)
  })
})

describe('[reference-conformance] lastSwap, overlaps, replay and persistence', () => {
  it('uses persisted lastSwap axis for later cascade orientation instead of the match line', () => {
    const verticalLine = createFixture({
      layout: sparseLayout({ '1,2': 'B', '2,2': 'B', '3,2': 'B', '4,2': 'B' }),
      lastSwap: createSwapDescriptor({ first: { index: 0, id: 1 }, second: { index: 1, id: 2 } }),
    })
    const verticalResult = resolveMatches(verticalLine.resolution)
    expect(verticalResult.game.board.filter(occupant => occupant?.special === 'horizontal')).toHaveLength(1)
    expect(verticalResult.game.board.some(occupant => occupant?.special === 'vertical')).toBe(false)

    const horizontalLine = createFixture({
      layout: sparseLayout({ '1,3': 'B', '2,3': 'B', '3,3': 'B', '4,3': 'B' }),
      lastSwap: createSwapDescriptor({ first: { index: 0, id: 1 }, second: { index: 8, id: 2 } }),
    })
    const horizontalResult = resolveMatches(horizontalLine.resolution)
    expect(horizontalResult.game.board.filter(occupant => occupant?.special === 'vertical')).toHaveLength(1)
    expect(horizontalResult.game.board.some(occupant => occupant?.special === 'horizontal')).toBe(false)
  })

  it('records a failed swap reversal without spending moves, RNG or clearing lastSwap', () => {
    const fixture = flashFixture(FLASH_A_ROWS, [[3, 4]], 12345)
    const command = commandBetween(fixture, [0, 0], [1, 0])
    expect(validateCommand(fixture.game, new Set(), command, 8)).toBe(false)
    const result = advanceResolution(enqueueCommand(createResolution(fixture.game), command), 0, gameplayRules)
    expect(result.presentation.events.some(event => event.kind === 'swap' && event.accepted === false)).toBe(true)
    expect(result.game.moves).toBe(fixture.game.moves)
    expect(result.game.score).toBe(fixture.game.score)
    expect(result.game.itemRng).toEqual(fixture.game.itemRng)
    expect(result.game.lastSwap).toMatchObject({
      failed: true,
      axis: 'horizontal',
      from: { index: 0, occupantId: command.second.id },
      to: { index: 1, occupantId: command.first.id },
    })
  })

  it('prioritizes T/L over a straight four when both occupy the same cells', () => {
    const fixture = createFixture({
      layout: sparseLayout({
        '2,3': 'B', '3,3': 'B', '4,3': 'B',
        '3,2': 'B', '3,4': 'B', '5,3': 'B',
      }),
    })
    const found = groups(fixture.game.board, 8)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ pattern: 'torl', special: 'wrapped', intersections: [27] })
    expect(found[0]!.cells).toEqual([19, 26, 27, 28, 35, 43])
  })

  it('produces identical logical outcomes and presentation traces for deterministic replay', () => {
    const run = () => {
      const fixture = flashFixture(FLASH_A_ROWS, [[3, 4]], 12345)
      const command = commandBetween(fixture, [2, 3], [2, 4])
      return advanceResolution(enqueueCommand(createResolution(fixture.game), command), 40, gameplayRules)
    }
    const first = run()
    const second = run()
    expect(second.game.board).toEqual(first.game.board)
    expect(second.game.score).toBe(first.game.score)
    expect(second.game.itemRng).toEqual(first.game.itemRng)
    expect(second.game.lastSwap).toEqual(first.game.lastSwap)
    expect(second.game.nextId).toBe(first.game.nextId)
    expect(second.presentation.events).toEqual(first.presentation.events)

    const fixture = flashFixture(FLASH_A_ROWS, [[3, 4]], 12345)
    const command = commandBetween(fixture, [2, 3], [2, 4])
    const direct = advanceResolution(acceptCommand(createResolution(fixture.game), command), 40, gameplayRules)
    expect(direct.game.board).toEqual(first.game.board)
    expect(direct.game.score).toBe(first.game.score)
    expect(direct.game.itemRng).toEqual(first.game.itemRng)
    expect(direct.game.lastSwap).toEqual(first.game.lastSwap)
  })

  it('serializes and restores item RNG state, lastSwap and temporary wrapped provenance', () => {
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
      const level = levels[0]!
      const fixture = createFixture({ level: { ...level }, seed: 12345 })
      const lastSwap = createSwapDescriptor({ first: { index: 24, id: 1 }, second: { index: 25, id: 2 } })
      const temporary = { id: 1, color: 'blue' as const, temporary: { kind: 'wrapped' as const, countdown: 3, radius: 1, sourceId: 1, createdTick: 4, causes: [0] } }
      const board = [...fixture.game.board]
      board[0] = temporary
      const game = { ...fixture.game, board, nextId: 2, itemRng: deriveItemRng(12345), lastSwap }
      expect(saveAttempt(game)).toBe(true)
      const loaded = loadAttempt()
      expect(loaded).not.toBeNull()
      expect(loaded?.game.itemRng).toEqual(game.itemRng)
      expect(loaded?.game.lastSwap).toEqual(lastSwap)
      expect(loaded?.game.board[0]).toEqual(temporary)
      expect(clearAttempt()).toBe(true)
      expect(loadAttempt()).toBeNull()
    } finally {
      if (previous === undefined) delete scope.localStorage
      else scope.localStorage = previous
    }
  })
})
