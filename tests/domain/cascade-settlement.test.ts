import { describe, expect, it } from 'vitest'

import type { Candy, Color } from '../../src/domain/core'
import { drainResolution } from '../../src/domain/drain-resolution'
import { schedule } from '../../src/domain/event-queue'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { resolveMatches } from '../../src/domain/match-resolution'
import { advanceResolution, type Resolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, digitGrid, type Fixture, makeTopology, withEvents, withPendingArrival } from './fixtures'

function atTick(state: Resolution, tick: number): Resolution {
  return advanceResolution(state, tick, gameplayRules)
}

function scheduledMatch(state: Resolution, tick = 0): Resolution {
  return { ...state, queue: schedule(state.queue, tick, 'match', { kind: 'match' as const }) }
}

function idsInRow(fixture: Fixture, row: number, columns: readonly number[]): number[] {
  return columns.map(column => fixture.idAt(row, column))
}

describe('[reference-conformance] P0 cascade settlement: committed arrivals before match resolution', () => {
  it('waits for a fourth adjacent incoming candy before resolving a triple as a four-match', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'B',
        '1,1': 'B',
        '1,2': 'B',
        '1,3': 'B',
        '0,3': '#',
      }),
    })
    const originalIds = idsInRow(fixture, 1, [0, 1, 2, 3])
    const incoming = fixture.idAt(1, 3)
    const destination = fixture.index(1, 3)
    let state = scheduledMatch(withPendingArrival(fixture.resolution, incoming, destination, 2))
    state = atTick(state, 1)
    expect(state.game.board.filter(occupant => occupant && originalIds.includes(occupant.id))).toHaveLength(4)
    state = atTick(state, 2)
    expect(state.game.board.some(occupant => occupant?.special === 'vertical')).toBe(true)
    expect(state.game.board.filter(occupant => occupant && originalIds.includes(occupant.id))).toHaveLength(0)
  })

  it('waits for a fifth incoming candy so a four-match becomes a Color Bomb', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'B',
        '1,1': 'B',
        '1,2': 'B',
        '1,3': 'B',
        '1,4': 'B',
        '0,4': '#',
      }),
    })
    const incoming = fixture.idAt(1, 4)
    const destination = fixture.index(1, 4)
    let state = scheduledMatch(withPendingArrival(fixture.resolution, incoming, destination, 3))
    state = atTick(state, 2)
    expect(state.game.board.find(occupant => occupant?.id === incoming)).toBeDefined()
    state = atTick(state, 3)
    expect(state.game.board.some(occupant => occupant?.special === 'bomb')).toBe(true)
  })

  it('groups four candies arriving at the same tick before matching', () => {
    const layout = boardLayout({
      '1,0': 'B',
      '1,1': 'B',
      '1,2': 'B',
      '1,3': 'B',
    })
    const fixture = createFixture({ layout })
    let state = fixture.resolution
    for (const column of [0, 1, 2, 3]) {
      state = withPendingArrival(state, fixture.idAt(1, column), fixture.index(1, column), 1)
    }
    state = atTick(state, 1)
    expect(state.game.board.some(occupant => occupant?.special === 'vertical')).toBe(true)
  })

  it('waits for staggered arrivals across four ticks and does not clear a premature triple', () => {
    const layout = boardLayout({
      '1,0': 'B',
      '1,1': 'B',
      '1,2': 'B',
      '1,3': 'B',
    })
    const fixture = createFixture({ layout })
    const originalIds = idsInRow(fixture, 1, [0, 1, 2, 3])
    let state = fixture.resolution
    for (const [offset, column] of [0, 1, 2, 3].entries()) {
      state = withPendingArrival(state, fixture.idAt(1, column), fixture.index(1, column), offset + 1)
    }
    for (let tick = 1; tick <= 3; tick++) {
      state = advanceResolution(state, state.queue.pending[0]?.tick ?? tick, gameplayRules)
      expect(state.game.board.filter(occupant => occupant && originalIds.includes(occupant.id))).toHaveLength(4)
    }
    state = advanceResolution(state, state.queue.pending[0]?.tick ?? 4, gameplayRules)
    expect(state.game.board.some(occupant => occupant?.special === 'vertical')).toBe(true)
  })

  it('does not let unrelated falling activity in another column delay an independent match', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '1,0': 'B',
        '1,1': 'B',
        '1,2': 'B',
        '1,7': 'B',
      }),
    })
    const triple = idsInRow(fixture, 1, [0, 1, 2])
    const unrelated = fixture.idAt(1, 7)
    let state = withPendingArrival(fixture.resolution, unrelated, fixture.index(1, 7), 5)
    state = scheduledMatch(state, 0)
    state = atTick(state, 0)
    expect(state.game.board.filter(occupant => occupant && triple.includes(occupant.id))).toHaveLength(0)
  })

  it('waits for two incoming candies across ticks and classifies five as a Color Bomb', () => {
    const fixture = createFixture({
      layout: boardLayout({ '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B', '3,4': 'B' }),
    })
    let state = withPendingArrival(fixture.resolution, fixture.idAt(3, 0), fixture.index(3, 0), 2)
    state = withPendingArrival(state, fixture.idAt(3, 4), fixture.index(3, 4), 4)
    state = scheduledMatch(state, 0)
    state = atTick(state, 2)
    expect(state.game.board.some(occupant => occupant?.special)).toBe(false)
    state = atTick(state, 4)
    expect(state.game.board.some(occupant => occupant?.special === 'bomb')).toBe(true)
  })

  it('does not resolve a premature triple while an incoming candy traverses intermediate transport destinations', () => {
    const triple = [24, 25, 26]
    const board = Array<Candy | null>(64).fill(null)
    let id = 1
    for (const index of [...triple, 3]) board[index] = { id: id++, color: 'blue' }
    const playable = Array<boolean>(64).fill(false)
    for (const index of [...triple, 3, 11, 19, 27]) playable[index] = true
    const topology = makeTopology({
      playable,
      dispensers: [...triple, 3],
      edges: [
        { source: 3, destination: 11, kind: 'vertical' },
        { source: 11, destination: 19, kind: 'vertical' },
        { source: 19, destination: 27, kind: 'vertical' },
      ],
    })
    const fixture = createFixture({ board, level: { topology } })
    const originalIds = new Set(triple.map(index => fixture.game.board[index]!.id))
    const state = withEvents(fixture.resolution, { tick: 0, phase: 'transport', payload: { kind: 'transport' } })
    let current = advanceResolution(state, 2, gameplayRules)
    expect(current.game.board.filter(occupant => occupant && originalIds.has(occupant.id))).toHaveLength(3)
    current = advanceResolution(current, 3, gameplayRules)
    expect(current.game.board.some(occupant => occupant?.special === 'vertical')).toBe(true)
  })

  it.each(['diagonal', 'portal'] as const)('waits for a %s arrival before resolving a four-match', kind => {
    const triple = [24, 25, 26]
    const board = Array<Candy | null>(64).fill(null)
    let id = 1
    for (const index of [...triple, 0]) board[index] = { id: id++, color: 'blue' }
    const playable = Array<boolean>(64).fill(false)
    for (const index of [...triple, 0, 19, 27]) playable[index] = true
    const topology = makeTopology({
      playable,
      dispensers: [...triple, 0],
      edges: [
        { source: 0, destination: 19, kind },
        { source: 19, destination: 27, kind: 'vertical' },
      ],
    })
    const fixture = createFixture({ board, level: { topology } })
    const originalIds = new Set(triple.map(index => fixture.game.board[index]!.id))
    const state = withEvents(fixture.resolution, { tick: 0, phase: 'transport', payload: { kind: 'transport' } })
    let current = advanceResolution(state, 1, gameplayRules)
    expect(current.game.board.filter(occupant => occupant && originalIds.has(occupant.id))).toHaveLength(3)
    current = advanceResolution(current, 2, gameplayRules)
    expect(current.game.board.some(occupant => occupant?.special === 'vertical')).toBe(true)
  })

  it.each([
    ['T', [19, 26, 27, 28, 35], 27, 'wrapped'],
    ['L', [12, 20, 26, 27, 28], 28, 'wrapped'],
    ['square', [27, 28, 35, 36], 27, 'fish'],
  ] as const)('classifies a transport-formed %s into the expected special', (_name, targets, anchor, special) => {
    const board: Array<Candy | null> = Array<Candy | null>(64).fill(null)
    let id = 1
    const pool = Array.from({ length: 64 }, (_, index) => index).filter(index => !(targets as readonly number[]).includes(index))
    const playable = Array<boolean>(64).fill(false)
    const dispensers: number[] = []
    const edges: { source: number; destination: number; kind: 'vertical' }[] = []
    const colors: readonly Color[] = ['blue', 'blue', 'blue', 'blue', 'blue']
    for (const [offset, target] of targets.entries()) {
      const source = pool.pop()!
      const dispenser = pool.pop()!
      board[dispenser] = { id: id++, color: 'red' }
      board[source] = { id: id++, color: colors[offset]! }
      playable[target] = true
      playable[source] = true
      playable[dispenser] = true
      dispensers.push(dispenser)
      edges.push({ source: dispenser, destination: source, kind: 'vertical' })
      edges.push({ source, destination: target, kind: 'vertical' })
    }
    const topology = makeTopology({ playable, dispensers, edges })
    const fixture = createFixture({ board, level: { topology } })
    const state = withEvents(fixture.resolution, { tick: 0, phase: 'transport', payload: { kind: 'transport' } })
    const result = advanceResolution(state, 1, gameplayRules)
    expect(result.game.board[anchor]?.special).toBe(special)
  })
})

function blockerGrid(row: number, column: number): string[] {
  return Array.from({ length: 8 }, (_rowIndex, currentRow) =>
    Array.from({ length: 8 }, (_columnIndex, currentColumn) => currentRow === row && currentColumn === column ? '1' : '0').join(''),
  )
}

describe('[reference-conformance] P0 causal transport dependencies and independent match groups', () => {
  it('resolves a triple when a distant same-color mover is blocked by the pattern itself', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,1': 'B',
        '3,0': 'B', '3,1': 'B', '3,2': 'B',
      }),
    })
    const mover = fixture.idAt(0, 1)
    const state = withPendingArrival(fixture.resolution, mover, fixture.index(0, 1), 1)
    const result = resolveMatches(state)
    expect(result.game.board[fixture.index(3, 0)]).toBeNull()
    expect(result.game.board[fixture.index(3, 1)]).toBeNull()
    expect(result.game.board[fixture.index(3, 2)]).toBeNull()
  })

  it('resolves a triple when blockers prevent an otherwise aligned mover from reaching it', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '0,3': 'B',
        '3,0': 'B', '3,1': 'B', '3,2': 'B',
      }),
      level: { frosting: digitGrid(blockerGrid(1, 3)) },
    })
    const mover = fixture.idAt(0, 3)
    const state = withPendingArrival(fixture.resolution, mover, fixture.index(0, 3), 1)
    const result = resolveMatches(state)
    expect(result.game.board[fixture.index(3, 0)]).toBeNull()
    expect(result.game.board[fixture.index(3, 1)]).toBeNull()
    expect(result.game.board[fixture.index(3, 2)]).toBeNull()
  })

  it.each(['portal', 'diagonal'] as const)('defers for a %s arrival outside the previous geometric region', kind => {
    const playable = Array<boolean>(64).fill(false)
    for (const index of [7, 24, 25, 26, 27]) playable[index] = true
    const topology = makeTopology({
      playable,
      dispensers: [7, 24, 25, 26],
      edges: [{ source: 7, destination: 27, kind }],
    })
    const board: Array<Candy | null> = Array<Candy | null>(64).fill(null)
    let id = 1
    for (const index of [7, 24, 25, 26]) board[index] = { id: id++, color: 'blue' }
    const fixture = createFixture({ board, level: { topology } })
    const mover = board[7]!.id
    const state = withPendingArrival(fixture.resolution, mover, 7, 1)
    const deferred = resolveMatches(state)
    expect(deferred.game.board[24]).not.toBeNull()
    expect(deferred.game.board[25]).not.toBeNull()
    expect(deferred.game.board[26]).not.toBeNull()
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[24]?.special).toBe('vertical')
  })

  it('resolves ready groups while only deferring the group with a transport dependency', () => {
    const playable = Array<boolean>(64).fill(false)
    for (const index of [1, 9, 17, 24, 25, 26, 43, 44, 45, 46]) playable[index] = true
    const topology = makeTopology({
      playable,
      dispensers: [1, 24, 25, 26, 43, 44, 45, 46],
      edges: [
        { source: 1, destination: 9, kind: 'vertical' },
        { source: 9, destination: 17, kind: 'vertical' },
      ],
    })
    const board: Array<Candy | null> = Array<Candy | null>(64).fill(null)
    let id = 1
    for (const index of [1, 24, 25, 26]) board[index] = { id: id++, color: 'red' }
    for (const index of [43, 44, 45, 46]) board[index] = { id: id++, color: 'blue' }
    const fixture = createFixture({ board, level: { topology } })
    let state = withPendingArrival(fixture.resolution, board[1]!.id, 1, 1)
    state = withPendingArrival(state, board[43]!.id, 43, 1)
    const result = resolveMatches(state)
    expect(result.game.board[24]).toBeNull()
    expect(result.game.board[25]).toBeNull()
    expect(result.game.board[26]).toBeNull()
    expect(result.game.board[44]).not.toBeNull()
    expect(result.game.board[45]).not.toBeNull()
    expect(result.game.board[46]).not.toBeNull()
    expect(result.queue.pending.some(event => event.payload.kind === 'match' && event.tick === 1)).toBe(true)
  })

  it('preserves originating occupant preference when a formation is deferred', () => {
    const fixture = createFixture({
      layout: boardLayout({
        '3,0': 'B', '3,1': 'B', '3,2': 'B', '3,3': 'B',
      }),
    })
    const preferredId = fixture.idAt(3, 2)
    const mover = fixture.idAt(3, 3)
    const state = withPendingArrival(fixture.resolution, mover, fixture.index(3, 3), 1)
    const deferred = resolveMatches(state, { preferredAnchors: [fixture.index(3, 2)], preferredOccupantIds: [preferredId] })
    const retry = deferred.queue.pending.find(event => event.payload.kind === 'match')
    expect(retry).toBeDefined()
    const ownedPreferredIds = [...deferred.matchContext.deferred.values()].flatMap(record => record.owners.flatMap(owner => owner.preferredOccupantIds))
    expect(ownedPreferredIds).toEqual([preferredId])
    const final = drainResolution(deferred, gameplayRules)
    expect(final.game.board[fixture.index(3, 2)]?.special).toBe('bomb')
    expect(final.game.board[fixture.index(3, 0)]?.special).toBeUndefined()
  })
})
