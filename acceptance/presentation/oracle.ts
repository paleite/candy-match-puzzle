import { expect } from 'vitest'

import type { PresentationEvent } from '../../src/domain/presentation'
import type { RecordingState, TurnRecording } from '../../src/domain/recording'
import type { PlanOperation, PresentationPlan } from '../../src/presentation/plan'

const EPSILON = 1e-8

export function canonical(state: RecordingState): RecordingState {
  return {
    occupants: [...state.occupants]
      .map(occupant => ({ ...occupant, appearance: { ...occupant.appearance } }))
      .sort((first, second) => first.id - second.id),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

export function end(operation: PlanOperation): number {
  return operation.start + operation.duration
}

function milestoneOffset(operation: PlanOperation, milestone: string): number {
  if (milestone === 'start') return 0
  if (milestone === 'end') return operation.duration
  const offset = operation.milestones[milestone]
  expect(offset, `missing milestone ${milestone} on ${operation.id}`).toBeDefined()
  return offset!
}

/** Independent reconstruction: consumes only initial state and recorded structural deltas. */
export function reconstruct(recording: TurnRecording): RecordingState {
  const occupants = new Map(recording.initial.occupants.map(occupant => [occupant.id, { ...occupant, appearance: { ...occupant.appearance } }]))
  const layers = {
    jelly: [...recording.initial.layers.jelly],
    frosting: [...recording.initial.layers.frosting],
    chocolate: [...recording.initial.layers.chocolate],
    overlay: [...recording.initial.layers.overlay],
  }
  let hud = { ...recording.initial.hud }
  const seen = new Set<string>()
  let previousTick = Number.NEGATIVE_INFINITY
  for (const event of recording.events) {
    expect(seen.has(event.id), `duplicate event id ${event.id}`).toBe(false)
    expect(event.tick).toBeGreaterThanOrEqual(previousTick)
    previousTick = event.tick
    for (const cause of event.causes) expect(seen.has(cause), `unknown cause ${cause} on ${event.id}`).toBe(true)
    seen.add(event.id)
    // eslint-disable-next-line @typescript-eslint/no-use-before-define
    applyRecordingEvent(event)
  }
  return canonical({ occupants: [...occupants.values()], layers, hud })

  function applyRecordingEvent(event: PresentationEvent): void {
    switch (event.kind) {
      case 'swap': {
        if (!event.accepted) return
        const first = occupants.get(event.command.first.id)
        const second = occupants.get(event.command.second.id)
        expect(first?.cell).toBe(event.command.first.index)
        expect(second?.cell).toBe(event.command.second.index)
        if (!first || !second) throw new Error('Swap references missing occupant')
        first.cell = event.command.second.index
        second.cell = event.command.first.index
        return
      }
      case 'move': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.from)
        if (!occupant) throw new Error('Move references missing occupant')
        occupant.cell = event.to
        return
      }
      case 'remove': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.cell)
        occupants.delete(event.occupantId)
        return
      }
      case 'spawn': {
        expect(occupants.has(event.occupantId)).toBe(false)
        occupants.set(event.occupantId, {
          id: event.occupantId,
          cell: event.cell,
          appearance: {
            color: event.color,
            ...(event.special ? { special: event.special } : {}),
            ...(event.licorice ? { licorice: true } : {}),
            ...(event.temporary ? { temporary: event.temporary } : {}),
          },
        })
        return
      }
      case 'creation': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.anchor)
        if (!occupant) throw new Error('Creation references missing occupant')
        occupant.appearance = { color: event.color, special: event.special }
        return
      }
      case 'conversion': {
        const occupant = occupants.get(event.occupantId)
        expect(occupant?.cell).toBe(event.anchor)
        if (!occupant) throw new Error('Conversion references missing occupant')
        occupant.appearance = { ...occupant.appearance, color: event.color, special: event.special }
        return
      }
      case 'layer': {
        layers.jelly[event.index] = event.jelly
        layers.frosting[event.index] = event.frosting
        layers.chocolate[event.index] = event.chocolate
        layers.overlay[event.index] = event.overlay
        return
      }
      case 'hud': {
        hud = { score: event.score, moves: event.moves, remaining: event.remaining, status: event.status }
        return
      }
      case 'damage':
      case 'combo':
      case 'booster':
        return
      case 'special':
        if (event.special === 'wrapped' && event.phase === 'second') {
          expect(event.sourceOccupantId).toBeDefined()
          const source = event.sourceOccupantId === undefined ? undefined : occupants.get(event.sourceOccupantId)
          expect(source?.cell, `wrapped second blast anchor for ${event.id}`).toBe(event.anchor)
        }
        return
    }
  }
}

/** Independent evaluation of the final presentation state from the plan's structural operations. */
export function evaluatePlan(plan: PresentationPlan): RecordingState {
  const occupants = new Map(plan.initial.occupants.map(occupant => [occupant.id, { ...occupant, appearance: { ...occupant.appearance } }]))
  const layers = {
    jelly: [...plan.initial.layers.jelly],
    frosting: [...plan.initial.layers.frosting],
    chocolate: [...plan.initial.layers.chocolate],
    overlay: [...plan.initial.layers.overlay],
  }
  let hud = { ...plan.initial.hud }
  const ordered = [...plan.operations].sort((first, second) => first.start - second.start || first.eventSequence - second.eventSequence)
  for (const operation of ordered) {
    switch (operation.kind) {
      case 'swap': {
        if (!operation.event.accepted) break
        const first = occupants.get(operation.event.command.first.id)
        const second = occupants.get(operation.event.command.second.id)
        expect(first?.cell).toBe(operation.event.command.first.index)
        expect(second?.cell).toBe(operation.event.command.second.index)
        if (!first || !second) throw new Error('Swap operation references missing occupant')
        first.cell = operation.event.command.second.index
        second.cell = operation.event.command.first.index
        break
      }
      case 'move': {
        const occupant = occupants.get(operation.occupantId)
        expect(occupant).toBeDefined()
        if (!occupant) throw new Error('Move operation references missing occupant')
        occupant.cell = operation.to
        break
      }
      case 'spawn': {
        expect(occupants.has(operation.event.occupantId)).toBe(false)
        occupants.set(operation.event.occupantId, {
          id: operation.event.occupantId,
          cell: operation.event.cell,
          appearance: {
            color: operation.event.color,
            ...(operation.event.special ? { special: operation.event.special } : {}),
            ...(operation.event.licorice ? { licorice: true } : {}),
            ...(operation.event.temporary ? { temporary: operation.event.temporary } : {}),
          },
        })
        break
      }
      case 'creation': {
        const occupant = occupants.get(operation.event.occupantId)
        expect(occupant?.cell).toBe(operation.event.anchor)
        if (!occupant) throw new Error('Creation operation references missing occupant')
        occupant.appearance = { color: operation.event.color, special: operation.event.special }
        break
      }
      case 'conversion': {
        const occupant = occupants.get(operation.event.occupantId)
        expect(occupant).toBeDefined()
        if (!occupant) throw new Error('Conversion operation references missing occupant')
        occupant.appearance = { ...occupant.appearance, color: operation.event.color, special: operation.event.special }
        break
      }
      case 'clear': {
        const occupant = occupants.get(operation.event.occupantId)
        expect(occupant?.cell).toBe(operation.event.cell)
        occupants.delete(operation.event.occupantId)
        break
      }
      case 'layer': {
        layers.jelly[operation.event.index] = operation.event.jelly
        layers.frosting[operation.event.index] = operation.event.frosting
        layers.chocolate[operation.event.index] = operation.event.chocolate
        layers.overlay[operation.event.index] = operation.event.overlay
        break
      }
      case 'hud': {
        hud = {
          score: operation.event.score,
          moves: operation.event.moves,
          remaining: operation.event.remaining,
          status: operation.event.status,
        }
        break
      }
      case 'effect':
        break
    }
  }
  return canonical({ occupants: [...occupants.values()], layers, hud })
}

/** Validate structural, temporal and coverage invariants of a plan. */
export function validate(recording: TurnRecording, plan: PresentationPlan): void {
  expect(reconstruct(recording)).toEqual(canonical(recording.final))
  expect(canonical(plan.initial)).toEqual(canonical(recording.initial))
  expect(canonical(plan.final)).toEqual(canonical(recording.final))
  const operations = new Map(plan.operations.map(operation => [operation.id, operation]))
  expect(operations.size, 'unique operation ids').toBe(plan.operations.length)
  expect(Number.isFinite(plan.duration) && plan.duration >= 0).toBe(true)

  const coveredEvents = new Set<string>()
  const coveredById = new Map<string, number>()
  for (const operation of plan.operations) {
    coveredById.set(operation.eventId, (coveredById.get(operation.eventId) ?? 0) + 1)
    coveredEvents.add(operation.eventId)
    expect(Number.isFinite(operation.start) && operation.start >= 0, `${operation.id} valid start`).toBe(true)
    expect(Number.isFinite(operation.duration) && operation.duration >= 0, `${operation.id} valid duration`).toBe(true)
    expect(end(operation)).toBeLessThanOrEqual(plan.duration + EPSILON)
    for (const [name, value] of Object.entries(operation.milestones)) {
      expect(Number.isFinite(value), `${operation.id} finite milestone ${name}`).toBe(true)
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(operation.duration + EPSILON)
    }
    for (const dependency of operation.dependencies) {
      const source = operations.get(dependency.operationId)
      expect(source, `dependency ${dependency.operationId} exists`).toBeDefined()
      if (!source) continue
      const offset = milestoneOffset(source, dependency.milestone)
      expect(Number.isFinite(offset)).toBe(true)
      expect(Number.isFinite(dependency.offset)).toBe(true)
      expect(operation.start + EPSILON, `${operation.id} waits for ${source.id}.${dependency.milestone}+${dependency.offset}`).toBeGreaterThanOrEqual(source.start + offset + dependency.offset)
    }
  }
  const recordingEvents = new Set(recording.events.map(event => event.id))
  for (const event of recording.events) expect(coveredEvents.has(event.id), `event ${event.id} covered`).toBe(true)
  for (const eventId of coveredEvents) expect(recordingEvents.has(eventId), `unknown event ${eventId}`).toBe(true)
  for (const [eventId, count] of coveredById) expect(count, `event ${eventId} has one operation`).toBe(1)

  // Dependency graph must be acyclic.
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string): void => {
    expect(visiting.has(id), `cycle at ${id}`).toBe(false)
    if (visited.has(id)) return
    visiting.add(id)
    for (const dependency of operations.get(id)!.dependencies) visit(dependency.operationId)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of operations.keys()) visit(id)

  // A sprite may have only one active position track at a time.
  type Track = Readonly<{ occupantId: number; start: number; end: number; operationId: string }>
  const tracks: Track[] = []
  for (const operation of plan.operations) {
    if (operation.kind === 'move') {
      tracks.push({ occupantId: operation.occupantId, start: operation.start, end: end(operation), operationId: operation.id })
    } else if (operation.kind === 'swap' && operation.event.accepted) {
      tracks.push({ occupantId: operation.event.command.first.id, start: operation.start, end: end(operation), operationId: operation.id })
      tracks.push({ occupantId: operation.event.command.second.id, start: operation.start, end: end(operation), operationId: operation.id })
    }
  }
  for (const first of tracks) {
    for (const second of tracks) {
      if (first === second || first.occupantId !== second.occupantId) continue
      const overlap = Math.min(first.end, second.end) - Math.max(first.start, second.start)
      expect(overlap, `overlapping tracks for occupant ${first.occupantId}: ${first.operationId} and ${second.operationId}`).toBeLessThanOrEqual(EPSILON)
    }
  }

  // Sprite lifetimes and destination availability over structural operations.
  type Interval = Readonly<{ occupantId: number; start: number; end: number; cell: number; operationId: string }>
  const intervals: Interval[] = []
  const births = new Map<number, number>()
  const deaths = new Map<number, number>()
  for (const occupant of recording.initial.occupants) births.set(occupant.id, 0)
  for (const operation of plan.operations) {
    if (operation.kind === 'spawn') {
      expect(births.has(operation.event.occupantId), `duplicate birth for ${operation.event.occupantId}`).toBe(false)
      births.set(operation.event.occupantId, operation.start)
    }
  }
  for (const operation of plan.operations) {
    if (operation.kind === 'clear') {
      expect(deaths.has(operation.occupantId), `duplicate death for ${operation.occupantId}`).toBe(false)
      deaths.set(operation.occupantId, end(operation))
      expect(operation.start + EPSILON, `clear after birth for ${operation.occupantId}`).toBeGreaterThanOrEqual((births.get(operation.occupantId) ?? 0))
    } else if (operation.kind === 'move') {
      expect(operation.start + EPSILON, `move after birth for ${operation.occupantId}`).toBeGreaterThanOrEqual((births.get(operation.occupantId) ?? 0))
      const death = deaths.get(operation.occupantId)
      if (death !== undefined) expect(end(operation)).toBeLessThanOrEqual(death + EPSILON)
    }
  }

  // Build each occupant's occupied-cell intervals.
  const currentIntervals = new Map<number, { cell: number; start: number }>()
  for (const occupant of recording.initial.occupants) {
    currentIntervals.set(occupant.id, { cell: occupant.cell, start: Number.NEGATIVE_INFINITY })
  }
  const structured = [...plan.operations].sort((first, second) => first.start - second.start || first.eventSequence - second.eventSequence)
  const occupantsState = new Map<number, { cell: number; since: number }>()
  for (const occupant of recording.initial.occupants) occupantsState.set(occupant.id, { cell: occupant.cell, since: Number.NEGATIVE_INFINITY })
  const closeOccupant = (id: number, at: number): void => {
    const current = occupantsState.get(id)
    if (!current) return
    intervals.push({ occupantId: id, start: current.since, end: at, cell: current.cell, operationId: 'interval' })
    occupantsState.delete(id)
  }
  for (const operation of structured) {
    if (operation.kind === 'move' && operation.reason === 'transport') {
      const destination = occupantsState.get(operation.occupantId)
      expect(destination?.cell).toBe(operation.from)
      const occupiedAtStart = intervals.some(interval => interval.cell === operation.to && interval.start <= operation.start + EPSILON && interval.end > operation.start + EPSILON) ||
        [...occupantsState.values()].some(occupant => occupant.cell === operation.to && occupant.since <= operation.start + EPSILON)
      expect(occupiedAtStart, `destination cell ${operation.to} available for ${operation.id}`).toBe(false)
      closeOccupant(operation.occupantId, operation.start)
      occupantsState.set(operation.occupantId, { cell: operation.to, since: end(operation) })
    } else if (operation.kind === 'move' && operation.reason === 'shuffle') {
      // Shuffle is a simultaneous permutation of occupied cells.
      const current = occupantsState.get(operation.occupantId)
      expect(current?.cell, `shuffle from cell for ${operation.id}`).toBe(operation.from)
      closeOccupant(operation.occupantId, operation.start)
      occupantsState.set(operation.occupantId, { cell: operation.to, since: end(operation) })
    } else if (operation.kind === 'conversion') {
      const current = occupantsState.get(operation.event.occupantId)
      expect(current?.cell, `conversion anchor for ${operation.id}`).toBe(operation.event.anchor)
    } else if (operation.kind === 'clear') {
      expect(occupantsState.get(operation.occupantId)?.cell).toBe(operation.cell)
      closeOccupant(operation.occupantId, end(operation))
      // Cell stays occupied until the crush finishes; close interval at end already.
    } else if (operation.kind === 'spawn') {
      const id = operation.event.occupantId
      const cell = operation.event.cell
      const occupied = [...occupantsState.values()].some(occupant => occupant.cell === cell)
      expect(occupied, `spawn destination cell ${cell} available for ${operation.id}`).toBe(false)
      occupantsState.set(id, { cell, since: operation.start })
    } else if (operation.kind === 'creation') {
      const id = operation.event.occupantId
      const current = occupantsState.get(id)
      expect(current?.cell).toBe(operation.event.anchor)
    } else if (operation.kind === 'swap' && operation.event.accepted) {
      const firstId = operation.event.command.first.id
      const secondId = operation.event.command.second.id
      const first = occupantsState.get(firstId)
      const second = occupantsState.get(secondId)
      expect(first?.cell).toBe(operation.event.command.first.index)
      expect(second?.cell).toBe(operation.event.command.second.index)
      closeOccupant(firstId, operation.start)
      closeOccupant(secondId, operation.start)
      occupantsState.set(firstId, { cell: operation.event.command.second.index, since: end(operation) })
      occupantsState.set(secondId, { cell: operation.event.command.first.index, since: end(operation) })
    }
  }
  for (const [id, current] of [...occupantsState]) {
    const endAt = deaths.get(id) ?? Number.POSITIVE_INFINITY
    intervals.push({ occupantId: id, start: current.since, end: endAt, cell: current.cell, operationId: 'interval' })
  }

  // Every occupant occupies at most one cell at any time (zero-length boundary allowed).
  for (let first = 0; first < intervals.length; first++) {
    for (let second = first + 1; second < intervals.length; second++) {
      const a = intervals[first]!
      const b = intervals[second]!
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start)
      if (a.occupantId === b.occupantId) expect(overlap, `duplicate sprite lifetime for ${a.occupantId}`).toBeLessThanOrEqual(EPSILON)
      else if (a.cell === b.cell) expect(overlap, `two visible occupants share cell ${a.cell}: ${a.occupantId} and ${b.occupantId}`).toBeLessThanOrEqual(EPSILON)
    }
  }

  expect(evaluatePlan(plan)).toEqual(canonical(recording.final))
}

export function findOperation(plan: PresentationPlan, eventId: string): PlanOperation {
  const operation = plan.operations.find(candidate => candidate.eventId === eventId)
  expect(operation, `operation for event ${eventId}`).toBeDefined()
  return operation!
}

export function operationsForCell(plan: PresentationPlan, kind: PlanOperation['kind'], cell: number): readonly PlanOperation[] {
  return plan.operations.filter(operation => operation.kind === kind && (operation.kind === 'move' ? operation.to === cell : operation.kind === 'clear' || operation.kind === 'spawn' || operation.kind === 'creation' || operation.kind === 'layer' || operation.kind === 'conversion' ? ('cell' in operation ? operation.cell === cell : false) : false))
}
