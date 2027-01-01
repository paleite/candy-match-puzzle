import { describe, expect, it } from 'vitest'

import type { Candy } from '../../src/domain/core'
import { schedule } from '../../src/domain/event-queue'
import { resolveMatches } from '../../src/domain/match-resolution'
import {
  createResolution,
  matchSwapExemptions,
  type Resolution,
  scheduleMatchWakeup,
} from '../../src/domain/resolution'
import { boardLayout, createFixture, makeTopology, withPendingArrival } from './fixtures'

type AgeGateOptions = Readonly<{
  threshold?: number
  boardAllIdle?: boolean
  lifecycle?: Readonly<Record<string, number | null>>
}>

function ageGate(game: Parameters<typeof createResolution>[0], options: AgeGateOptions = {}): Resolution {
  const { threshold = 2, boardAllIdle = false, lifecycle } = options
  return createResolution(
    { ...game, boardAllIdle, ...(lifecycle ? { lifecycle } : {}) },
    { matchEligibility: { mode: 'age-gate', threshold } },
  )
}

function matchEvents(state: Resolution) {
  return state.queue.pending.filter(event => event.payload.kind === 'match')
}

function occupiedTopology(indices: readonly number[]) {
  const playable = Array<boolean>(64).fill(false)
  for (const index of indices) playable[index] = true
  return makeTopology({ playable, dispensers: [...indices], edges: [] })
}

function youngLifecycle(board: readonly (Candy | null)[], ids: readonly number[]): Record<string, number | null> {
  const stored: Record<string, number | null> = {}
  for (const occupant of board) if (occupant) stored[String(occupant.id)] = ids.includes(occupant.id) ? 0 : null
  return stored
}

describe('[reference-conformance] coalesced match requests preserve cause/swap association', () => {
  it('retains both swap coordinate pairs scoped to their command causes', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const base = ageGate(fixture.game)
    const first = scheduleMatchWakeup(base, 0, { causes: [1], swapCells: [1, 2] })
    const coalesced = scheduleMatchWakeup(first, 0, { causes: [3], swapCells: [3, 4] })

    const events = matchEvents(coalesced)
    expect(events).toHaveLength(1)
    const payload = events[0]!.payload
    if (payload.kind !== 'match') throw new Error('Expected match event')
    expect(payload.request).toEqual({
      causes: [1, 3],
      swapExemptions: [
        { causes: [1], swapCells: [1, 2] },
        { causes: [3], swapCells: [3, 4] },
      ],
    })
    expect(matchSwapExemptions(payload.request)).toEqual([
      { causes: [1], swapCells: [1, 2] },
      { causes: [3], swapCells: [3, 4] },
    ])

    // Reversed request order canonicalizes to the same request and queue.
    const reversedFirst = scheduleMatchWakeup(base, 0, { causes: [3], swapCells: [3, 4] })
    const reversed = scheduleMatchWakeup(reversedFirst, 0, { causes: [1], swapCells: [1, 2] })
    const reversedPayload = matchEvents(reversed)[0]!.payload
    if (reversedPayload.kind !== 'match') throw new Error('Expected match event')
    expect(reversedPayload.request).toEqual(payload.request)
    expect(reversed.queue.pending).toEqual(coalesced.queue.pending)
  })

  it('keeps unscoped legacy swapCells behavior for requests without causes', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const base = ageGate(fixture.game)
    const first = scheduleMatchWakeup(base, 0, { swapCells: [1, 2] })
    const coalesced = scheduleMatchWakeup(first, 0, { swapCells: [3, 4] })
    const payload = matchEvents(coalesced)[0]!.payload
    if (payload.kind !== 'match') throw new Error('Expected match event')
    expect(matchSwapExemptions(payload.request)).toEqual([
      { causes: [], swapCells: [1, 2] },
      { causes: [], swapCells: [3, 4] },
    ])
  })

  it('collapses duplicate and rescheduled wakeups into one earliest event with all requests', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const base = ageGate(fixture.game)
    const scheduledLater = scheduleMatchWakeup(base, 5, { causes: [0], swapCells: [2, 3] })
    const rescheduled = scheduleMatchWakeup(scheduledLater, 2, { causes: [1], swapCells: [10, 11] })
    const rescheduledEvents = matchEvents(rescheduled)
    expect(rescheduledEvents).toHaveLength(1)
    expect(rescheduledEvents[0]!.tick).toBe(2)
    const payload = rescheduledEvents[0]!.payload
    if (payload.kind !== 'match') throw new Error('Expected match event')
    expect(payload.request).toEqual({
      causes: [0, 1],
      swapExemptions: [
        { causes: [0], swapCells: [2, 3] },
        { causes: [1], swapCells: [10, 11] },
      ],
    })

    // A later wakeup coalesces into the existing earliest tick instead of
    // dropping either request or creating a second event.
    const coalescedLater = scheduleMatchWakeup(scheduledLater, 6, { causes: [1], swapCells: [4, 5] })
    const coalescedEvents = matchEvents(coalescedLater)
    expect(coalescedEvents).toHaveLength(1)
    expect(coalescedEvents[0]!.tick).toBe(5)
    const laterPayload = coalescedEvents[0]!.payload
    if (laterPayload.kind !== 'match') throw new Error('Expected match event')
    expect(laterPayload.request).toEqual({
      causes: [0, 1],
      swapExemptions: [
        { causes: [0], swapCells: [2, 3] },
        { causes: [1], swapCells: [4, 5] },
      ],
    })
  })

  it('collapses pre-existing duplicate match wakeups and preserves every request', () => {
    const fixture = createFixture({ layout: boardLayout() })
    const base = ageGate(fixture.game)
    let state = scheduleMatchWakeup(base, 5, { causes: [0], swapCells: [1, 2] })
    state = {
      ...state,
      queue: schedule(state.queue, 5, 'match', {
        kind: 'match',
        request: { causes: [2], swapCells: [7, 8] },
      }),
    }
    expect(matchEvents(state)).toHaveLength(2)
    const merged = scheduleMatchWakeup(state, 6, { causes: [4], swapCells: [5, 6] })
    const events = matchEvents(merged)
    expect(events).toHaveLength(1)
    expect(events[0]!.tick).toBe(5)
    const payload = events[0]!.payload
    if (payload.kind !== 'match') throw new Error('Expected match event')
    expect(payload.request).toEqual({
      causes: [0, 2, 4],
      swapExemptions: [
        { causes: [0], swapCells: [1, 2] },
        { causes: [2], swapCells: [7, 8] },
        { causes: [4], swapCells: [5, 6] },
      ],
    })
  })

  it('exempts independent coalesced swap formations by their own causes and coordinates', () => {
    const board: (Candy | null)[] = Array<Candy | null>(64).fill(null)
    const lineA = [9, 10, 11]
    const lineB = [41, 42, 43]
    const lineC = [57, 58, 59]
    let id = 1
    for (const index of [...lineA, ...lineB, ...lineC, 0]) board[index] = { id: id++, color: 'blue' }
    const fixture = createFixture({
      board,
      level: { topology: occupiedTopology([...lineA, ...lineB, ...lineC, 0]) },
    })
    const youngIds = [...lineA, ...lineB, ...lineC].map(index => fixture.game.board[index]!.id)
    const state = ageGate(fixture.game, {
      threshold: 2,
      boardAllIdle: false,
      lifecycle: youngLifecycle(board, youngIds),
    })
    // Keep the board active so the cached gate remains active after refresh.
    let active = withPendingArrival(state, fixture.game.board[0]!.id, 0, 5)

    // Coalesce two independent swaps: A at cells 9/10, B at cells 41/42.
    // Line C intersects neither pair and must stay deferred.
    active = scheduleMatchWakeup(active, 0, { causes: [1], swapCells: [9, 10] })
    active = scheduleMatchWakeup(active, 0, { causes: [3], swapCells: [41, 42] })
    const activeEvent = matchEvents(active)[0]!.payload
    if (activeEvent.kind !== 'match') throw new Error('Expected match event')
    const resolved = resolveMatches(active, activeEvent.request)

    const observations = resolved.matchObservations
    const observationA = observations.find(observation => observation.cells.some(cell => lineA.includes(cell)))
    const observationB = observations.find(observation => observation.cells.some(cell => lineB.includes(cell)))
    const observationC = observations.find(observation => observation.cells.some(cell => lineC.includes(cell)))
    expect(observationA?.swapExempt).toBe(true)
    expect(observationB?.swapExempt).toBe(true)
    expect(observationC?.swapExempt).toBe(false)
    expect(observationC?.reasons).toContain('insufficient-samples')
    for (const index of lineA) expect(resolved.game.board[index]).toBeNull()
    for (const index of lineB) expect(resolved.game.board[index]).toBeNull()
    for (const index of lineC) expect(resolved.game.board[index]).not.toBeNull()
    expect([...resolved.matchContext.deferred.values()].some(record => record.memberIds.includes(fixture.game.board[lineC[0]!]!.id))).toBe(true)
  })

  it('does not let a pending formation inherit a coalesced exemption from an unrelated cause', () => {
    const board: (Candy | null)[] = Array<Candy | null>(64).fill(null)
    const line = [9, 10, 11]
    let id = 1
    for (const index of [...line, 0]) board[index] = { id: id++, color: index === 0 ? 'red' : 'blue' }
    const fixture = createFixture({ board, level: { topology: occupiedTopology([...line, 0]) } })
    const youngIds = line.map(index => fixture.game.board[index]!.id)
    const base = ageGate(fixture.game, {
      threshold: 2,
      boardAllIdle: false,
      lifecycle: youngLifecycle(board, youngIds),
    })
    // The formation is already owned by cause 2; coalesced commands 1 and 3
    // include a coordinate pair overlapping its cells, but neither cause owns it.
    let state = withPendingArrival(base, fixture.game.board[0]!.id, 0, 5)
    state = { ...state, cellCauses: new Map<number, readonly number[]>(line.map(index => [index, [2]])) }
    state = scheduleMatchWakeup(state, 0, { causes: [1], swapCells: [9, 10] })
    state = scheduleMatchWakeup(state, 0, { causes: [3], swapCells: [41, 42] })
    const event = matchEvents(state)[0]!.payload
    if (event.kind !== 'match') throw new Error('Expected match event')
    const result = resolveMatches(state, event.request)
    const observation = result.matchObservations.find(candidate => candidate.cells.some(cell => line.includes(cell)))
    expect(observation?.swapExempt).toBe(false)
    expect(observation?.reasons).toContain('insufficient-samples')
    for (const index of line) expect(result.game.board[index]).not.toBeNull()
    const deferred = [...result.matchContext.deferred.values()]
    expect(deferred).toHaveLength(1)
    expect(deferred[0]!.owners.flatMap(owner => owner.causes)).not.toContain(1)
    expect(deferred[0]!.owners.flatMap(owner => owner.causes)).not.toContain(3)
  })

  it('applies a scoped exemption when the formation shares the command cause', () => {
    const board: (Candy | null)[] = Array<Candy | null>(64).fill(null)
    const line = [9, 10, 11]
    let id = 1
    for (const index of [...line, 0]) board[index] = { id: id++, color: index === 0 ? 'red' : 'blue' }
    const fixture = createFixture({ board, level: { topology: occupiedTopology([...line, 0]) } })
    const youngIds = line.map(index => fixture.game.board[index]!.id)
    let state = ageGate(fixture.game, {
      threshold: 2,
      boardAllIdle: false,
      lifecycle: youngLifecycle(board, youngIds),
    })
    state = withPendingArrival(state, fixture.game.board[0]!.id, 0, 5)
    state = { ...state, cellCauses: new Map<number, readonly number[]>(line.map(index => [index, [1]])) }
    state = scheduleMatchWakeup(state, 0, { causes: [1], swapCells: [9, 10] })
    const event = matchEvents(state)[0]!.payload
    if (event.kind !== 'match') throw new Error('Expected match event')
    const result = resolveMatches(state, event.request)
    const observation = result.matchObservations.find(candidate => candidate.cells.some(cell => line.includes(cell)))
    expect(observation?.swapExempt).toBe(true)
    for (const index of line) expect(result.game.board[index]).toBeNull()
  })

})
