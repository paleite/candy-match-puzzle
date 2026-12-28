import type { EffectId } from '../assets/manifest'
import { effectSound, SWAP_SOUND, swapFailureSound } from '../audio/sound-events'
import { type Game, size } from '../domain/core'
import type { PresentationCause } from '../domain/execute-effects'
import type { OccupantReference } from '../domain/interaction'
import type {
  PresentationBoosterEvent,
  PresentationEffectEvent,
  PresentationLog,
  PresentationSwapEvent,
} from '../domain/presentation'
import type { Special } from '../domain/specials'
import { PRESENTATION_TIMING, type PresentationTiming, stripeImpactSeconds } from './timing'

export type PresentationSnapshot = Readonly<{
  game: Game
  moving: ReadonlySet<number>
  selected: OccupantReference | null
}>

export type PresentationUpdate = Readonly<{
  generation: number
  log: PresentationLog
  snapshot: PresentationSnapshot
}>

export type AnimationHandle = Readonly<{
  pause: () => void
  resume: () => void
  cancel: () => void
}>

export type PresentationHost = Readonly<{
  reconcile: (snapshot: PresentationSnapshot) => void
  snapOccupant: (occupantId: number, cell: number) => void
  animateOccupant: (occupantId: number, cell: number, duration: number, onComplete: () => void) => AnimationHandle | null
  animateSwap: (event: PresentationSwapEvent, onComplete: () => void) => AnimationHandle | null
  showEffect: (
    event: PresentationEffectEvent,
    onComplete: () => void,
    delay?: number,
    appearanceDelay?: number,
    cellDelays?: ReadonlyMap<number, number>,
  ) => AnimationHandle | null
  cueSound?: (sound: EffectId, delay: number, onComplete: () => void) => AnimationHandle | null
  terminalPresented: (generation: number, status: Game['status']) => void
}>

type OwnedOperation = {
  handle: AnimationHandle
  destinations: ReadonlyMap<number, number>
  allowRemoved: boolean
  active: boolean
}

type BombConversionSchedule = Readonly<{
  conversionOrder: ReadonlyMap<number, number>
  swapCompleteAt: number
  bombStartAt: number
  beamStartAt: number
  conversionFeedbackAt: number
  activationBaseAt: number
}>

type HammerTarget = {
  anchor: number
  impactAt: number
  completeAt: number
}

type EffectBatch = {
  now: number
  baseDelay: number
  cascadeCursor: number
  matchCueDelays: Set<number>
}

type NonBoosterEffect = Exclude<PresentationEffectEvent, PresentationBoosterEvent>

const specialKey = (special: Special, occupantId: number | undefined, anchor: number) => `${special}:${occupantId ?? anchor}`
const causeKey = ({ special, occupantId, anchor }: PresentationCause) => specialKey(special, occupantId, anchor)
const fishKey = (occupantId: number | undefined, target: number) => specialKey('fish', occupantId, target)
const comboLineKey = (orientation: 'horizontal' | 'vertical', ownerId: number | undefined, anchor: number) => `${orientation}:${ownerId ?? 0}:${anchor}`

const defaultNow = (): number => typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000

export class PresentationDriver {
  private readonly host: PresentationHost
  private readonly timing: PresentationTiming
  private readonly now: () => number
  private readonly motionQuery: MediaQueryList | null
  private readonly motionListener = (event: MediaQueryListEvent) => { this.setReducedMotion(event.matches) }
  private generation = -1
  private log: PresentationLog = { nextSequence: 0, events: [] }
  private snapshot: PresentationSnapshot | null = null
  private consumedSequence = -1
  private suspended = false
  private disposed = false
  private pending: PresentationUpdate | null = null
  private pendingUpdates: PresentationUpdate[] = []
  private operations = new Map<number, OwnedOperation>()
  private effects = new Set<AnimationHandle>()
  private terminal: Readonly<{ generation: number; status: Game['status'] }> | null = null
  private readonly pendingFishImpactAt = new Map<string, number>()
  private readonly wrappedSecondReadyAt = new Map<string, number>()
  private readonly wrappedImpactAt = new Map<string, number>()
  private readonly specialReadyAt = new Map<string, number>()
  private readonly creationReadyAt = new Map<number, number>()
  private readonly comboPhaseAt = new Map<string, number>()
  private readonly bombSchedules = new Map<string, BombConversionSchedule>()
  private hammerTarget: HammerTarget | null = null
  private shuffleCompleteAt: number | undefined
  private reducedMotion: boolean

  constructor(host: PresentationHost, timing: PresentationTiming = PRESENTATION_TIMING, now: () => number = defaultNow) {
    this.host = host
    this.timing = timing
    this.now = now
    this.suspended = typeof document !== 'undefined' && document.hidden
    this.motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    this.reducedMotion = this.motionQuery?.matches ?? false
    this.motionQuery?.addEventListener('change', this.motionListener)
  }

  update(update: PresentationUpdate): void {
    if (this.disposed) return
    if (update.generation !== this.generation) {
      this.cancelAll()
      this.generation = update.generation
      this.consumedSequence = -1
      this.terminal = null
      this.pending = null
    } else if (update.log.nextSequence < this.log.nextSequence) {
      throw new Error('Presentation log regressed within attempt')
    }
    const previousGame = this.snapshot?.game
    const hasPendingUpdates = this.pendingUpdates.length > 0
    if (!this.reducedMotion && !this.suspended && (hasPendingUpdates || (this.effects.size > 0 && previousGame !== undefined && update.snapshot.game !== previousGame))) {
      const latest = this.pendingUpdates.at(-1)
      const latestGame = latest ? latest.snapshot.game : previousGame
      const latestSequence = latest ? latest.log.nextSequence : this.log.nextSequence
      if (update.snapshot.game !== latestGame || update.log.nextSequence !== latestSequence) this.pendingUpdates.push(update)
      return
    }
    this.log = update.log
    this.snapshot = update.snapshot
    if (this.suspended) {
      this.pending = update
      return
    }
    this.apply()
  }

  suspend(): void {
    if (this.disposed || this.suspended) return
    this.suspended = true
    for (const operation of new Set(this.operations.values())) operation.handle.pause()
    for (const handle of this.effects) handle.pause()
  }

  resume(): void {
    if (this.disposed || !this.suspended) return
    this.suspended = false
    this.cancelAll()
    this.reconcile('snap')
    const pending = this.pending
    this.pending = null
    if (pending) this.apply()
    else this.maybePresentTerminal()
  }

  isSuspended(): boolean {
    return this.suspended
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelAll()
    this.pending = null
    this.pendingUpdates = []
    this.motionQuery?.removeEventListener('change', this.motionListener)
  }

  private apply(): void {
    const events = this.log.events
    if (events.length !== this.log.nextSequence) throw new Error('Presentation log length does not match nextSequence')
    const start = this.consumedSequence + 1
    let baseDelay = 0
    for (let index = start; index < events.length; index++) {
      const event = events[index]
      if (event?.kind === 'swap' && event.accepted) {
        baseDelay = this.timing.swapSeconds
        break
      }
    }
    const batch: EffectBatch = {
      now: this.now(),
      baseDelay,
      cascadeCursor: 0,
      matchCueDelays: new Set(),
    }
    if (!this.reducedMotion) this.prepareBombSchedules(start, batch)

    for (let index = start; index < events.length; index++) {
      const event = events[index]
      if (!event || event.sequence !== index) throw new Error('Presentation sequence gap')
      if (event.kind === 'swap') this.presentSwap(event)
      else if (this.reducedMotion) this.cueEffect(event, batch, 0)
      else if (event.kind === 'booster') this.presentBooster(event, batch)
      else this.presentEffect(event, batch)
      this.consumedSequence = index
    }
    this.reconcile(this.reducedMotion ? 'snap' : 'animate')
    this.maybePresentTerminal()
  }

  private prepareBombSchedules(start: number, { now, baseDelay }: EffectBatch): void {
    let groups: Map<string, number[]> | undefined
    for (let index = start; index < this.log.events.length; index++) {
      const event = this.log.events[index]
      if (event?.kind !== 'conversion' || event.cause?.special !== 'bomb') continue
      const key = causeKey(event.cause)
      groups ??= new Map()
      const group = groups.get(key)
      if (group) group.push(event.anchor)
      else groups.set(key, [event.anchor])
    }
    if (!groups) return
    for (const [key, anchors] of groups) {
      const conversionOrder = new Map<number, number>()
      for (const anchor of anchors.sort((a, b) => a - b)) {
        if (!conversionOrder.has(anchor)) conversionOrder.set(anchor, conversionOrder.size)
      }
      const swapCompleteAt = now + baseDelay
      const bombStartAt = swapCompleteAt + this.timing.bombConversionHoldSeconds
      const beamStartAt = bombStartAt + this.timing.bombAnticipationSeconds
      this.bombSchedules.set(key, {
        conversionOrder,
        swapCompleteAt,
        bombStartAt,
        beamStartAt,
        conversionFeedbackAt: beamStartAt + this.timing.bombConversionFeedbackDelaySeconds,
        activationBaseAt: beamStartAt + this.timing.bombBeamSeconds + this.timing.bombActivationHoldSeconds,
      })
    }
  }

  private presentSwap(event: PresentationSwapEvent): void {
    if (!this.reducedMotion) {
      const first = event.command.first
      const second = event.command.second
      this.cancelOccupant(first.id)
      this.cancelOccupant(second.id)
      const destinations = new Map<number, number>([
        [first.id, event.accepted ? second.index : first.index],
        [second.id, event.accepted ? first.index : second.index],
      ])
      this.startOperation(destinations, onComplete => this.host.animateSwap(event, onComplete), true)
    }
    this.scheduleSound(SWAP_SOUND, 0)
    if (!event.accepted) {
      this.scheduleSound(swapFailureSound(), this.reducedMotion ? 0 : this.timing.invalidSwapNudgeSeconds + this.timing.invalidSwapReturnSeconds)
    }
  }

  private presentEffect(event: NonBoosterEffect, batch: EffectBatch): void {
    const { now, baseDelay } = batch
    const timing = this.timing
    let delay = baseDelay
    let explicit = baseDelay > 0
    let appearanceDelay: number | undefined
    let cellDelays: Map<number, number> | undefined
    let suppressSound = false
    const waitFor = (at: number | undefined): void => {
      if (at === undefined) return
      explicit = true
      delay = Math.max(delay, at - now)
    }

    if (event.kind === 'combo') {
      const mergeEnd = now + delay + timing.wrappedStripeMergeSeconds
      const rowStart = mergeEnd + (event.stripe === 'horizontal' ? 0 : timing.wrappedStripePhaseStaggerSeconds)
      const columnStart = mergeEnd + (event.stripe === 'vertical' ? 0 : timing.wrappedStripePhaseStaggerSeconds)
      const anchorRow = Math.floor(event.anchor / size)
      const anchorColumn = event.anchor % size
      for (const row of event.rows) this.comboPhaseAt.set(comboLineKey('horizontal', event.occupantId, row * size + anchorColumn), rowStart)
      for (const column of event.columns) this.comboPhaseAt.set(comboLineKey('vertical', event.occupantId, anchorRow * size + column), columnStart)
      explicit = true
    } else if (event.kind === 'creation') {
      const duration = event.special === 'bomb' ? timing.bombCreationSeconds : timing.specialCreationSeconds
      this.creationReadyAt.set(event.occupantId, now + delay + duration)
    } else {
      const cause = event.cause
      if (cause) {
        const key = causeKey(cause)
        const sourceAt = this.specialReadyAt.get(key)
        switch (cause.special) {
          case 'horizontal':
          case 'vertical': {
            const orientation = cause.special
            const lineAt = this.comboPhaseAt.get(comboLineKey(orientation, cause.occupantId, cause.anchor)) ?? sourceAt
            if (event.kind === 'damage') {
              waitFor(lineAt)
              cellDelays = new Map<number, number>()
              for (const cell of event.cells) cellDelays.set(cell, stripeImpactSeconds(cause.anchor, cell, orientation, size, timing))
              for (const layer of event.layers ?? []) {
                if (!cellDelays.has(layer.index)) cellDelays.set(layer.index, stripeImpactSeconds(cause.anchor, layer.index, orientation, size, timing))
              }
            } else {
              // A line launches fish at the beam-hit cell, not at its eventual target.
              waitFor((lineAt ?? now + baseDelay) + stripeImpactSeconds(cause.anchor, event.anchor, orientation, size, timing))
            }
            break
          }
          case 'wrapped':
            waitFor(this.wrappedImpactAt.get(key) ?? sourceAt)
            break
          case 'fish':
            waitFor(this.pendingFishImpactAt.get(fishKey(cause.occupantId, cause.anchor)) ?? sourceAt)
            break
          case 'bomb': {
            const schedule = this.bombSchedules.get(key)
            if (schedule) {
              if (event.kind === 'conversion') {
                appearanceDelay = Math.max(0, schedule.swapCompleteAt - now)
                waitFor(schedule.conversionFeedbackAt)
              } else {
                const order = this.conversionOrder(event, schedule.conversionOrder)
                waitFor(order === undefined
                  ? schedule.beamStartAt + timing.bombBeamSeconds
                  : schedule.activationBaseAt + order * timing.convertedActivationStaggerSeconds)
              }
            } else if (sourceAt !== undefined) {
              waitFor(sourceAt + timing.bombAnticipationSeconds + timing.bombBeamSeconds)
            }
            break
          }
        }
      }

      if (event.kind === 'damage') {
        if (this.hammerTarget && event.cells.includes(this.hammerTarget.anchor)) {
          waitFor(this.hammerTarget.impactAt)
          suppressSound = true
        }
        for (const id of event.removedIds) waitFor(this.creationReadyAt.get(id))
      } else {
        const key = specialKey(event.special, event.occupantId, event.anchor)
        if (event.kind === 'special' && event.special === 'bomb') waitFor(this.bombSchedules.get(key)?.bombStartAt)
        if (event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second') {
          waitFor(this.wrappedSecondReadyAt.get(key) ?? now)
          this.wrappedSecondReadyAt.delete(key)
        }
        if (event.occupantId !== undefined) waitFor(this.creationReadyAt.get(event.occupantId))
        if (event.kind === 'conversion') appearanceDelay ??= delay
      }
    }

    if (event.kind !== 'creation') {
      if (!explicit && event.kind !== 'conversion' && delay === 0) {
        delay = Math.min(batch.cascadeCursor * timing.cascadeStaggerSeconds, timing.cascadeMaxDelaySeconds)
      }
      batch.cascadeCursor++
    }
    if (event.kind === 'special') {
      const key = specialKey(event.special, event.occupantId, event.anchor)
      const onset = now + delay
      this.specialReadyAt.set(key, onset)
      if (event.special === 'wrapped') {
        if (event.phase === 'first') this.wrappedSecondReadyAt.set(key, onset + timing.wrappedInterBlastAnticipationSeconds)
        this.wrappedImpactAt.set(key, onset + (event.phase === 'first' ? timing.wrappedFirstBlastImpactSeconds : timing.wrappedSecondBlastImpactSeconds))
      } else if (event.special === 'fish' && event.target !== undefined) {
        this.pendingFishImpactAt.set(fishKey(event.occupantId, event.target), onset + timing.fishTravelSeconds)
      }
    }

    if (!suppressSound) {
      let cueDelay = delay
      if (event.kind === 'special' && event.special === 'fish' && event.target !== undefined) {
        cueDelay += timing.fishTravelSeconds
      } else if (event.kind === 'damage' && cellDelays && event.cells.length) {
        let earliest = Infinity
        for (const cell of event.cells) earliest = Math.min(earliest, cellDelays.get(cell)!)
        cueDelay += earliest
      }
      this.cueEffect(event, batch, cueDelay)
    }
    this.showScheduled(event, delay, appearanceDelay, cellDelays)
  }

  private presentBooster(event: PresentationBoosterEvent, batch: EffectBatch): void {
    const { now, baseDelay } = batch
    let delay = event.booster === 'hammer' ? baseDelay : 0
    if (event.booster === 'hammer') {
      if (event.phase === 'activate') {
        const impactAt = now + delay + this.timing.hammerAnticipationSeconds
        this.hammerTarget = { anchor: event.anchor, impactAt, completeAt: impactAt + this.timing.hammerRecoverySeconds }
      } else if (this.hammerTarget) {
        const at = event.phase === 'impact' ? this.hammerTarget.impactAt : this.hammerTarget.completeAt
        delay = Math.max(delay, at - now)
        if (event.phase === 'complete') this.hammerTarget = null
      }
    } else if (event.booster === 'shuffle') {
      if (event.phase === 'activate') {
        this.shuffleCompleteAt = now + this.timing.reshuffleSeconds
      } else if (event.phase === 'move') {
        for (const move of event.moves) {
          this.cancelOccupant(move.occupantId)
          this.startOperation(
            new Map([[move.occupantId, move.to]]),
            onComplete => this.host.animateOccupant(move.occupantId, move.to, this.timing.reshuffleSeconds, onComplete),
          )
        }
      } else {
        delay = Math.max(0, (this.shuffleCompleteAt ?? now + this.timing.reshuffleSeconds) - now)
        this.shuffleCompleteAt = undefined
      }
    }
    this.cueEffect(event, batch, delay)
    this.showScheduled(event, delay)
  }

  private conversionOrder(
    event: Extract<NonBoosterEffect, { kind: 'damage' | 'special' }>,
    order: ReadonlyMap<number, number>,
  ): number | undefined {
    if (event.kind === 'special') return order.get(event.anchor)
    let first: number | undefined
    for (const cell of event.cells) {
      const slot = order.get(cell)
      if (slot !== undefined && (first === undefined || slot < first)) first = slot
    }
    return first
  }

  private cueEffect(event: PresentationEffectEvent, batch: EffectBatch, delay: number): void {
    const sound = effectSound(event)
    if (!sound) return
    if (sound === 'sfx-match') {
      // One match cue per coincident milestone, not per damage payload.
      if (batch.matchCueDelays.has(delay)) return
      batch.matchCueDelays.add(delay)
    }
    this.scheduleSound(sound, delay)
  }

  private showScheduled(event: PresentationEffectEvent, delay: number, appearanceDelay?: number, cellDelays?: ReadonlyMap<number, number>): void {
    this.trackEffect(onComplete => this.host.showEffect(event, onComplete, delay, appearanceDelay, cellDelays))
  }

  private scheduleSound(sound: EffectId, delay: number): void {
    const cue = this.host.cueSound
    if (cue) this.trackEffect(onComplete => cue(sound, delay, onComplete))
  }

  private trackEffect(start: (onComplete: () => void) => AnimationHandle | null): void {
    let handle: AnimationHandle | null = null
    const state = { completed: false }
    handle = start(() => {
      state.completed = true
      if (handle && this.effects.delete(handle)) {
        this.maybeDrainUpdates()
        this.maybePresentTerminal()
      }
    })
    if (handle && !state.completed) this.effects.add(handle)
  }

  private startOperation(destinations: ReadonlyMap<number, number>, animate: (onComplete: () => void) => AnimationHandle | null, allowRemoved = false): void {
    let operation: OwnedOperation | null = null
    const handle = animate(() => {
      if (!operation || !operation.active) return
      operation.active = false
      for (const occupantId of operation.destinations.keys()) {
        if (this.operations.get(occupantId) === operation) this.operations.delete(occupantId)
      }
      if (this.disposed || this.suspended) return
      this.reconcile(this.reducedMotion ? 'snap' : 'animate')
      this.maybeDrainUpdates()
      this.maybePresentTerminal()
    })
    if (!handle) return
    operation = { handle, destinations, allowRemoved, active: true }
    for (const occupantId of destinations.keys()) this.operations.set(occupantId, operation)
  }

  private reconcile(mode: 'animate' | 'snap'): void {
    const snapshot = this.snapshot
    if (!snapshot) return
    const cells = new Map<number, number>()
    for (const [cell, occupant] of snapshot.game.board.entries()) if (occupant) cells.set(occupant.id, cell)
    for (const operation of new Set(this.operations.values())) {
      let stale = false
      for (const [occupantId, cell] of operation.destinations) {
        const actual = cells.get(occupantId)
        if (actual === cell) continue
        if (operation.allowRemoved && actual === undefined) continue
        stale = true
        break
      }
      if (stale) this.cancelOperation(operation)
    }
    if (mode === 'snap' || this.reducedMotion) {
      for (const operation of new Set(this.operations.values())) this.cancelOperation(operation)
      this.host.reconcile(snapshot)
      for (const [occupantId, cell] of cells) this.host.snapOccupant(occupantId, cell)
      return
    }
    this.host.reconcile(snapshot)
    for (const [occupantId, cell] of cells) {
      if (this.operations.has(occupantId)) continue
      this.startOperation(new Map([[occupantId, cell]]), onComplete => this.host.animateOccupant(occupantId, cell, this.timing.moveSeconds, onComplete))
    }
  }

  private maybeDrainUpdates(): void {
    if (this.disposed || this.suspended || this.reducedMotion) return
    while (this.pendingUpdates.length > 0 && this.effects.size === 0 && this.operations.size === 0) {
      const next = this.pendingUpdates.shift()
      if (!next || next.generation !== this.generation) {
        this.pendingUpdates = []
        break
      }
      this.log = next.log
      this.snapshot = next.snapshot
      this.apply()
    }
    this.maybePresentTerminal()
  }

  private maybePresentTerminal(): void {
    const snapshot = this.snapshot
    if (!snapshot || snapshot.game.status === 'playing') return
    if (this.suspended || this.disposed) return
    if (this.pendingUpdates.length > 0) return
    if (this.consumedSequence + 1 < this.log.nextSequence || this.operations.size > 0 || this.effects.size > 0) return
    if (this.terminal?.generation === this.generation && this.terminal.status === snapshot.game.status) return
    this.terminal = { generation: this.generation, status: snapshot.game.status }
    this.host.terminalPresented(this.generation, snapshot.game.status)
  }

  private cancelOccupant(occupantId: number): void {
    const operation = this.operations.get(occupantId)
    if (operation) this.cancelOperation(operation)
  }

  private cancelOperation(operation: OwnedOperation): void {
    if (!operation.active) return
    operation.active = false
    operation.handle.cancel()
    for (const occupantId of operation.destinations.keys()) {
      if (this.operations.get(occupantId) === operation) this.operations.delete(occupantId)
    }
  }

  private cancelAll(): void {
    this.pendingUpdates = []
    for (const operation of new Set(this.operations.values())) this.cancelOperation(operation)
    for (const handle of this.effects) {
      this.effects.delete(handle)
      handle.cancel()
    }
    this.pendingFishImpactAt.clear()
    this.wrappedSecondReadyAt.clear()
    this.wrappedImpactAt.clear()
    this.specialReadyAt.clear()
    this.creationReadyAt.clear()
    this.comboPhaseAt.clear()
    this.bombSchedules.clear()
    this.hammerTarget = null
    this.shuffleCompleteAt = undefined
  }

  private setReducedMotion(reduced: boolean): void {
    if (this.disposed || this.reducedMotion === reduced) return
    this.reducedMotion = reduced
    if (!reduced) return
    this.cancelAll()
    if (this.suspended) return
    this.reconcile('snap')
    this.maybePresentTerminal()
  }
}

let activeDriver: PresentationDriver | null = null

export function setActivePresentationDriver(driver: PresentationDriver | null): void {
  activeDriver = driver
}

export function getActivePresentationDriver(): PresentationDriver | null {
  return activeDriver
}

export function suspendActivePresentation(): void {
  activeDriver?.suspend()
}

export function resumeActivePresentation(): void {
  activeDriver?.resume()
}
