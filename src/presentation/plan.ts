import type { EffectId } from '../assets/manifest'
import { effectSound, SWAP_SOUND, swapFailureSound } from '../audio/sound-events'
import type { PresentationCause } from '../domain/execute-effects'
import type { PresentationEvent } from '../domain/presentation'
import type { RecordingState, TurnRecording } from '../domain/recording'
import { PRESENTATION_TIMING, type PresentationTiming, stripeImpactSeconds, stripePropagationSeconds } from './timing'

type EventOf<Kind extends PresentationEvent['kind']> = Extract<PresentationEvent, { kind: Kind }>
type SwapEvent = EventOf<'swap'>
type MoveEvent = EventOf<'move'>
type SpawnEvent = EventOf<'spawn'>
type CreationEvent = EventOf<'creation'>
type ConversionEvent = EventOf<'conversion'>
type RemoveEvent = EventOf<'remove'>
type LayerEvent = EventOf<'layer'>
type HudEvent = EventOf<'hud'>
type DamageEvent = EventOf<'damage'>
type ComboEvent = EventOf<'combo'>
type SpecialEvent = EventOf<'special'>
type SugarCrushEvent = EventOf<'sugarCrush'>
type BoosterEvent = EventOf<'booster'>
type VisualEffectEvent = DamageEvent | ComboEvent | SpecialEvent | BoosterEvent

export type PlanDependency = Readonly<{ operationId: string; milestone: string; offset: number }>

export type PlanOperationBase = Readonly<{
  id: string
  eventId: string
  eventSequence: number
  start: number
  duration: number
  milestones: Readonly<Record<string, number>>
  dependencies: readonly PlanDependency[]
}>

export type PlanOperation = PlanOperationBase & (
  | Readonly<{ kind: 'swap'; event: SwapEvent }>
  | Readonly<{ kind: 'move'; event: MoveEvent; occupantId: number; from: number; to: number; reason: MoveEvent['reason'] }>
  | Readonly<{ kind: 'spawn'; event: SpawnEvent; occupantId: number; cell: number }>
  | Readonly<{ kind: 'creation'; event: CreationEvent; occupantId: number; cell: number }>
  | Readonly<{ kind: 'conversion'; event: ConversionEvent; occupantId: number; cell: number }>
  | Readonly<{ kind: 'clear'; event: RemoveEvent; occupantId: number; cell: number; impactScale: number }>
  | Readonly<{ kind: 'layer'; event: LayerEvent; cell: number }>
  | Readonly<{ kind: 'hud'; event: HudEvent }>
  | Readonly<{ kind: 'sugarCrush'; event: SugarCrushEvent }>
  | Readonly<{ kind: 'effect'; event: VisualEffectEvent; cellDelays?: Readonly<Record<number, number>> }>
)

export type PlanCue = Readonly<{ time: number; sound: EffectId; eventId: string }>

export type PresentationPlan = Readonly<{
  initial: RecordingState
  final: RecordingState
  operations: readonly PlanOperation[]
  cues: readonly PlanCue[]
  duration: number
}>

type DepCandidate = Readonly<{ op: PlanOperation; milestone: string; offset: number }>
type OperationSpec = PlanOperation extends infer Operation
  ? Operation extends PlanOperation
    ? Omit<Operation, keyof PlanOperationBase>
    : never
  : never

type BombSchedule = Readonly<{
  order: ReadonlyMap<number, number>
  bombStartOffset: number
  beamStartOffset: number
  feedbackOffset: number
  activationBaseOffset: number
}>

type LineSource = Readonly<{ op: PlanOperation; offset: number }>

const specialKey = (special: string, occupantId: number | undefined, anchor: number): string => `${special}:${occupantId ?? anchor}`
const causeKey = (cause: PresentationCause): string => specialKey(cause.special, cause.occupantId, cause.anchor)
const comboLineKey = (orientation: 'horizontal' | 'vertical', ownerId: number | undefined, anchor: number): string => `${orientation}:${ownerId ?? 0}:${anchor}`

function milestoneValue(op: PlanOperation, milestone: string): number {
  if (milestone === 'start') return 0
  if (milestone === 'end') return op.duration
  const value = op.milestones[milestone]
  if (value === undefined) throw new Error(`Missing milestone ${milestone} on ${op.id}`)
  return value
}

function dependencyStart(dep: DepCandidate): number {
  return dep.op.start + milestoneValue(dep.op, dep.milestone) + dep.offset
}

function dedupeDependencies(deps: readonly DepCandidate[]): readonly DepCandidate[] {
  const seen = new Set<string>()
  const result: DepCandidate[] = []
  for (const dep of deps) {
    const key = `${dep.op.id}:${dep.milestone}:${dep.offset}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(dep)
  }
  return result.sort((first, second) => first.op.eventSequence - second.op.eventSequence || first.milestone.localeCompare(second.milestone) || first.offset - second.offset)
}

function comboMaxTravel(timing: PresentationTiming, columns: number, rows: number): number {
  // Keep the legacy target-index convention so 8x8 plans stay timing-identical.
  return Math.max(
    stripePropagationSeconds(0, columns - 1, 'horizontal', columns, timing, rows),
    stripePropagationSeconds(0, rows - 1, 'vertical', columns, timing, rows),
  )
}

type WrappedSpecialEvent = SpecialEvent & { special: 'wrapped' }
type StripeSpecialEvent = SpecialEvent & { special: 'horizontal' | 'vertical' }

function wrappedDuration(event: WrappedSpecialEvent, timing: PresentationTiming): number {
  return event.phase === 'first'
    ? Math.max(timing.wrappedFirstBlastSeconds, timing.wrappedInterBlastAnticipationSeconds)
    : timing.wrappedSecondBlastSeconds
}

function stripeDuration(event: StripeSpecialEvent, timing: PresentationTiming, columns: number, rows: number): number {
  const cells = event.targetCells?.length
    ? event.targetCells
    : event.special === 'horizontal'
      ? Array.from({ length: columns }, (_, offset) => Math.floor(event.anchor / columns) * columns + offset)
      : Array.from({ length: rows }, (_, offset) => offset * columns + event.anchor % columns)
  let maxDistance = 0
  for (const cell of cells) maxDistance = Math.max(maxDistance, stripeImpactSeconds(event.anchor, cell, event.special, columns, timing, rows))
  return maxDistance + timing.stripeTailSeconds
}

function visualDuration(event: VisualEffectEvent, timing: PresentationTiming, columns: number, rows: number, cellDelays?: Readonly<Record<number, number>>): number {
  switch (event.kind) {
    case 'damage': {
      let maxDelay = 0
      for (const value of Object.values(cellDelays ?? {})) maxDelay = Math.max(maxDelay, value)
      return maxDelay + timing.damageSeconds
    }
    case 'combo':
      return timing.wrappedStripeMergeSeconds + timing.wrappedStripePhaseStaggerSeconds + comboMaxTravel(timing, columns, rows)
    case 'booster':
      switch (event.booster) {
        case 'hammer': return timing.hammerRecoverySeconds
        case 'shuffle':
          if (event.phase === 'activate') return timing.shuffleActivateSeconds
          if (event.phase === 'move') return timing.reshuffleSeconds
          return timing.shuffleCompleteSeconds
        case 'extraMoves':
          return Math.max(timing.extraMovesBaseSeconds, timing.extraMovesBaseSeconds + (event.amount - 1) * timing.extraMovesPerMoveSeconds)
      }
      break
    case 'special':
      switch (event.special) {
        case 'wrapped': return wrappedDuration(event, timing)
        case 'horizontal':
        case 'vertical': return stripeDuration(event as StripeSpecialEvent, timing, columns, rows)
        case 'bomb': return timing.bombAnticipationSeconds + timing.bombBeamSeconds + timing.bombTailSeconds
        case 'fish': return timing.fishTravelSeconds + (event.target === undefined ? timing.fishMissSeconds : timing.fishHitSeconds)
      }
  }
  return 0
}

class PlanBuilder {
  readonly operations: PlanOperation[] = []
  readonly cues: PlanCue[] = []
  readonly opsById = new Map<string, PlanOperation>()
  readonly prebuilt = new Map<string, PlanOperation>()
  readonly baseDeps: readonly DepCandidate[]
  readonly baseTime: number
  readonly swapOp: PlanOperation | null
  readonly occupantCell = new Map<number, number>()
  readonly cellOccupant = new Map<number, number>()
  readonly occupantLastOp = new Map<number, PlanOperation>()
  readonly cellEmptyOp = new Map<number, PlanOperation>()
  readonly creationReady = new Map<number, PlanOperation>()
  readonly specialOps = new Map<string, PlanOperation>()
  readonly wrappedOps = new Map<string, Readonly<{ op: PlanOperation; impact: number }>>()
  readonly pendingWrapped = new Map<number, PlanOperation>()
  readonly wrappedFirstBySource = new Map<number, PlanOperation>()
  readonly fishOps = new Map<string, { op: PlanOperation; delays: Record<number, number> }>()
  readonly bombOps = new Map<string, PlanOperation>()
  readonly bombSchedules = new Map<string, BombSchedule>()
  readonly comboLines = new Map<string, Readonly<{ opId: string; offset: number }>>()
  readonly lastDamageByCell = new Map<number, Readonly<{ op: PlanOperation; delay: number; tick: number }>>()
  readonly lastLayerByCell = new Map<number, PlanOperation>()
  readonly cueKeys = new Set<string>()
  readonly hammerDamageEvents = new Set<string>()
  activeHammer: Readonly<{ anchor: number; activateOp: PlanOperation; impactOp: PlanOperation | null }> | null = null
  shuffleActivate: PlanOperation | null = null
  shuffleDeps: DepCandidate[] | null = null
  latestOperation: PlanOperation | null = null
  sugarCrushGate: PlanOperation | null = null
  readonly columns: number
  readonly rows: number

  constructor(readonly recording: TurnRecording, readonly timing: PresentationTiming) {
    this.columns = recording.initial.columns ?? recording.final.columns ?? 8
    this.rows = recording.initial.rows ?? recording.final.rows ?? 8
    for (const occupant of recording.initial.occupants) {
      this.occupantCell.set(occupant.id, occupant.cell)
      this.cellOccupant.set(occupant.cell, occupant.id)
    }
    const swapEvent = recording.events.find(event => event.kind === 'swap')
    if (swapEvent?.kind === 'swap') {
      const duration = swapEvent.accepted ? timing.swapSeconds : timing.invalidSwapNudgeSeconds + timing.invalidSwapReturnSeconds
      const op = this.operation(swapEvent, { kind: 'swap', event: swapEvent }, [], 0, duration)
      this.prebuilt.set(swapEvent.id, op)
      this.swapOp = op
      this.baseTime = swapEvent.accepted ? duration : 0
      this.baseDeps = swapEvent.accepted ? [{ op, milestone: 'end', offset: 0 }] : []
    } else {
      this.swapOp = null
      this.baseTime = 0
      this.baseDeps = []
    }
    this.prepareBombSchedules()
    this.prepareComboOperations()
  }

  operation(
    event: PresentationEvent,
    spec: OperationSpec,
    deps: readonly DepCandidate[],
    minStart: number,
    duration: number,
    milestones: Readonly<Record<string, number>> = {},
  ): PlanOperation {
    const unique = dedupeDependencies(this.sugarCrushGate ? [...deps, { op: this.sugarCrushGate, milestone: 'end', offset: 0 }] : deps)
    const start = Math.max(0, minStart, ...unique.map(dependencyStart))
    const op = {
      ...spec,
      id: `op-${event.id}`,
      eventId: event.id,
      eventSequence: event.sequence,
      start,
      duration: Math.max(0, duration),
      milestones: { ...milestones },
      dependencies: unique.map((dep): PlanDependency => ({ operationId: dep.op.id, milestone: dep.milestone, offset: dep.offset })),
    } as PlanOperation
    if (this.opsById.has(op.id)) throw new Error(`Duplicate operation for ${event.id}`)
    this.opsById.set(op.id, op)
    return op
  }

  emit(op: PlanOperation): PlanOperation {
    this.operations.push(op)
    if (!this.latestOperation || op.start + op.duration >= this.latestOperation.start + this.latestOperation.duration) {
      this.latestOperation = op
    }
    return op
  }

  addCue(eventId: string, sound: EffectId | null, time: number): void {
    if (!sound) return
    const key = `${sound}@${time.toFixed(6)}`
    if (this.cueKeys.has(key)) return
    this.cueKeys.add(key)
    this.cues.push({ time, sound, eventId })
  }

  prepareBombSchedules(): void {
    let groups: Map<string, number[]> | undefined
    for (const event of this.recording.events) {
      if (event.kind !== 'conversion' || event.cause?.special !== 'bomb') continue
      const key = causeKey(event.cause)
      groups ??= new Map()
      const anchors = groups.get(key)
      if (anchors) anchors.push(event.anchor)
      else groups.set(key, [event.anchor])
    }
    if (!groups) return
    const bombStartOffset = this.timing.bombConversionHoldSeconds
    const beamStartOffset = bombStartOffset + this.timing.bombAnticipationSeconds
    const feedbackOffset = beamStartOffset + this.timing.bombConversionFeedbackDelaySeconds
    // Flash StripedColorBombSwap schedules the first converted target at 27 ticks
    // after swap completion and increments the slot by 8 ticks. Keep the visual
    // beam/conversion tail as a lower bound for scaled or shortened profiles.
    const activationBaseOffset = Math.max(
      this.timing.bombFirstActivationSeconds,
      beamStartOffset + this.timing.bombBeamSeconds,
      feedbackOffset + this.timing.bombConversionSeconds,
    )
    for (const [key, anchors] of groups) {
      const order = new Map<number, number>()
      for (const anchor of [...anchors].sort((first, second) => first - second)) {
        if (!order.has(anchor)) order.set(anchor, order.size)
      }
      this.bombSchedules.set(key, { order, bombStartOffset, beamStartOffset, feedbackOffset, activationBaseOffset })
    }
  }

  prepareComboOperations(): void {
    const timing = this.timing
    for (const event of this.recording.events) {
      if (event.kind !== 'combo') continue
      const duration = visualDuration(event, timing, this.columns, this.rows)
      const op = this.operation(event, { kind: 'effect', event }, this.baseDeps, this.baseTime, duration)
      this.prebuilt.set(event.id, op)
      const mergeEndOffset = timing.wrappedStripeMergeSeconds
      const rowOffset = mergeEndOffset + (event.stripe === 'horizontal' ? 0 : timing.wrappedStripePhaseStaggerSeconds)
      const columnOffset = mergeEndOffset + (event.stripe === 'vertical' ? 0 : timing.wrappedStripePhaseStaggerSeconds)
      const anchorRow = Math.floor(event.anchor / this.columns)
      const anchorColumn = event.anchor % this.columns
      for (const row of event.rows) this.comboLines.set(comboLineKey('horizontal', event.occupantId, row * this.columns + anchorColumn), { opId: op.id, offset: rowOffset })
      for (const column of event.columns) this.comboLines.set(comboLineKey('vertical', event.occupantId, anchorRow * this.columns + column), { opId: op.id, offset: columnOffset })
    }
  }

  lineSource(cause: PresentationCause): LineSource | null {
    if (cause.special !== 'horizontal' && cause.special !== 'vertical') return null
    const comboLine = this.comboLines.get(comboLineKey(cause.special, cause.occupantId, cause.anchor))
    if (comboLine) {
      const op = this.opsById.get(comboLine.opId)
      return op ? { op, offset: comboLine.offset } : null
    }
    const special = this.specialOps.get(specialKey(cause.special, cause.occupantId, cause.anchor))
    return special ? { op: special, offset: 0 } : null
  }

  triggerForCause(cause: PresentationCause | undefined, target: number): Readonly<{ deps: DepCandidate[]; minStart: number }> | null {
    if (!cause) return null
    if (cause.special === 'horizontal' || cause.special === 'vertical') {
      const line = this.lineSource(cause)
      if (!line) return null
      const offset = line.offset + stripeImpactSeconds(cause.anchor, target, cause.special, this.columns, this.timing, this.rows)
      return { deps: [{ op: line.op, milestone: 'start', offset }], minStart: line.op.start + offset }
    }
    if (cause.special === 'wrapped') {
      const source = this.wrappedOps.get(specialKey('wrapped', cause.occupantId, cause.anchor))
      if (!source) return null
      return { deps: [{ op: source.op, milestone: 'start', offset: source.impact }], minStart: source.op.start + source.impact }
    }
    if (cause.special === 'fish') {
      const source = this.fishOps.get(specialKey('fish', cause.occupantId, cause.anchor))
      if (!source) return null
      const offset = this.timing.fishTravelSeconds + (source.delays[target] ?? 0)
      return { deps: [{ op: source.op, milestone: 'start', offset }], minStart: source.op.start + offset }
    }
    const schedule = this.bombSchedules.get(causeKey(cause))
    if (!schedule) {
      // Simple and chained bombs have no conversion schedule. Their beams start
      // on activation and their target damage waits for the beam impact.
      const op = this.bombOps.get(causeKey(cause))
      if (op?.kind !== 'effect' || op.event.kind !== 'special') return null
      return { deps: [{ op, milestone: 'impact', offset: 0 }], minStart: op.start + milestoneValue(op, 'impact') }
    }
    const order = schedule.order.get(target)
    const offset = order === undefined
      ? schedule.beamStartOffset + this.timing.bombBeamSeconds
      : schedule.activationBaseOffset + order * this.timing.convertedActivationStaggerSeconds
    const absolute = this.baseTime + offset
    const deps: DepCandidate[] = [...this.baseDeps]
    const bombOp = this.bombOps.get(causeKey(cause))
    if (bombOp) deps.push({ op: bombOp, milestone: 'start', offset: absolute - bombOp.start })
    return { deps, minStart: absolute }
  }

  triggerDeps(cause: PresentationCause | undefined, target: number): Readonly<{ deps: DepCandidate[]; minStart: number }> {
    const trigger = this.triggerForCause(cause, target)
    return trigger ?? { deps: [...this.baseDeps], minStart: this.baseTime }
  }

  creationDeps(occupantId: number | undefined, deps: DepCandidate[]): void {
    if (occupantId === undefined) return
    const creation = this.creationReady.get(occupantId)
    if (creation) deps.push({ op: creation, milestone: 'end', offset: 0 })
  }

  involvedReadyDeps(ids: Iterable<number>, deps: DepCandidate[]): void {
    for (const id of ids) {
      const last = this.occupantLastOp.get(id)
      if (last) deps.push({ op: last, milestone: 'end', offset: 0 })
    }
  }

  cellAndOccupantReadyDeps(cells: Iterable<number>, occupantIds: Iterable<number>, deps: DepCandidate[]): void {
    const involved = new Set<number>(occupantIds)
    for (const cell of cells) {
      const occupant = this.cellOccupant.get(cell)
      if (occupant !== undefined) involved.add(occupant)
    }
    this.involvedReadyDeps(involved, deps)
    for (const id of involved) this.creationDeps(id, deps)
  }

  process(): PresentationPlan {
    for (const event of this.recording.events) {
      if (!(event.kind === 'move' && event.reason === 'shuffle')) this.shuffleDeps = null
      switch (event.kind) {
        case 'swap': this.swap(event); break
        case 'move': this.move(event); break
        case 'spawn': this.spawn(event); break
        case 'creation': this.creation(event); break
        case 'conversion': this.conversion(event); break
        case 'remove': this.remove(event); break
        case 'layer': this.layer(event); break
        case 'hud': this.hud(event); break
        case 'combo': this.combo(event); break
        case 'damage': this.damage(event); break
        case 'special': this.special(event); break
        case 'booster': this.booster(event); break
        case 'sugarCrush': this.sugarCrush(event); break
      }
    }
    let duration = 0
    for (const op of this.operations) duration = Math.max(duration, op.start + op.duration)
    for (const cue of this.cues) duration = Math.max(duration, cue.time)
    this.cues.sort((first, second) => first.time - second.time || first.sound.localeCompare(second.sound))
    return { initial: this.recording.initial, final: this.recording.final, operations: this.operations, cues: this.cues, duration }
  }

  swap(event: SwapEvent): void {
    const op = this.prebuilt.get(event.id) ?? this.opsById.get(`op-${event.id}`)
    if (!op) throw new Error(`Missing swap operation ${event.id}`)
    this.emit(op)
    this.addCue(event.id, SWAP_SOUND, 0)
    if (!event.accepted) this.addCue(event.id, swapFailureSound(), op.start + op.duration)
    if (!event.accepted) return
    const firstId = event.command.first.id
    const secondId = event.command.second.id
    const firstCell = event.command.first.index
    const secondCell = event.command.second.index
    this.occupantCell.set(firstId, secondCell)
    this.occupantCell.set(secondId, firstCell)
    this.cellOccupant.set(firstCell, secondId)
    this.cellOccupant.set(secondCell, firstId)
    this.occupantLastOp.set(firstId, op)
    this.occupantLastOp.set(secondId, op)
  }

  move(event: MoveEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    let duration = this.timing.moveSeconds
    if (event.reason === 'shuffle') {
      duration = this.timing.reshuffleSeconds
      if (!this.shuffleDeps) {
        const barrier = new Map<string, PlanOperation>()
        for (const op of this.operations) {
          if (op.id === this.shuffleActivate?.id) continue
          if (op.kind === 'effect' && op.event.kind === 'booster' && op.event.booster === 'shuffle') continue
          barrier.set(op.id, op)
        }
        this.shuffleDeps = [...barrier.values()].map(op => ({ op, milestone: 'end', offset: 0 }))
      }
      deps.push(...this.shuffleDeps)
      if (this.shuffleActivate) deps.push({ op: this.shuffleActivate, milestone: 'start', offset: 0 })
    } else {
      const empty = this.cellEmptyOp.get(event.to)
      if (empty) {
        // Equal-speed vertical neighbors keep their spacing when they leave together.
        const followsFall = empty.kind === 'move' && empty.reason === 'transport'
          && empty.to - empty.from === this.columns && event.to - event.from === this.columns
        deps.push({ op: empty, milestone: followsFall ? 'start' : 'end', offset: 0 })
      }
      const last = this.occupantLastOp.get(event.occupantId)
      if (last) {
        const fallsOnReveal = last.kind === 'creation' && last.milestones.reveal === 0
        const ridesWrappedWarning = last.kind === 'spawn' && last.event.temporary === 'wrapped'
        deps.push({ op: last, milestone: fallsOnReveal ? 'reveal' : ridesWrappedWarning ? 'start' : 'end', offset: 0 })
      }
    }
    const op = this.operation(event, { kind: 'move', event, occupantId: event.occupantId, from: event.from, to: event.to, reason: event.reason }, deps, this.baseTime, duration)
    this.emit(op)
    if (event.reason === 'transport') {
      if (this.cellOccupant.get(event.from) === event.occupantId) this.cellOccupant.delete(event.from)
      this.cellOccupant.set(event.to, event.occupantId)
      this.occupantCell.set(event.occupantId, event.to)
      this.cellEmptyOp.set(event.from, op)
      this.cellEmptyOp.delete(event.to)
    } else {
      this.occupantCell.set(event.occupantId, event.to)
      this.rebuildCellOccupancy()
    }
    this.occupantLastOp.set(event.occupantId, op)
  }

  rebuildCellOccupancy(): void {
    this.cellOccupant.clear()
    for (const [id, cell] of this.occupantCell) this.cellOccupant.set(cell, id)
  }

  spawn(event: SpawnEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    const empty = this.cellEmptyOp.get(event.cell)
    const entersFromTop = event.source === 'dispenser' && event.cell < this.columns
    const followsFall = entersFromTop && empty?.kind === 'move' && empty.reason === 'transport'
      && empty.to - empty.from === this.columns
    if (empty) deps.push({ op: empty, milestone: followsFall ? 'start' : 'end', offset: 0 })
    // Let gravity run during the warning. Only the second blast waits for it.
    const warning = event.temporary === 'wrapped' ? this.timing.wrappedInterBlastAnticipationSeconds : 0
    // The warning is part of the spawn effect's duration; transport moves for a
    // temporary wrapped occupant depend on the spawn's start, not its end.
    const duration = Math.max(entersFromTop ? this.timing.moveSeconds : 0, warning)
    const op = this.operation(event, { kind: 'spawn', event, occupantId: event.occupantId, cell: event.cell }, deps, this.baseTime, duration, { warning })
    if (warning > 0) this.pendingWrapped.set(event.occupantId, op)
    this.emit(op)
    this.occupantCell.set(event.occupantId, event.cell)
    this.cellOccupant.set(event.cell, event.occupantId)
    this.cellEmptyOp.delete(event.cell)
    this.occupantLastOp.set(event.occupantId, op)
  }

  private fallsAfterCreation(event: CreationEvent): boolean {
    for (const next of this.recording.events) {
      if (next.sequence <= event.sequence) continue
      if ((next.kind === 'creation' || next.kind === 'remove') && next.occupantId === event.occupantId) return false
      if (next.kind === 'move' && next.reason === 'transport' && next.occupantId === event.occupantId) return true
    }
    return false
  }

  private creationTrigger(event: CreationEvent): DepCandidate | null {
    for (let index = this.recording.events.length - 1; index >= 0; index--) {
      const candidate = this.recording.events[index]!
      if (candidate.sequence >= event.sequence) continue
      if (candidate.kind !== 'damage') continue
      if (!candidate.cells.includes(event.anchor) || !candidate.removedIds.includes(event.occupantId)) continue
      const op = this.opsById.get(`op-${candidate.id}`)
      if (!op) break
      const delay = op.kind === 'effect' && op.event.kind === 'damage' && op.cellDelays ? op.cellDelays[event.anchor] ?? 0 : 0
      return { op, milestone: 'start', offset: delay }
    }
    return null
  }

  creation(event: CreationEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    const empty = this.cellEmptyOp.get(event.anchor)
    if (empty) deps.push({ op: empty, milestone: 'end', offset: 0 })
    // Native ConfigureBoardItem reconfigures the anchor's existing occupant ID
    // in place, so the creation must follow that occupant's earlier ops.
    this.involvedReadyDeps([event.occupantId], deps)
    // The anchor remove event is suppressed for in-place creation, so depend on
    // the specific damage that consumed the anchor occupant instead.
    const trigger = this.creationTrigger(event)
    if (trigger) deps.push(trigger)
    // Gravity can start at reveal for any newly formed special. Activation
    // still waits for the full creation effect through creationDeps. Only
    // transport after this creation in the same occupant lifecycle counts;
    // earlier movement of the reused occupant ID is not future falling.
    const fallsOnReveal = this.fallsAfterCreation(event)
    const effectDuration = event.special === 'bomb' ? this.timing.bombCreationSeconds : this.timing.specialCreationSeconds
    const reveal = fallsOnReveal ? 0 : effectDuration
    const duration = Math.max(effectDuration, reveal + this.timing.popRiseSeconds + this.timing.popSettleSeconds)
    const op = this.operation(event, { kind: 'creation', event, occupantId: event.occupantId, cell: event.anchor }, deps, this.baseTime, duration, { reveal, ready: duration })
    this.emit(op)
    this.occupantCell.set(event.occupantId, event.anchor)
    this.cellOccupant.set(event.anchor, event.occupantId)
    this.cellEmptyOp.delete(event.anchor)
    this.occupantLastOp.set(event.occupantId, op)
    this.creationReady.set(event.occupantId, op)
    this.addCue(event.id, effectSound(event), op.start)
  }

  conversion(event: ConversionEvent): void {
    const schedule = event.cause?.special === 'bomb' ? this.bombSchedules.get(causeKey(event.cause)) : undefined
    const feedback = schedule?.feedbackOffset ?? 0
    const effectDuration = schedule ? this.timing.bombConversionSeconds : this.sugarCrushGate && !event.cause ? this.timing.specialCreationSeconds : 0
    const deps: DepCandidate[] = [...this.baseDeps]
    this.involvedReadyDeps([event.occupantId], deps)
    const op = this.operation(event, { kind: 'conversion', event, occupantId: event.occupantId, cell: event.anchor }, deps, this.baseTime, feedback + effectDuration, { appearance: 0, feedback })
    this.emit(op)
    this.occupantLastOp.set(event.occupantId, op)
    this.occupantCell.set(event.occupantId, event.anchor)
  }

  remove(event: RemoveEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    const source = this.lastDamageByCell.get(event.cell)
    if (source && source.tick === event.tick) deps.push({ op: source.op, milestone: 'start', offset: source.delay })
    this.involvedReadyDeps([event.occupantId], deps)
    const duration = this.timing.crushWindupSeconds + this.timing.crushCollapseSeconds
    const op = this.operation(event, {
      kind: 'clear',
      event,
      occupantId: event.occupantId,
      cell: event.cell,
      impactScale: source?.op.kind === 'effect' && source.op.event.kind === 'damage'
        ? source.op.event.cause?.special === 'bomb' ? 1.35 : source.op.event.cause?.special === 'wrapped' ? 1.22 : source.op.event.cause ? 1.12 : 1
        : 1,
    }, deps, this.baseTime, duration, { impact: 0, release: duration })
    this.emit(op)
    this.cellEmptyOp.set(event.cell, op)
    if (this.cellOccupant.get(event.cell) === event.occupantId) this.cellOccupant.delete(event.cell)
    this.occupantCell.delete(event.occupantId)
    this.occupantLastOp.delete(event.occupantId)
  }

  layer(event: LayerEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    const source = this.lastDamageByCell.get(event.index)
    if (source && source.tick === event.tick) deps.push({ op: source.op, milestone: 'start', offset: source.delay })
    const previous = this.lastLayerByCell.get(event.index)
    if (previous) deps.push({ op: previous, milestone: 'end', offset: 0 })
    const op = this.operation(event, { kind: 'layer', event, cell: event.index }, deps, this.baseTime, 0)
    this.emit(op)
    this.lastLayerByCell.set(event.index, op)
  }

  hud(event: HudEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    if (this.latestOperation) deps.push({ op: this.latestOperation, milestone: 'end', offset: 0 })
    const op = this.operation(event, { kind: 'hud', event }, deps, this.baseTime, 0)
    this.emit(op)
  }

  combo(event: ComboEvent): void {
    const op = this.prebuilt.get(event.id) ?? this.opsById.get(`op-${event.id}`)
    if (!op) throw new Error(`Missing combo operation ${event.id}`)
    this.emit(op)
    this.addCue(event.id, effectSound(event), op.start)
  }

  damage(event: DamageEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    let minStart = this.baseTime
    let cellDelays: Record<number, number> | undefined
    let suppressCue = false
    const cause = event.cause
    if (this.activeHammer && event.cells.includes(this.activeHammer.anchor)) {
      const impact = this.activeHammer.impactOp
      const removalOffset = this.timing.hammerRemovalDelaySeconds
      deps.push(impact
        ? { op: impact, milestone: 'start', offset: removalOffset }
        : { op: this.activeHammer.activateOp, milestone: 'start', offset: this.timing.hammerAnticipationSeconds + removalOffset })
      minStart = impact ? impact.start + removalOffset : this.activeHammer.activateOp.start + this.timing.hammerAnticipationSeconds + removalOffset
      suppressCue = true
      this.hammerDamageEvents.add(event.id)
    } else if (cause && (cause.special === 'horizontal' || cause.special === 'vertical')) {
      const line = this.lineSource(cause)
      if (line) {
        deps.push({ op: line.op, milestone: 'start', offset: line.offset })
        minStart = line.op.start + line.offset
        cellDelays = {}
        for (const cell of event.cells) cellDelays[cell] = stripeImpactSeconds(cause.anchor, cell, cause.special, this.columns, this.timing, this.rows)
      }
    } else if (cause) {
      if (cause.special === 'bomb' && this.bombSchedules.has(causeKey(cause))) {
        const schedule = this.bombSchedules.get(causeKey(cause))
        if (schedule) {
          let order: number | undefined
          for (const cell of event.cells) {
            const slot = schedule.order.get(cell)
            if (slot !== undefined && (order === undefined || slot < order)) order = slot
          }
          const absolute = order === undefined
            ? this.baseTime + schedule.beamStartOffset + this.timing.bombBeamSeconds
            : this.baseTime + schedule.activationBaseOffset + order * this.timing.convertedActivationStaggerSeconds
          const bombOp = this.bombOps.get(causeKey(cause))
          if (bombOp) deps.push({ op: bombOp, milestone: 'start', offset: absolute - bombOp.start })
          minStart = absolute
        }
      } else {
        const fish = cause.special === 'fish' ? this.fishOps.get(causeKey(cause)) : undefined
        if (fish) cellDelays = fish.delays
        const trigger = this.triggerForCause(cause, fish ? cause.anchor : event.cells[0] ?? 0)
        if (trigger) {
          deps.push(...trigger.deps)
          minStart = trigger.minStart
        }
      }
    } else {
      this.cellAndOccupantReadyDeps(event.cells, event.removedIds, deps)
    }
    if (cause) this.cellAndOccupantReadyDeps(event.cells, event.removedIds, deps)
    const duration = visualDuration(event, this.timing, this.columns, this.rows, cellDelays)
    const op = this.operation(event, { kind: 'effect', event, ...(cellDelays ? { cellDelays } : {}) }, deps, minStart, duration)
    this.emit(op)
    for (const cell of new Set(event.cells)) {
      this.lastDamageByCell.set(cell, { op, delay: cellDelays?.[cell] ?? 0, tick: event.tick })
    }
    if (!suppressCue) {
      let minDelay = 0
      if (cellDelays) {
        minDelay = Number.POSITIVE_INFINITY
        for (const cell of event.cells) minDelay = Math.min(minDelay, cellDelays[cell] ?? 0)
        if (!Number.isFinite(minDelay)) minDelay = 0
      }
      this.addCue(event.id, effectSound(event), op.start + minDelay)
    }
  }

  special(event: SpecialEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    let minStart = this.baseTime
    if (event.cause) {
      const trigger = this.triggerForCause(event.cause, event.anchor)
      if (trigger) {
        deps.push(...trigger.deps)
        minStart = trigger.minStart
      }
    } else {
      const involved = new Set<number>()
      if (event.occupantId !== undefined) involved.add(event.occupantId)
      const anchorOccupant = this.cellOccupant.get(event.anchor)
      if (anchorOccupant !== undefined) involved.add(anchorOccupant)
      this.involvedReadyDeps(involved, deps)
    }
    const targetCells = 'targetCells' in event && event.targetCells ? event.targetCells : [event.anchor]
    const involvedIds: number[] = []
    if (event.occupantId !== undefined) involvedIds.push(event.occupantId)
    if ('sourceOccupantId' in event && event.sourceOccupantId !== undefined) involvedIds.push(event.sourceOccupantId)
    if ('targets' in event && event.targets) {
      for (const target of event.targets) involvedIds.push(target.occupantId)
    }
    this.cellAndOccupantReadyDeps(targetCells, involvedIds, deps)
    this.creationDeps(event.occupantId, deps)
    const fishDelays: Record<number, number> = {}
    let duration = visualDuration(event, this.timing, this.columns, this.rows)
    let milestones: Record<string, number> = {}
    if (event.special === 'bomb') {
      milestones = { impact: this.timing.bombAnticipationSeconds + this.timing.bombBeamSeconds }
      const schedule = this.bombSchedules.get(specialKey('bomb', event.occupantId, event.anchor))
      if (schedule) {
        const offset = this.baseTime + schedule.bombStartOffset
        minStart = Math.max(minStart, offset)
        duration = this.timing.bombAnticipationSeconds + this.timing.bombBeamSeconds + this.timing.bombTailSeconds
      }
    } else if (event.special === 'wrapped') {
      if (event.phase === 'second') {
        const first = this.wrappedFirstBySource.get(event.occupantId)
        if (first) {
          deps.push({ op: first, milestone: 'start', offset: this.timing.wrappedInterBlastAnticipationSeconds })
          minStart = Math.max(minStart, first.start + this.timing.wrappedInterBlastAnticipationSeconds)
        }
        const temporaryId = event.sourceOccupantId
        if (temporaryId !== undefined) {
          const pending = this.pendingWrapped.get(temporaryId)
          if (pending) deps.push({ op: pending, milestone: 'warning', offset: 0 })
          const last = this.occupantLastOp.get(temporaryId)
          if (last) {
            deps.push({ op: last, milestone: 'end', offset: 0 })
            minStart = Math.max(minStart, last.start + last.duration)
          }
        }
        duration = this.timing.wrappedSecondBlastSeconds
        milestones = { impact: this.timing.wrappedSecondBlastImpactSeconds }
      } else {
        duration = Math.max(this.timing.wrappedFirstBlastSeconds, this.timing.wrappedInterBlastAnticipationSeconds)
        milestones = { impact: this.timing.wrappedFirstBlastImpactSeconds }
      }
    } else if (event.special === 'horizontal' || event.special === 'vertical') {
      duration = stripeDuration(event as StripeSpecialEvent, this.timing, this.columns, this.rows)
    } else {
      if (event.impact === 'horizontal' || event.impact === 'vertical') {
        for (const cell of event.targetCells ?? []) {
          const travel = stripePropagationSeconds(event.target ?? event.anchor, cell, event.impact, this.columns, this.timing, this.rows)
          fishDelays[cell] = travel
          duration = Math.max(duration, this.timing.fishTravelSeconds + travel + this.timing.stripeTailSeconds)
        }
      }
    }
    const op = this.operation(event, { kind: 'effect', event }, deps, minStart, duration, milestones)
    this.emit(op)
    const key = specialKey(event.special, event.occupantId, event.anchor)
    this.specialOps.set(key, op)
    if (event.special === 'wrapped') {
      const impact = event.phase === 'first' ? this.timing.wrappedFirstBlastImpactSeconds : this.timing.wrappedSecondBlastImpactSeconds
      this.wrappedOps.set(key, { op, impact })
      if (event.phase === 'first') this.wrappedFirstBySource.set(event.occupantId, op)
    } else if (event.special === 'bomb') {
      this.bombOps.set(key, op)
    } else if (event.special === 'fish') {
      const target = event.target ?? event.anchor
      this.fishOps.set(specialKey('fish', event.occupantId, target), { op, delays: fishDelays })
    }
    let cueOffset = 0
    if (event.special === 'fish' && event.target !== undefined) cueOffset = this.timing.fishTravelSeconds
    this.addCue(event.id, effectSound(event), op.start + cueOffset)
  }

  sugarCrush(event: SugarCrushEvent): void {
    const deps: DepCandidate[] = this.latestOperation ? [{ op: this.latestOperation, milestone: 'end', offset: 0 }] : []
    const duration = event.phase === 'intro' ? this.timing.sugarCrushIntroSeconds
      : event.phase === 'post' ? this.timing.sugarCrushPostSeconds
        : event.phase === 'move' ? this.timing.sugarCrushMoveSeconds : 0
    const op = this.operation(event, { kind: 'sugarCrush', event }, deps, this.baseTime, duration)
    this.emit(op)
    if (event.phase === 'intro') this.addCue(event.id, 'sfx-ui-click', op.start)
    if (event.phase === 'move') this.addCue(event.id, 'sfx-match', op.start)
    this.sugarCrushGate = op
  }

  booster(event: BoosterEvent): void {
    const deps: DepCandidate[] = [...this.baseDeps]
    let minStart = this.baseTime
    if (event.booster === 'hammer') {
      const anchor = event.anchor
      if (event.phase === 'activate') {
        const op = this.operation(event, { kind: 'effect', event }, deps, this.baseTime, this.timing.hammerAnticipationSeconds, { impact: this.timing.hammerAnticipationSeconds })
        this.emit(op)
        this.activeHammer = { anchor, activateOp: op, impactOp: null }
        this.addCue(event.id, effectSound(event), op.start)
        return
      }
      if (event.phase === 'impact') {
        const hammer = this.activeHammer
        if (hammer) {
          deps.push({ op: hammer.activateOp, milestone: 'start', offset: this.timing.hammerAnticipationSeconds })
          minStart = hammer.activateOp.start + this.timing.hammerAnticipationSeconds
        }
        const op = this.operation(event, { kind: 'effect', event }, deps, minStart, this.timing.hammerRecoverySeconds)
        this.emit(op)
        if (hammer) this.activeHammer = { ...hammer, impactOp: op }
        this.addCue(event.id, effectSound(event), op.start)
        return
      }
      const hammer = this.activeHammer
      if (hammer) {
        const impact = hammer.impactOp
        if (impact) {
          deps.push({ op: impact, milestone: 'start', offset: this.timing.hammerRecoverySeconds })
          minStart = impact.start + this.timing.hammerRecoverySeconds
        } else {
          deps.push({ op: hammer.activateOp, milestone: 'start', offset: this.timing.hammerAnticipationSeconds + this.timing.hammerRecoverySeconds })
          minStart = hammer.activateOp.start + this.timing.hammerAnticipationSeconds + this.timing.hammerRecoverySeconds
        }
      }
      const op = this.operation(event, { kind: 'effect', event }, deps, minStart, this.timing.hammerRecoverySeconds)
      this.emit(op)
      this.activeHammer = null
      this.addCue(event.id, effectSound(event), op.start)
      return
    }
    if (event.booster === 'shuffle') {
      if (event.phase === 'activate') {
        const op = this.operation(event, { kind: 'effect', event }, deps, this.baseTime, this.timing.shuffleActivateSeconds)
        this.emit(op)
        this.shuffleActivate = op
        this.addCue(event.id, effectSound(event), op.start)
        return
      }
      if (event.phase === 'move') {
        const op = this.operation(event, { kind: 'effect', event }, deps, this.baseTime, this.timing.reshuffleSeconds)
        this.emit(op)
        this.addCue(event.id, effectSound(event), op.start)
        return
      }
      if (this.shuffleActivate) {
        deps.push({ op: this.shuffleActivate, milestone: 'start', offset: this.timing.reshuffleSeconds })
        minStart = Math.max(minStart, this.shuffleActivate.start + this.timing.reshuffleSeconds)
      }
      const op = this.operation(event, { kind: 'effect', event }, deps, minStart, this.timing.shuffleCompleteSeconds)
      this.emit(op)
      this.shuffleActivate = null
      this.addCue(event.id, effectSound(event), op.start)
      return
    }
    const op = this.operation(event, { kind: 'effect', event }, deps, this.baseTime, visualDuration(event, this.timing, this.columns, this.rows))
    this.emit(op)
    this.addCue(event.id, effectSound(event), op.start)
  }
}

/** Pure, deterministic scheduling from an immutable turn recording and explicit timing. */
export function buildPresentationPlan(recording: TurnRecording, timing: PresentationTiming = PRESENTATION_TIMING): PresentationPlan {
  return new PlanBuilder(recording, timing).process()
}
