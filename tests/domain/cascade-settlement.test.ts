import { describe, expect, it } from 'vitest'

import type { Candy, Color } from '../../src/domain/core'
import { schedule } from '../../src/domain/event-queue'
import { gameplayRules } from '../../src/domain/gameplay-rules'
import { advanceResolution, type Resolution } from '../../src/domain/resolution'
import { boardLayout, createFixture, type Fixture, makeTopology, withEvents, withPendingArrival } from './fixtures'

function atTick(state: Resolution, tick: number): Resolution {
  return advanceResolution(state, tick, gameplayRules)
}

function scheduledMatch(state: Resolution, tick = 0): Resolution {
  return { ...state, queue: schedule(state.queue, tick, 'match', { kind: 'match' as const }) }
}

function idsInRow(fixture: Fixture, row: number, columns: readonly number[]): number[] {
  return columns.map(column => fixture.idAt(row, column))
}

describe('P0 cascade settlement: committed arrivals before match resolution', () => {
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
