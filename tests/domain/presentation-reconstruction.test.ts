import { describe, expect, it } from 'vitest'

import { createGame, type Game, size } from '../../src/domain/core'
import { validateCommand } from '../../src/domain/interaction'
import type { PresentationEvent } from '../../src/domain/presentation'
import { type RecordingState, resolveBoosterTurn, resolveSwapTurn, type TurnRecording } from '../../src/domain/recording'
import { levels } from '../../src/levels/campaign'
import { buildPresentationPlan, type PlanOperation, type PresentationPlan } from '../../src/presentation/plan'
import { PRESENTATION_TIMING, type PresentationTiming, stripeImpactSeconds, stripePropagationSeconds } from '../../src/presentation/timing'
import { chooseMove } from '../../src/simulation/simulator'
import { boardLayout, createFixture } from './fixtures'

type Turn = Readonly<{ recording: TurnRecording; game: Game }>
type MapOperation = Extract<PlanOperation, { kind: 'move' }>
type WrappedEvent = Extract<TurnRecording['events'][number], { kind: 'special'; special: 'wrapped' }>
type FishEvent = Exclude<Extract<PresentationEvent, { kind: 'special' }>, Extract<PresentationEvent, { kind: 'special'; special: 'wrapped' }>>
type ComboEvent = Extract<TurnRecording['events'][number], { kind: 'combo' }>

const EPSILON = 1e-8

function canonical(state: RecordingState): RecordingState {
  return {
    occupants: [...state.occupants].map(occupant => ({ ...occupant, appearance: { ...occupant.appearance } })).sort((first, second) => first.id - second.id),
    layers: {
      jelly: [...state.layers.jelly],
      frosting: [...state.layers.frosting],
      chocolate: [...state.layers.chocolate],
      overlay: [...state.layers.overlay],
    },
    hud: { ...state.hud },
  }
}

function scaledTiming(factor: number): PresentationTiming {
  const scaled = {} as Record<keyof PresentationTiming, number>
  for (const key of Object.keys(PRESENTATION_TIMING) as (keyof PresentationTiming)[]) scaled[key] = PRESENTATION_TIMING[key] * factor
  return Object.freeze(scaled)
}

function operationEnd(operation: PlanOperation): number {
  return operation.start + operation.duration
}

function milestoneValue(operation: PlanOperation, milestone: string): number {
  if (milestone === 'start') return 0
  if (milestone === 'end') return operation.duration
  const value = operation.milestones[milestone]
  if (value === undefined) throw new Error(`Missing milestone ${milestone} on ${operation.id}`)
  return value
}

function swapCommand(game: Game, firstIndex: number, secondIndex: number) {
  const first = game.board[firstIndex]
  const second = game.board[secondIndex]
  if (!first || !second) throw new Error('Swap requires two occupants')
  return { first: { index: firstIndex, id: first.id }, second: { index: secondIndex, id: second.id } }
}

function resolveSwap(game: Game, first: number, second: number): Turn {
  const command = swapCommand(game, first, second)
  expect(validateCommand(game, new Set(), command, size)).toBe(true)
  const resolved = resolveSwapTurn(game, command)
  return { recording: resolved.recording, game: resolved.game }
}

function resolveBooster(game: Game, booster: 'hammer' | 'shuffle' | 'extraMoves'): Turn | null {
  const inventory = { hammer: 1, shuffle: 1, extraMoves: 1 } as const
  if (booster === 'hammer') {
    const index = game.board.findIndex(occupant => occupant !== null)
    const occupant = game.board[index]
    if (!occupant) return null
    const result = resolveBoosterTurn(game, { booster, target: { index, id: occupant.id } }, inventory)
    return result.accepted ? { recording: result.recording, game: result.game } : null
  }
  const result = resolveBoosterTurn(game, { booster }, inventory)
  return result.accepted ? { recording: result.recording, game: result.game } : null
}

function pushes(plan: PresentationPlan): readonly Extract<PlanOperation, { kind: 'move' }>[] {
  return plan.operations.filter((operation): operation is MapOperation => operation.kind === 'move')
}

/** Replay plan operations in player execution order, verifying structural and availability invariants. */
function simulatePlan(plan: PresentationPlan, label: string): RecordingState {
  const occupants = new Map(plan.initial.occupants.map(occupant => [occupant.id, { id: occupant.id, cell: occupant.cell, appearance: { ...occupant.appearance } }]))
  const layers = {
    jelly: [...plan.initial.layers.jelly],
    frosting: [...plan.initial.layers.frosting],
    chocolate: [...plan.initial.layers.chocolate],
    overlay: [...plan.initial.layers.overlay],
  }
  let hud = { ...plan.initial.hud }
  const cellOccupant = new Map<number, number>()
  for (const occupant of occupants.values()) cellOccupant.set(occupant.cell, occupant.id)
  const vacatedBy = new Map<number, PlanOperation>()
  const lastOperation = new Map<number, PlanOperation>()
  const checkEntry = (cell: number, operation: PlanOperation, followsFall: boolean): void => {
    const vacancy = vacatedBy.get(cell)
    if (!vacancy) return
    const release = vacancy.kind === 'clear'
      ? operationEnd(vacancy)
      : vacancy.kind === 'move' && vacancy.reason === 'transport' && followsFall
        ? vacancy.start
        : operationEnd(vacancy)
    expect(operation.start + EPSILON, `entry into cell ${cell} waits for ${vacancy.id}`).toBeGreaterThanOrEqual(release)
  }
  const operations = [...plan.operations].sort((first, second) => first.start - second.start || first.eventSequence - second.eventSequence)
  for (let index = 0; index < operations.length; index++) {
    const operation = operations[index]!
    const context = `${label} ${operation.id}`
    switch (operation.kind) {
      case 'swap': {
        if (!operation.event.accepted) break
        const first = occupants.get(operation.event.command.first.id)
        const second = occupants.get(operation.event.command.second.id)
        expect(first, `${context} swap first exists`).toBeDefined()
        expect(second, `${context} swap second exists`).toBeDefined()
        if (!first || !second) break
        expect(first.cell, `${context} first cell`).toBe(operation.event.command.first.index)
        expect(second.cell, `${context} second cell`).toBe(operation.event.command.second.index)
        cellOccupant.delete(first.cell)
        cellOccupant.delete(second.cell)
        first.cell = operation.event.command.second.index
        second.cell = operation.event.command.first.index
        cellOccupant.set(first.cell, first.id)
        cellOccupant.set(second.cell, second.id)
        vacatedBy.delete(first.cell)
        vacatedBy.delete(second.cell)
        lastOperation.set(first.id, operation)
        lastOperation.set(second.id, operation)
        break
      }
      case 'move': {
        const run: MapOperation[] = [operation]
        while (index + 1 < operations.length) {
          const next = operations[index + 1]!
          if (next.kind !== 'move' || next.reason !== 'shuffle' || operation.reason !== 'shuffle' || next.start !== operation.start) break
          run.push(next)
          index++
        }
        if (operation.reason === 'shuffle') {
          const destinations = new Set<number>()
          for (const move of run) {
            const occupant = occupants.get(move.occupantId)
            expect(occupant, `${context} shuffle occupant ${move.occupantId} exists`).toBeDefined()
            if (!occupant) continue
            expect(occupant.cell, `${context} shuffle from cell`).toBe(move.from)
            expect(destinations.has(move.to), `${context} shuffle destination ${move.to} unique`).toBe(false)
            destinations.add(move.to)
            const last = lastOperation.get(move.occupantId)
            if (last) expect(move.start + EPSILON, `${context} shuffle waits for ${last.id}`).toBeGreaterThanOrEqual(operationEnd(last))
          }
          for (const move of run) cellOccupant.delete(move.from)
          for (const move of run) {
            const occupant = occupants.get(move.occupantId)!
            occupant.cell = move.to
            cellOccupant.set(move.to, move.occupantId)
            vacatedBy.delete(move.to)
            lastOperation.set(move.occupantId, move)
          }
          break
        }
        const occupant = occupants.get(operation.occupantId)
        expect(occupant, `${context} move occupant exists`).toBeDefined()
        if (!occupant) break
        expect(occupant.cell, `${context} move from cell`).toBe(operation.from)
        expect(cellOccupant.get(operation.to), `${context} destination ${operation.to} empty at start`).toBeUndefined()
        const vacancy = vacatedBy.get(operation.to)
        const followsFall = vacancy?.kind === 'move' && vacancy.reason === 'transport'
          && vacancy.to - vacancy.from === size && operation.to - operation.from === size
        checkEntry(operation.to, operation, followsFall)
        const last = lastOperation.get(occupant.id)
        if (last) {
          const ridesWarning = last.kind === 'spawn' && last.event.temporary === 'wrapped'
          const fallsOnReveal = last.kind === 'creation' && last.milestones.reveal === 0
          const readyAt = ridesWarning ? last.start : fallsOnReveal ? last.start + (last.milestones.reveal ?? 0) : operationEnd(last)
          expect(operation.start + EPSILON, `${context} waits for ${last.id}`).toBeGreaterThanOrEqual(readyAt)
        }
        cellOccupant.delete(operation.from)
        occupant.cell = operation.to
        cellOccupant.set(operation.to, occupant.id)
        vacatedBy.delete(operation.to)
        vacatedBy.set(operation.from, operation)
        lastOperation.set(occupant.id, operation)
        break
      }
      case 'spawn': {
        const event = operation.event
        expect(occupants.has(event.occupantId), `${context} spawn new id`).toBe(false)
        expect(cellOccupant.get(event.cell), `${context} spawn cell ${event.cell} empty`).toBeUndefined()
        const vacancy = vacatedBy.get(event.cell)
        const entersFromTop = event.source === 'dispenser' && event.cell < size
        const followsFall = entersFromTop && vacancy?.kind === 'move' && vacancy.reason === 'transport' && vacancy.to - vacancy.from === size
        checkEntry(event.cell, operation, followsFall)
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
        cellOccupant.set(event.cell, event.occupantId)
        vacatedBy.delete(event.cell)
        lastOperation.set(event.occupantId, operation)
        break
      }
      case 'creation': {
        const occupant = occupants.get(operation.event.occupantId)
        expect(occupant, `${context} creation occupant exists`).toBeDefined()
        if (!occupant) break
        expect(occupant.cell, `${context} creation anchor cell`).toBe(operation.event.anchor)
        const last = lastOperation.get(occupant.id)
        if (last) expect(operation.start + EPSILON, `${context} creation waits for ${last.id}`).toBeGreaterThanOrEqual(operationEnd(last))
        checkEntry(operation.event.anchor, operation, false)
        occupant.appearance = { color: operation.event.color, special: operation.event.special }
        lastOperation.set(occupant.id, operation)
        break
      }
      case 'conversion': {
        const occupant = occupants.get(operation.event.occupantId)
        expect(occupant, `${context} conversion occupant exists`).toBeDefined()
        if (!occupant) break
        expect(occupant.cell, `${context} conversion anchor cell`).toBe(operation.event.anchor)
        const last = lastOperation.get(occupant.id)
        if (last) expect(operation.start + EPSILON, `${context} conversion waits for ${last.id}`).toBeGreaterThanOrEqual(operationEnd(last))
        occupant.appearance = { ...occupant.appearance, color: operation.event.color, special: operation.event.special }
        lastOperation.set(occupant.id, operation)
        break
      }
      case 'clear': {
        const occupant = occupants.get(operation.occupantId)
        expect(occupant, `${context} clear occupant exists`).toBeDefined()
        expect(occupant?.cell, `${context} clear cell`).toBe(operation.cell)
        const last = lastOperation.get(operation.occupantId)
        if (last) expect(operation.start + EPSILON, `${context} clear waits for ${last.id}`).toBeGreaterThanOrEqual(operationEnd(last))
        expect(cellOccupant.get(operation.cell), `${context} clear maps occupant`).toBe(operation.occupantId)
        cellOccupant.delete(operation.cell)
        occupants.delete(operation.occupantId)
        vacatedBy.set(operation.cell, operation)
        lastOperation.delete(operation.occupantId)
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
      case 'sugarCrush':
        break
    }
  }
  for (const occupant of occupants.values()) {
    expect(cellOccupant.get(occupant.cell), `${label} final cell ${occupant.cell} maps ${occupant.id}`).toBe(occupant.id)
  }
  expect(cellOccupant.size, `${label} unique visible occupants`).toBe(occupants.size)
  return canonical({ occupants: [...occupants.values()], layers, hud })
}

function findLineSource(
  recording: TurnRecording,
  plan: PresentationPlan,
  cause: Readonly<{ special: 'horizontal' | 'vertical'; anchor: number; occupantId?: number }>,
  beforeSequence: number,
  timing: PresentationTiming,
): Readonly<{ operation: PlanOperation; offset: number; anchor: number; orientation: 'horizontal' | 'vertical' }> | null {
  let combo: ComboEvent | undefined
  let specialOp: PlanOperation | undefined
  for (const event of recording.events) {
    if (event.sequence >= beforeSequence) break
    if (event.kind === 'special' && (event.special === 'horizontal' || event.special === 'vertical') && event.occupantId === cause.occupantId) {
      specialOp = plan.operations.find(operation => operation.eventId === event.id) ?? specialOp
    }
    if (event.kind === 'combo' && event.occupantId === cause.occupantId) {
      const anchorRow = Math.floor(event.anchor / size)
      const anchorColumn = event.anchor % size
      if (cause.special === 'horizontal') {
        const match = event.rows.some(row => row * size + anchorColumn === cause.anchor)
        if (match) combo = event
      } else {
        const match = event.columns.some(column => anchorRow * size + column === cause.anchor)
        if (match) combo = event
      }
    }
  }
  if (specialOp) return { operation: specialOp, offset: 0, anchor: cause.anchor, orientation: cause.special }
  if (!combo) return null
  const mergeEnd = timing.wrappedStripeMergeSeconds
  const rowOffset = mergeEnd + (combo.stripe === 'horizontal' ? 0 : timing.wrappedStripePhaseStaggerSeconds)
  const columnOffset = mergeEnd + (combo.stripe === 'vertical' ? 0 : timing.wrappedStripePhaseStaggerSeconds)
  const operation = plan.operations.find(entry => entry.eventId === combo.id)
  if (!operation) return null
  return { operation, offset: cause.special === 'horizontal' ? rowOffset : columnOffset, anchor: cause.anchor, orientation: cause.special }
}

function bombSchedule(recording: TurnRecording, cause: Readonly<{ special: 'bomb'; anchor: number; occupantId?: number }>): Readonly<{ order: ReadonlyMap<number, number> }> {
  const anchors = new Set<number>()
  for (const event of recording.events) {
    if (event.kind !== 'conversion' || event.cause?.special !== 'bomb') continue
    if (event.cause.occupantId !== cause.occupantId || event.cause.anchor !== cause.anchor) continue
    anchors.add(event.anchor)
  }
  const order = new Map<number, number>()
  for (const anchor of [...anchors].sort((first, second) => first - second)) order.set(anchor, order.size)
  return { order }
}

function verifyTurn(recording: TurnRecording, plan: PresentationPlan, timing: PresentationTiming, label: string): void {
  expect(canonical(plan.initial), `${label} plan initial`).toEqual(canonical(recording.initial))
  expect(canonical(plan.final), `${label} plan final`).toEqual(canonical(recording.final))
  expect(plan.operations.length, `${label} operation count`).toBe(recording.events.length)
  expect(Number.isFinite(plan.duration) && plan.duration >= 0, `${label} plan duration`).toBe(true)

  const operations = new Map<string, PlanOperation>()
  const covered = new Set<string>()
  const recordingById = new Map(recording.events.map(event => [event.id, event]))
  for (const operation of plan.operations) {
    expect(operations.has(operation.id), `${label} unique ${operation.id}`).toBe(false)
    operations.set(operation.id, operation)
    expect(covered.has(operation.eventId), `${label} one operation for ${operation.eventId}`).toBe(false)
    covered.add(operation.eventId)
    expect(recordingById.has(operation.eventId), `${label} known event ${operation.eventId}`).toBe(true)
    expect(Number.isFinite(operation.start) && operation.start >= 0, `${label} ${operation.id} start`).toBe(true)
    expect(Number.isFinite(operation.duration) && operation.duration >= 0, `${label} ${operation.id} duration`).toBe(true)
    expect(operationEnd(operation), `${label} ${operation.id} inside plan`).toBeLessThanOrEqual(plan.duration + EPSILON)
    for (const [name, value] of Object.entries(operation.milestones)) {
      expect(Number.isFinite(value), `${label} ${operation.id} milestone ${name} finite`).toBe(true)
      expect(value, `${label} ${operation.id} milestone ${name} nonnegative`).toBeGreaterThanOrEqual(0)
      expect(value, `${label} ${operation.id} milestone ${name} bounded`).toBeLessThanOrEqual(operation.duration + EPSILON)
    }
    for (const dependency of operation.dependencies) {
      const source = operations.get(dependency.operationId)
      expect(source, `${label} ${operation.id} dependency ${dependency.operationId} exists`).toBeDefined()
      if (!source) continue
      expect(operation.start + EPSILON, `${label} ${operation.id} waits for ${source.id}.${dependency.milestone}+${dependency.offset}`)
        .toBeGreaterThanOrEqual(source.start + milestoneValue(source, dependency.milestone) + dependency.offset)
    }
    const event = recordingById.get(operation.eventId)
    if (event) {
      const expectedKind = event.kind === 'remove' ? 'clear' : event.kind === 'damage' || event.kind === 'combo' || event.kind === 'special' || event.kind === 'booster' ? 'effect' : event.kind
      expect(operation.kind, `${label} ${operation.id} matches ${event.kind}`).toBe(expectedKind)
    }
  }
  for (const event of recording.events) expect(covered.has(event.id), `${label} event ${event.id} covered`).toBe(true)
  for (const cue of plan.cues) {
    expect(Number.isFinite(cue.time) && cue.time >= 0 && cue.time <= plan.duration + EPSILON, `${label} cue ${cue.sound} time`).toBe(true)
  }
  for (let first = 1; first < plan.cues.length; first++) expect(plan.cues[first]!.time).toBeGreaterThanOrEqual(plan.cues[first - 1]!.time)

  // Acyclic dependency graph.
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (id: string): void => {
    expect(visiting.has(id), `${label} dependency cycle at ${id}`).toBe(false)
    if (visited.has(id)) return
    visiting.add(id)
    for (const dependency of operations.get(id)!.dependencies) visit(dependency.operationId)
    visiting.delete(id)
    visited.add(id)
  }
  for (const id of operations.keys()) visit(id)

  // Position track exclusivity for a sprite.
  type Track = Readonly<{ occupantId: number; start: number; end: number; operationId: string }>
  const tracks: Track[] = []
  for (const operation of plan.operations) {
    if (operation.kind === 'move') tracks.push({ occupantId: operation.occupantId, start: operation.start, end: operationEnd(operation), operationId: operation.id })
    if (operation.kind === 'swap' && operation.event.accepted) {
      tracks.push({ occupantId: operation.event.command.first.id, start: operation.start, end: operationEnd(operation), operationId: operation.id })
      tracks.push({ occupantId: operation.event.command.second.id, start: operation.start, end: operationEnd(operation), operationId: operation.id })
    }
  }
  for (const first of tracks) {
    for (const second of tracks) {
      if (first === second || first.occupantId !== second.occupantId) continue
      const overlap = Math.min(first.end, second.end) - Math.max(first.start, second.start)
      expect(overlap, `${label} overlapping tracks ${first.operationId}/${second.operationId}`).toBeLessThanOrEqual(EPSILON)
    }
  }

  // Replaying operations in execution order reconstructs the final visible state.
  const simulated = simulatePlan(plan, label)
  expect(simulated, `${label} replay final state`).toEqual(canonical(recording.final))

  const operationByEvent = (eventId: string): PlanOperation => {
    const operation = plan.operations.find(candidate => candidate.eventId === eventId)
    if (!operation) throw new Error(`${label}: missing operation for ${eventId}`)
    return operation
  }
  const clearsCausedBy = (damageId: string): readonly Extract<PlanOperation, { kind: 'clear' }>[] => recording.events.flatMap(event =>
    event.kind === 'remove' && event.causes.includes(damageId)
      ? [operationByEvent(event.id)].filter((operation): operation is Extract<PlanOperation, { kind: 'clear' }> => operation.kind === 'clear')
      : [])

  // Creation reveal rules: only future transport in the same occupant lifecycle makes a special appear immediately.
  const creations = recording.events.filter(event => event.kind === 'creation')
  for (const event of creations) {
    const operation = operationByEvent(event.id)
    const triggerDamage = recording.events.find(candidate => candidate.sequence < event.sequence && candidate.kind === 'damage' && candidate.cells.includes(event.anchor) && candidate.removedIds.includes(event.occupantId))
    expect(triggerDamage, `${label} ${event.id} consuming damage`).toBeDefined()
    if (triggerDamage) {
      const triggerOp = operationByEvent(triggerDamage.id)
      const delay = triggerOp.kind === 'effect' && triggerOp.event.kind === 'damage' && triggerOp.cellDelays ? triggerOp.cellDelays[event.anchor] ?? 0 : 0
      expect(operation.start + EPSILON, `${label} ${event.id} waits for trigger damage`).toBeGreaterThanOrEqual(triggerOp.start + delay)
      const dependency = operation.dependencies.find(entry => entry.operationId === triggerOp.id)
      expect(dependency, `${label} ${event.id} trigger dependency`).toMatchObject({ milestone: 'start', offset: delay })
    }
    let falls = false
    let firstMoveEventId: string | undefined
    for (const next of recording.events) {
      if (next.sequence <= event.sequence) continue
      if ((next.kind === 'creation' || next.kind === 'remove') && next.occupantId === event.occupantId) break
      if (next.kind === 'move' && next.reason === 'transport' && next.occupantId === event.occupantId) {
        falls = true
        firstMoveEventId = next.id
        break
      }
    }
    const effectDuration = event.special === 'bomb' ? timing.bombCreationSeconds : timing.specialCreationSeconds
    const reveal = falls ? 0 : effectDuration
    expect(operation.milestones.reveal, `${label} ${event.id} reveal`).toBeCloseTo(reveal, 9)
    expect(operation.milestones.ready, `${label} ${event.id} ready`).toBeCloseTo(operation.duration, 9)
    expect(operation.duration, `${label} ${event.id} creation duration`).toBeCloseTo(Math.max(effectDuration, reveal + timing.popRiseSeconds + timing.popSettleSeconds), 9)
    if (falls && firstMoveEventId) {
      const move = operationByEvent(firstMoveEventId)
      const dependency = move.dependencies.find(entry => entry.operationId === operation.id)
      expect(dependency, `${label} ${move.id} depends on creation reveal`).toMatchObject({ milestone: 'reveal', offset: 0 })
    }
  }

  // Wrapped first/second blast durations, milestones and temporary settlement.
  const wrappedEvents = recording.events.filter((event): event is WrappedEvent => event.kind === 'special' && event.special === 'wrapped')
  for (const event of wrappedEvents) {
    const operation = operationByEvent(event.id)
    if (event.phase === 'first') {
      expect(operation.duration, `${label} ${event.id} first duration`).toBeCloseTo(Math.max(timing.wrappedFirstBlastSeconds, timing.wrappedInterBlastAnticipationSeconds), 9)
      expect(operation.milestones.impact, `${label} ${event.id} first impact`).toBeCloseTo(timing.wrappedFirstBlastImpactSeconds, 9)
    } else {
      expect(operation.duration, `${label} ${event.id} second duration`).toBeCloseTo(timing.wrappedSecondBlastSeconds, 9)
      expect(operation.milestones.impact, `${label} ${event.id} second impact`).toBeCloseTo(timing.wrappedSecondBlastImpactSeconds, 9)
      if (event.sourceOccupantId !== undefined) {
        const tempId = event.sourceOccupantId
        const tempMoveOps = pushes(plan).filter(move => move.occupantId === tempId && move.eventSequence < event.sequence)
        const tempSpawn = plan.operations.find(candidate => candidate.kind === 'spawn' && candidate.event.occupantId === tempId)
        for (const move of tempMoveOps) {
          expect(operation.start + EPSILON, `${label} ${event.id} waits for temp move ${move.id}`).toBeGreaterThanOrEqual(operationEnd(move))
        }
        if (tempSpawn?.kind === 'spawn' && tempSpawn.event.temporary === 'wrapped') {
          expect(tempSpawn.milestones.warning, `${label} ${tempSpawn.id} warning milestone`).toBeCloseTo(timing.wrappedInterBlastAnticipationSeconds, 9)
          expect(tempSpawn.duration, `${label} ${tempSpawn.id} covers warning`).toBeGreaterThanOrEqual(timing.wrappedInterBlastAnticipationSeconds - EPSILON)
          expect(operation.start + EPSILON, `${label} ${event.id} waits for warning`).toBeGreaterThanOrEqual(tempSpawn.start + tempSpawn.milestones.warning!)
          const firstMove = tempMoveOps[0]
          if (firstMove) {
            const dependency = firstMove.dependencies.find(entry => entry.operationId === tempSpawn.id)
            expect(dependency, `${label} ${firstMove.id} rides spawn warning`).toMatchObject({ milestone: 'start', offset: 0 })
          }
          const first = wrappedEvents.find(candidate => candidate.phase === 'first' && candidate.occupantId === event.occupantId && candidate.sequence < event.sequence)
          if (first) {
            const firstOp = operationByEvent(first.id)
            expect(operation.start + EPSILON, `${label} ${event.id} waits for first blast`).toBeGreaterThanOrEqual(firstOp.start + timing.wrappedInterBlastAnticipationSeconds)
          }
        }
      }
    }
  }

  // Cause-driven activation timing (stripes, wrapped, fish, bomb).
  const swapEvent = recording.events.find(event => event.kind === 'swap')
  const swapOp = swapEvent ? operationByEvent(swapEvent.id) : undefined
  const baseTime = swapEvent?.kind === 'swap' && swapEvent.accepted && swapOp ? operationEnd(swapOp) : 0
  const hold = timing.bombConversionHoldSeconds
  const anticipation = timing.bombAnticipationSeconds
  const beam = timing.bombBeamSeconds
  const feedbackDelay = timing.bombConversionFeedbackDelaySeconds
  const beamStart = hold + anticipation
  const feedbackStart = beamStart + feedbackDelay
  const activationBase = Math.max(timing.bombFirstActivationSeconds, beamStart + beam, feedbackStart + timing.bombConversionSeconds)
  for (const event of recording.events) {
    if (!('cause' in event) || !event.cause) continue
    const cause = event.cause
    const operation = operationByEvent(event.id)
    if (cause.special === 'horizontal' || cause.special === 'vertical') {
      const source = findLineSource(recording, plan, { special: cause.special, anchor: cause.anchor, ...(cause.occupantId !== undefined ? { occupantId: cause.occupantId } : {}) }, event.sequence, timing)
      if (!source) continue
      if (event.kind === 'damage') {
        expect(operation.start + EPSILON, `${label} ${event.id} waits for line source`).toBeGreaterThanOrEqual(source.operation.start + source.offset)
        if (operation.kind === 'effect') {
          for (const cell of event.cells) {
            expect(operation.cellDelays?.[cell], `${label} ${event.id} cell delay ${cell}`).toBeCloseTo(stripeImpactSeconds(cause.anchor, cell, cause.special, size, timing), 9)
          }
        }
        for (const clear of clearsCausedBy(event.id)) {
          expect(clear.start + EPSILON, `${label} ${clear.id} stripe anticipation/propagation`).toBeGreaterThanOrEqual(source.operation.start + source.offset + stripeImpactSeconds(cause.anchor, clear.cell, cause.special, size, timing))
        }
      } else if (event.kind === 'remove') {
        expect(operation.start + EPSILON, `${label} ${event.id} stripe anticipation/propagation`).toBeGreaterThanOrEqual(source.operation.start + source.offset + stripeImpactSeconds(cause.anchor, event.cell, cause.special, size, timing))
      } else {
        expect(operation.start + EPSILON, `${label} ${event.id} stripe trigger`).toBeGreaterThanOrEqual(source.operation.start + source.offset + stripeImpactSeconds(cause.anchor, event.kind === 'special' ? event.anchor : 0, cause.special, size, timing))
      }
    } else if (cause.special === 'wrapped') {
      let sourceOp: PlanOperation | undefined
      let impact = 0
      for (const candidate of wrappedEvents) {
        if (candidate.sequence >= event.sequence || candidate.occupantId !== cause.occupantId) continue
        sourceOp = operationByEvent(candidate.id)
        impact = candidate.phase === 'first' ? timing.wrappedFirstBlastImpactSeconds : timing.wrappedSecondBlastImpactSeconds
      }
      if (!sourceOp) continue
      expect(operation.start + EPSILON, `${label} ${event.id} wrapped impact trigger`).toBeGreaterThanOrEqual(sourceOp.start + impact)
      if (event.kind === 'damage') {
        for (const clear of clearsCausedBy(event.id)) {
          expect(clear.start + EPSILON, `${label} ${clear.id} wrapped trigger`).toBeGreaterThanOrEqual(sourceOp.start + impact)
        }
      }
    } else if (cause.special === 'fish') {
      let fishEvent: FishEvent | undefined
      for (const candidate of recording.events) {
        if (candidate.sequence >= event.sequence) break
        if (candidate.kind === 'special' && candidate.special === 'fish' && candidate.occupantId === cause.occupantId && (candidate.target ?? candidate.anchor) === cause.anchor) {
          fishEvent = candidate
        }
      }
      if (!fishEvent) continue
      const fishOp = operationByEvent(fishEvent.id)
      const impact = fishEvent.impact
      const target = fishEvent.target ?? fishEvent.anchor
      const delay = (cell: number): number => impact === 'horizontal' || impact === 'vertical' ? stripePropagationSeconds(target, cell, impact, size, timing) : 0
      if (event.kind === 'remove') {
        expect(operation.start + EPSILON, `${label} ${event.id} fish travel/impact`).toBeGreaterThanOrEqual(fishOp.start + timing.fishTravelSeconds + delay(event.cell))
      } else {
        expect(operation.start + EPSILON, `${label} ${event.id} fish trigger`).toBeGreaterThanOrEqual(fishOp.start + timing.fishTravelSeconds + delay(cause.anchor))
        if (event.kind === 'damage') {
          for (const clear of clearsCausedBy(event.id)) {
            expect(clear.start + EPSILON, `${label} ${clear.id} fish travel/impact`).toBeGreaterThanOrEqual(fishOp.start + timing.fishTravelSeconds + delay(clear.cell))
          }
        }
      }
    } else {
      const schedule = bombSchedule(recording, { special: 'bomb', anchor: cause.anchor, ...(cause.occupantId !== undefined ? { occupantId: cause.occupantId } : {}) })
      const bombSpecial = recording.events.find(candidate => candidate.kind === 'special' && candidate.special === 'bomb' && candidate.occupantId === cause.occupantId && candidate.anchor === cause.anchor)
      const bombOp = bombSpecial ? operationByEvent(bombSpecial.id) : undefined
      const hasSchedule = schedule.order.size > 0
      if (bombOp) {
        if (hasSchedule) expect(bombOp.start + EPSILON, `${label} ${bombOp.id} hold`).toBeGreaterThanOrEqual(baseTime + hold)
        expect(bombOp.milestones.impact, `${label} ${bombOp.id} impact`).toBeCloseTo(anticipation + beam, 9)
        expect(bombOp.duration, `${label} ${bombOp.id} duration`).toBeCloseTo(anticipation + beam + timing.bombTailSeconds, 9)
      }
      if (event.kind === 'conversion') {
        expect(operation.start, `${label} ${event.id} conversion start`).toBeCloseTo(baseTime, 6)
        expect(operation.milestones.appearance, `${label} ${event.id} conversion appearance`).toBe(0)
        expect(operation.milestones.feedback, `${label} ${event.id} conversion feedback`).toBeCloseTo(feedbackStart, 6)
        expect(operation.duration, `${label} ${event.id} conversion duration`).toBeCloseTo(feedbackStart + timing.bombConversionSeconds, 6)
      } else if (!hasSchedule) {
        const expected = bombOp ? bombOp.start + (bombOp.milestones.impact ?? 0) : baseTime + beamStart + beam
        expect(operation.start + EPSILON, `${label} ${event.id} unscheduled bomb chain`).toBeGreaterThanOrEqual(expected)
      } else if (event.kind === 'damage' || event.kind === 'remove') {
        const cells = event.kind === 'damage' ? event.cells : [event.cell]
        let order: number | undefined
        for (const cell of cells) {
          const slot = schedule.order.get(cell)
          if (slot !== undefined && (order === undefined || slot < order)) order = slot
        }
        const absolute = baseTime + (order === undefined ? beamStart + beam : activationBase + order * timing.convertedActivationStaggerSeconds)
        expect(operation.start + EPSILON, `${label} ${event.id} bomb activation`).toBeGreaterThanOrEqual(absolute)
        if (bombOp) expect(operation.start + EPSILON, `${label} ${event.id} bomb beam`).toBeGreaterThanOrEqual(bombOp.start + anticipation + beam)
      } else {
        const order = schedule.order.get(event.anchor)
        const offset = order === undefined ? beamStart + beam : activationBase + order * timing.convertedActivationStaggerSeconds
        expect(operation.start + EPSILON, `${label} ${event.id} bomb chain`).toBeGreaterThanOrEqual(baseTime + offset)
        if (bombOp) expect(operation.start + EPSILON, `${label} ${event.id} bomb beam`).toBeGreaterThanOrEqual(bombOp.start + anticipation + beam)
      }
    }
  }
}

function triggerDamageFor(recording: TurnRecording, creation: Extract<PresentationEvent, { kind: 'creation' }>): Extract<PresentationEvent, { kind: 'damage' }> | undefined {
  return recording.events.find((candidate): candidate is Extract<PresentationEvent, { kind: 'damage' }> => candidate.sequence < creation.sequence && candidate.kind === 'damage' && candidate.cells.includes(creation.anchor) && candidate.removedIds.includes(creation.occupantId))
}

function deterministicFixtureTurn(fixture: ReturnType<typeof createFixture>, firstIndex: number, secondIndex: number): Turn {
  const command = swapCommand(fixture.game, firstIndex, secondIndex)
  expect(validateCommand(fixture.game, new Set(), command, size)).toBe(true)
  const resolved = resolveSwapTurn(fixture.game, command)
  return { recording: resolved.recording, game: resolved.game }
}

describe('presentation reconstruction verifier', () => {
  it('reconstructs final visible state across fixtures and timing profiles', () => {
    const fixtures: readonly (readonly [string, () => Turn])[] = [
      ['horizontal', () => {
        const fixture = createFixture({ layout: boardLayout({ '3,1': 'P', '3,2': 'P:h', '3,3': 'G', '2,3': 'P' }), seed: 11 })
        return deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(2, 3))
      }],
      ['vertical', () => {
        const fixture = createFixture({ layout: boardLayout({ '1,3': 'P', '2,3': 'P:v', '3,3': 'G', '3,2': 'P' }), seed: 13 })
        return deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(3, 2))
      }],
      ['bombStripe', () => {
        const fixture = createFixture({ layout: boardLayout({ '0,0': 'P:b', '0,1': 'P:h', '3,3': 'P' }), seed: 17 })
        return deterministicFixtureTurn(fixture, fixture.index(0, 0), fixture.index(0, 1))
      }],
      ['wrappedStripe', () => {
        const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:w', '3,4': 'B:h' }), seed: 5 })
        return deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(3, 4))
      }],
      ['wrappedWrapped', () => {
        const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:w', '3,4': 'B:w' }), seed: 7 })
        return deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(3, 4))
      }],
      ['fish', () => {
        const fixture = createFixture({ layout: boardLayout({ '2,3': 'B', '3,3': 'P:f', '4,3': 'B' }), seed: 19 })
        return deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(4, 3))
      }],
      ['hammer', () => {
        const fixture = createFixture({ layout: boardLayout(), seed: 23 })
        const result = resolveBoosterTurn(fixture.game, { booster: 'hammer', target: { index: fixture.index(0, 0), id: fixture.idAt(0, 0) } }, { hammer: 1, shuffle: 1, extraMoves: 1 })
        if (!result.accepted) throw new Error('hammer rejected')
        return { recording: result.recording, game: result.game }
      }],
      ['shuffle', () => {
        const fixture = createFixture({ layout: boardLayout(), seed: 29 })
        const result = resolveBoosterTurn(fixture.game, { booster: 'shuffle' }, { hammer: 1, shuffle: 1, extraMoves: 1 })
        if (!result.accepted) throw new Error('shuffle rejected')
        return { recording: result.recording, game: result.game }
      }],
      ['invalid swap', () => {
        const fixture = createFixture({ layout: boardLayout(), seed: 43 })
        const command = swapCommand(fixture.game, fixture.index(0, 0), fixture.index(0, 1))
        expect(validateCommand(fixture.game, new Set(), command, size)).toBe(false)
        const resolved = resolveSwapTurn(fixture.game, command)
        return { recording: resolved.recording, game: resolved.game }
      }],
    ]
    for (const [name, makeTurn] of fixtures) {
      const turn = makeTurn()
      for (const timing of [PRESENTATION_TIMING, scaledTiming(0.5), scaledTiming(2), scaledTiming(0)]) {
        const plan = buildPresentationPlan(turn.recording, timing)
        verifyTurn(turn.recording, plan, timing, `${name}`)
      }
      const firstPlan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
      const secondPlan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
      expect(secondPlan, `${name} deterministic plan`).toEqual(firstPlan)
    }
  })

  it('reconstructs all special combination pairs in both swap directions', () => {
    const specials = ['horizontal', 'vertical', 'wrapped', 'bomb', 'fish'] as const
    const token: Record<(typeof specials)[number], string> = { horizontal: 'h', vertical: 'v', wrapped: 'w', bomb: 'b', fish: 'f' }
    let verified = 0
    for (let leftIndex = 0; leftIndex < specials.length; leftIndex++) {
      for (let rightIndex = leftIndex; rightIndex < specials.length; rightIndex++) {
        for (const direction of ['forward', 'reverse'] as const) {
          const left = specials[leftIndex]!
          const right = specials[rightIndex]!
          const fixture = createFixture({
            layout: boardLayout({ '3,3': `P:${token[left]}`, '3,4': `B:${token[right]}` }),
            seed: 17 + leftIndex * 7 + rightIndex * 3 + (direction === 'reverse' ? 1 : 0),
          })
          const first = direction === 'forward' ? fixture.index(3, 3) : fixture.index(3, 4)
          const second = direction === 'forward' ? fixture.index(3, 4) : fixture.index(3, 3)
          const turn = deterministicFixtureTurn(fixture, first, second)
          const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
          verifyTurn(turn.recording, plan, PRESENTATION_TIMING, `${left}+${right} ${direction}`)
          verified++
        }
      }
    }
    expect(verified).toBe(30)
  })

  it('reconstructs seeded campaign turns including boosters and repeated cascades', () => {
    let turns = 0
    for (const level of levels.slice(0, 24)) {
      for (const seedOffset of [0, 3]) {
        let game = createGame(level.seed + seedOffset, level)
        let boosterIndex = 0
        for (let move = 0; move < 5 && game.status === 'playing'; move++) {
          let turn: Turn | null
          if (move === 2) {
            const booster = (['extraMoves', 'shuffle', 'hammer'] as const)[boosterIndex++ % 3]!
            turn = resolveBooster(game, booster)
            if (!turn) continue
          } else {
            const command = chooseMove(game)
            if (!command) break
            turn = resolveSwap(game, command.first.index, command.second.index)
          }
          const label = `${level.id} seed+${seedOffset} move ${move}`
          const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
          verifyTurn(turn.recording, plan, PRESENTATION_TIMING, label)
          game = turn.game
          turns++
        }
      }
    }
    expect(turns).toBeGreaterThan(100)
  }, 30000)
})

describe('deterministic Level 1 seed 1 presentation recordings', () => {
  it('reveals a falling striped creation immediately and a stationary wrapped creation after its delay (3 -> 11)', () => {
    const game = createGame(1, levels[0])
    const turn = resolveSwap(game, 3, 11)
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    verifyTurn(turn.recording, plan, PRESENTATION_TIMING, 'level1 3->11')
    expect(turn.recording.initial.hud.moves).toBe(levels[0]!.moves)
    expect(turn.recording.final.hud.moves).toBe(turn.recording.initial.hud.moves - 1)
    const creationEvents = turn.recording.events.filter(event => event.kind === 'creation')
    const falling = creationEvents.find(event => event.special === 'vertical' && event.anchor === 3)
    expect(falling, 'falling vertical striped creation at anchor 3').toBeDefined()
    if (!falling) return
    const fallingOp = plan.operations.find(operation => operation.eventId === falling.id)!
    expect(fallingOp.milestones.reveal).toBe(0)
    const fallingTrigger = triggerDamageFor(turn.recording, falling)
    expect(fallingTrigger, 'falling creation trigger damage').toBeDefined()
    if (fallingTrigger) expect(fallingOp.start + EPSILON).toBeGreaterThanOrEqual(plan.operations.find(operation => operation.eventId === fallingTrigger.id)!.start)
    expect(fallingOp.duration).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds, 9)
    const laterMove = turn.recording.events.find(event => event.sequence > falling.sequence && event.kind === 'move' && event.reason === 'transport' && event.occupantId === falling.occupantId)
    expect(laterMove, 'falling creation is followed by transport').toBeDefined()
    const moveOp = plan.operations.find(operation => laterMove && operation.eventId === laterMove.id)!
    expect(moveOp.start).toBeGreaterThanOrEqual(fallingOp.start)
    expect(moveOp.dependencies.some(dependency => dependency.operationId === fallingOp.id && dependency.milestone === 'reveal')).toBe(true)
    const stationary = creationEvents.find(event => event.special === 'wrapped')
    expect(stationary, 'stationary wrapped creation').toBeDefined()
    if (!stationary) return
    const stationaryOp = plan.operations.find(operation => operation.eventId === stationary.id)!
    expect(stationaryOp.milestones.reveal).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds, 9)
    const stationaryTrigger = triggerDamageFor(turn.recording, stationary)
    expect(stationaryTrigger, 'stationary creation trigger damage').toBeDefined()
    if (stationaryTrigger) expect(stationaryOp.start + EPSILON).toBeGreaterThanOrEqual(plan.operations.find(operation => operation.eventId === stationaryTrigger.id)!.start)
    expect(stationaryOp.duration).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds + PRESENTATION_TIMING.popRiseSeconds + PRESENTATION_TIMING.popSettleSeconds, 9)
    expect(turn.recording.events.some(event => event.sequence > stationary.sequence && event.kind === 'move' && event.reason === 'transport' && event.occupantId === stationary.occupantId)).toBe(false)
  })

  it('does not treat prior movement history as falling for a wrapped creation (4 -> 12)', () => {
    const game = createGame(1, levels[0])
    const turn = resolveSwap(game, 4, 12)
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    verifyTurn(turn.recording, plan, PRESENTATION_TIMING, 'level1 4->12')
    const creation = turn.recording.events.find(event => event.kind === 'creation')
    expect(creation, 'wrapped creation').toBeDefined()
    if (!creation) return
    expect(creation).toMatchObject({ anchor: 12, special: 'wrapped' })
    const creationOp = plan.operations.find(operation => operation.eventId === creation.id)!
    const trigger = triggerDamageFor(turn.recording, creation)
    expect(trigger, 'wrapped creation trigger damage').toBeDefined()
    if (trigger) {
      const triggerOp = plan.operations.find(operation => operation.eventId === trigger.id)!
      expect(creationOp.start + EPSILON, 'creation waits for trigger damage').toBeGreaterThanOrEqual(triggerOp.start)
      expect(creationOp.milestones.reveal).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds, 9)
    }
    const movedBefore = turn.recording.events.some(event => {
      if (event.sequence >= creation.sequence) return false
      if (event.kind === 'swap' && event.accepted) return event.command.first.id === creation.occupantId || event.command.second.id === creation.occupantId
      return event.kind === 'move' && event.occupantId === creation.occupantId
    })
    expect(movedBefore, 'occupant moved before creation').toBe(true)
    const movedAfter = turn.recording.events.some(event => event.sequence > creation.sequence && event.kind === 'move' && event.reason === 'transport' && event.occupantId === creation.occupantId)
    expect(movedAfter).toBe(false)
    const op = plan.operations.find(operation => operation.eventId === creation.id)!
    expect(op.milestones.reveal).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds, 9)
    expect(op.duration).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds + PRESENTATION_TIMING.popRiseSeconds + PRESENTATION_TIMING.popSettleSeconds, 9)
  })

  it('keeps later greedy turns verifiable under the current move budget', () => {
    let game = createGame(1, levels[0])
    let turns = 0
    let stationaryWrapped = 0
    let fallingStriped = 0
    while (game.status === 'playing' && turns < 12) {
      const command = chooseMove(game)
      expect(command, `Level 1 greedy move ${turns}`).toBeDefined()
      if (!command) break
      const turn = resolveSwap(game, command.first.index, command.second.index)
      const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
      verifyTurn(turn.recording, plan, PRESENTATION_TIMING, `level1 greedy turn ${turns}`)
      for (const event of turn.recording.events) {
        if (event.kind !== 'creation') continue
        const op = plan.operations.find(operation => operation.eventId === event.id)!
        if (op.milestones.reveal === 0) fallingStriped++
        else if (event.special === 'wrapped') stationaryWrapped++
      }
      game = turn.game
      turns++
    }
    expect(turns).toBeGreaterThanOrEqual(5)
    expect(stationaryWrapped + fallingStriped).toBeGreaterThan(0)
  })
})

describe('reconstruction verifier negative controls', () => {
  it('rejects a stationary wrapped creation revealed immediately', () => {
    const game = createGame(1, levels[0])
    const turn = resolveSwap(game, 4, 12)
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    const creation = plan.operations.find(operation => operation.kind === 'creation')!
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.id === creation.id
        ? { ...operation, duration: PRESENTATION_TIMING.specialCreationSeconds, milestones: { ...operation.milestones, reveal: 0, ready: PRESENTATION_TIMING.specialCreationSeconds } }
        : operation),
    }
    expect(() => verifyTurn(turn.recording, mutated, PRESENTATION_TIMING, 'negative reveal')).toThrow(/reveal/)
  })

  it('rejects creation starting before its triggering damage', () => {
    const game = createGame(1, levels[0])
    const turn = resolveSwap(game, 4, 12)
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    const creation = turn.recording.events.find(event => event.kind === 'creation')!
    const trigger = triggerDamageFor(turn.recording, creation)!
    const creationOp = plan.operations.find(operation => operation.eventId === creation.id)!
    const triggerOp = plan.operations.find(operation => operation.eventId === trigger.id)!
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.id === creationOp.id
        ? { ...operation, start: Math.max(0, triggerOp.start - 0.24), dependencies: operation.dependencies.filter(dependency => dependency.operationId !== triggerOp.id) }
        : operation),
    }
    expect(() => verifyTurn(turn.recording, mutated, PRESENTATION_TIMING, 'negative trigger')).toThrow(/trigger damage/)
  })

  it('rejects movement into a destination before its clear releases', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,1': 'P', '3,2': 'P:h', '3,3': 'G', '2,3': 'P' }), seed: 11 })
    const turn = deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(2, 3))
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    const clearCells = new Set(plan.operations.flatMap(operation => operation.kind === 'clear' ? [operation.cell] : []))
    const initialIds = new Set(turn.recording.initial.occupants.map(occupant => occupant.id))
    const move = plan.operations.find((operation): operation is MapOperation => operation.kind === 'move' && operation.reason === 'transport' && clearCells.has(operation.to) && initialIds.has(operation.occupantId))!
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.id === move.id ? { ...operation, start: 0, dependencies: [] } : operation),
    }
    expect(() => verifyTurn(turn.recording, mutated, PRESENTATION_TIMING, 'negative release')).toThrow(/destination|waits for/)
  })

  it('rejects overlapping position tracks for one sprite', () => {
    const fixture = createFixture({ layout: boardLayout({ '3,3': 'P:w', '3,4': 'B:h' }), seed: 5 })
    const turn = deterministicFixtureTurn(fixture, fixture.index(3, 3), fixture.index(3, 4))
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    const byOccupant = new Map<number, MapOperation[]>()
    for (const move of pushes(plan)) {
      const list = byOccupant.get(move.occupantId) ?? []
      list.push(move)
      byOccupant.set(move.occupantId, list)
    }
    const pair = [...byOccupant.values()].find(list => list.length >= 2)!
    const [first, second] = pair
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(operation => operation.id === second!.id ? { ...operation, start: first!.start, dependencies: [] } : operation),
    }
    expect(() => verifyTurn(turn.recording, mutated, PRESENTATION_TIMING, 'negative tracks')).toThrow(/overlapping tracks/)
  })

  it('rejects a wrapped second blast before the temporary wrapped settles', () => {
    const rows = [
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
    const layout = rows.slice(0, 8).map((row, rowIndex) =>
      [...row.slice(0, 8)].map((char, columnIndex) => `${char}${columnIndex === 3 && rowIndex === 4 ? ':w' : ''}`).join(' '),
    )
    const fixture = createFixture({ layout, seed: 12345 })
    const turn = deterministicFixtureTurn(fixture, fixture.index(3, 2), fixture.index(4, 2))
    const plan = buildPresentationPlan(turn.recording, PRESENTATION_TIMING)
    const second = turn.recording.events.find(event => event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second')
    expect(second).toBeDefined()
    if (!second) return
    const operation = plan.operations.find(candidate => candidate.eventId === second.id)!
    const mutated: PresentationPlan = {
      ...plan,
      operations: plan.operations.map(candidate => candidate.id === operation.id ? { ...candidate, start: 0, dependencies: [] } : candidate),
    }
    expect(() => verifyTurn(turn.recording, mutated, PRESENTATION_TIMING, 'negative wrapped')).toThrow(/waits for/)
  })
})

describe('synthetic creation lifecycle boundaries', () => {
  function creationRecording(events: TurnRecording['events']): TurnRecording {
    return {
      initial: {
        occupants: [{ id: 1, cell: 0, appearance: { color: 'red' } }, { id: 2, cell: 16, appearance: { color: 'blue' } }],
        layers: { jelly: Array<number>(64).fill(0), frosting: Array<number>(64).fill(0), chocolate: Array<boolean>(64).fill(false), overlay: Array<number>(64).fill(0) },
        hud: { score: 0, moves: 5, remaining: 1, status: 'playing' },
      },
      events,
      final: {
        occupants: [{ id: 1, cell: 8, appearance: { color: 'red', special: 'wrapped' } }],
        layers: { jelly: Array<number>(64).fill(0), frosting: Array<number>(64).fill(0), chocolate: Array<boolean>(64).fill(false), overlay: Array<number>(64).fill(0) },
        hud: { score: 0, moves: 5, remaining: 1, status: 'playing' },
      },
    }
  }

  it('uses the normal reveal delay for a stationary creation after earlier movement history', () => {
    const recording = creationRecording([
      { kind: 'move', occupantId: 1, from: 0, to: 8, reason: 'transport', id: 'e0', sequence: 0, tick: 0, causes: [] },
      { kind: 'creation', anchor: 8, occupantId: 1, color: 'red', special: 'wrapped', id: 'e1', sequence: 1, tick: 0, causes: [] },
      { kind: 'remove', occupantId: 2, cell: 16, id: 'e2', sequence: 2, tick: 0, causes: [] },
    ])
    const plan = buildPresentationPlan(recording, PRESENTATION_TIMING)
    const creation = plan.operations.find(operation => operation.kind === 'creation')!
    expect(creation.milestones.reveal).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds, 9)
    expect(creation.start).toBeGreaterThanOrEqual(operationEnd(plan.operations.find(operation => operation.eventId === 'e0')!))
  })

  it('reveals immediately only when transport follows the creation in the same occupant lifecycle', () => {
    const recording = creationRecording([
      { kind: 'move', occupantId: 1, from: 0, to: 8, reason: 'transport', id: 'e0', sequence: 0, tick: 0, causes: [] },
      { kind: 'creation', anchor: 8, occupantId: 1, color: 'red', special: 'wrapped', id: 'e1', sequence: 1, tick: 0, causes: [] },
      { kind: 'remove', occupantId: 2, cell: 16, id: 'e2', sequence: 2, tick: 0, causes: [] },
      { kind: 'move', occupantId: 1, from: 8, to: 16, reason: 'transport', id: 'e3', sequence: 3, tick: 0, causes: [] },
    ])
    const plan = buildPresentationPlan(recording, PRESENTATION_TIMING)
    const creation = plan.operations.find(operation => operation.kind === 'creation')!
    const move = plan.operations.find(operation => operation.eventId === 'e3')!
    expect(creation.milestones.reveal).toBe(0)
    expect(creation.duration).toBeCloseTo(PRESENTATION_TIMING.specialCreationSeconds, 9)
    expect(move.dependencies.some(dependency => dependency.operationId === creation.id && dependency.milestone === 'reveal')).toBe(true)
    expect(move.start).toBeGreaterThanOrEqual(operationEnd(plan.operations.find(operation => operation.eventId === 'e2')!))
  })
})
