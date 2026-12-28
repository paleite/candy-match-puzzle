import { type Game, size } from '../domain/core'
import type { OccupantReference } from '../domain/interaction'
import type { PresentationEffectEvent, PresentationEvent, PresentationLog, PresentationSwapEvent } from '../domain/presentation'
import { PRESENTATION_TIMING, type PresentationTiming,stripeImpactSeconds } from './timing'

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
  showEffect: (event: PresentationEffectEvent, onComplete: () => void, causalDelay?: number) => AnimationHandle | null
  terminalPresented: (generation: number, status: Game['status']) => void
}>

type OwnedOperation = {
  handle: AnimationHandle
  destinations: ReadonlyMap<number, number>
  allowRemoved: boolean
  active: boolean
}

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
  private operations = new Map<number, OwnedOperation>()
  private effects = new Set<AnimationHandle>()
  private terminal: Readonly<{ generation: number; status: Game['status'] }> | null = null
  private pendingWrappedDelay: Readonly<{ occupantId: number; anchor: number; delay: number }> | null = null
  private pendingFishImpacts = new Map<number, number>()
  private wrappedSecondReadyAt = new Map<number, number>()
  private updateHasBombConversion = false
  private updateConversionBombAnchor: number | null = null
  private updateConversionAnchors: number[] = []
  private updateBaseDelay = 0
  private visualCursorAt = 0
  private updateVisualEnd = 0
  private updateSpecialDelays = new Map<number, number>()
  private comboPhaseDelays: Map<string, number> | null = null
  private creationReadyAt = new Map<number, number>()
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
      this.pendingFishImpacts.clear()
      this.wrappedSecondReadyAt.clear()
      this.updateSpecialDelays.clear()
      this.comboPhaseDelays = null
      this.creationReadyAt.clear()
    } else if (update.log.nextSequence < this.log.nextSequence) {
      throw new Error('Presentation log regressed within attempt')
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
    this.motionQuery?.removeEventListener('change', this.motionListener)
  }

  private apply(): void {
    const events = this.log.events
    if (events.length !== this.log.nextSequence) throw new Error('Presentation log length does not match nextSequence')
    const start = this.consumedSequence + 1
    const incoming = events.slice(start)
    const conversionEvent = incoming.find(event => event.kind === 'conversion' && event.cause?.special === 'bomb')
    const conversionSource = conversionEvent?.kind === 'conversion' ? conversionEvent.cause : undefined
    this.updateHasBombConversion = conversionSource !== undefined
    this.updateConversionBombAnchor = conversionSource?.anchor ?? null
    this.updateConversionAnchors = this.updateHasBombConversion
      ? incoming.flatMap(event => event.kind === 'conversion' ? [event.anchor] : [])
      : []
    const now = this.now()
    const acceptedSwap = incoming.some(event => event.kind === 'swap' && event.accepted)
    // Domain ticks continue while earlier effects are still playing. Queue a later
    // presentation update behind the previous visual timeline so refill cascades do
    // not crash into a delayed Color Bomb conversion/activation stage.
    this.updateBaseDelay = acceptedSwap
      ? this.timing.swapSeconds
      : Math.max(0, this.visualCursorAt - now)
    this.updateVisualEnd = this.updateBaseDelay
    this.updateSpecialDelays.clear()
    for (const [occupantId, readyAt] of this.creationReadyAt) if (readyAt <= now) this.creationReadyAt.delete(occupantId)
    for (let index = start; index < events.length; index++) {
      const event = events[index]
      if (!event || event.sequence !== index) throw new Error('Presentation sequence gap')
      this.consumedSequence = event.sequence
      if (!this.reducedMotion) this.present(event)
    }
    if (incoming.length > 0) this.visualCursorAt = Math.max(this.visualCursorAt, now + this.updateVisualEnd)
    this.updateHasBombConversion = false
    this.updateConversionBombAnchor = null
    this.updateConversionAnchors = []
    this.updateBaseDelay = 0
    this.updateSpecialDelays.clear()
    this.comboPhaseDelays = null
    this.reconcile(this.reducedMotion ? 'snap' : 'animate')
    this.maybePresentTerminal()
  }

  private present(event: PresentationEvent): void {
    if (event.kind === 'swap') {
      this.presentSwap(event)
      return
    }
    this.presentEffect(event)
  }

  private presentSwap(event: PresentationSwapEvent): void {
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

  private presentEffect(event: PresentationEffectEvent): void {
    let causalDelay = this.updateBaseDelay
    const cause = event.kind === 'damage' || event.kind === 'conversion' || event.kind === 'special' ? event.cause : undefined
    if (event.kind === 'combo') {
      const mergeEnd = this.updateBaseDelay + this.timing.wrappedStripeMergeSeconds
      const rowStart = mergeEnd + (event.stripe === 'horizontal' ? 0 : this.timing.wrappedStripePhaseStaggerSeconds)
      const columnStart = mergeEnd + (event.stripe === 'vertical' ? 0 : this.timing.wrappedStripePhaseStaggerSeconds)
      const anchorRow = Math.floor(event.anchor / size), anchorColumn = event.anchor % size
      this.comboPhaseDelays = new Map()
      for (const row of event.rows) this.comboPhaseDelays.set(`horizontal:${row * size + anchorColumn}`, rowStart)
      for (const column of event.columns) this.comboPhaseDelays.set(`vertical:${anchorRow * size + column}`, columnStart)
    } else if (event.kind === 'creation') {
      // Reference 60 fps creation frames show the new special appearing just as the swap/match clear starts,
      // with its creation burst overlapping the clear rather than waiting for the crush to finish.
      causalDelay = this.updateBaseDelay
      const creationDuration = event.special === 'bomb' ? this.timing.bombCreationSeconds : this.timing.specialCreationSeconds
      this.creationReadyAt.set(event.occupantId, this.now() + causalDelay + creationDuration)
    } else if (event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second') {
      const readyAt = this.wrappedSecondReadyAt.get(event.occupantId)
      if (readyAt !== undefined) {
        causalDelay = Math.max(causalDelay, this.timing.wrappedInterBlastAnticipationSeconds, readyAt - this.now())
        this.wrappedSecondReadyAt.delete(event.occupantId)
      } else {
        causalDelay = Math.max(causalDelay, this.timing.wrappedInterBlastAnticipationSeconds)
      }
      this.pendingWrappedDelay = {
        occupantId: event.occupantId,
        anchor: event.anchor,
        delay: causalDelay + this.timing.wrappedSecondBlastSeconds * 0.35,
      }
    } else if (event.kind === 'damage' && this.pendingWrappedDelay) {
      const pending = this.pendingWrappedDelay
      if (event.removedIds.includes(pending.occupantId) || event.cells.includes(pending.anchor)) {
        causalDelay = Math.max(causalDelay, pending.delay)
        this.pendingWrappedDelay = null
      }
    }
    if (event.kind === 'conversion' || (event.kind === 'special' && event.special === 'wrapped' && event.phase === 'first')) {
      const fishImpact = this.pendingFishImpacts.get(event.anchor)
      if (fishImpact !== undefined) {
        causalDelay = Math.max(causalDelay, fishImpact)
        if (event.kind === 'special') {
          this.wrappedSecondReadyAt.set(event.occupantId, this.now() + causalDelay + this.timing.wrappedInterBlastAnticipationSeconds)
        }
      }
    }
    if (cause?.special === 'fish') {
      const fishImpact = this.pendingFishImpacts.get(cause.anchor)
      if (fishImpact !== undefined) {
        causalDelay = Math.max(causalDelay, fishImpact)
        if (event.kind === 'special' && event.special === 'wrapped' && event.phase === 'first') {
          this.wrappedSecondReadyAt.set(event.occupantId, this.now() + causalDelay + this.timing.wrappedInterBlastAnticipationSeconds)
        }
      }
    }
    if (event.kind === 'damage' && cause && this.updateSpecialDelays.has(cause.anchor)) {
      const activationDelay = this.updateSpecialDelays.get(cause.anchor) ?? 0
      causalDelay = Math.max(causalDelay, activationDelay)
      if (cause.special === 'wrapped') {
        causalDelay = Math.max(causalDelay, activationDelay + this.timing.wrappedFirstBlastSeconds * 0.4)
      }
    }
    if (event.kind === 'special' && cause && this.updateSpecialDelays.has(cause.anchor)) {
      const activationDelay = this.updateSpecialDelays.get(cause.anchor) ?? 0
      if (cause.special === 'wrapped') {
        causalDelay = Math.max(causalDelay, activationDelay + this.timing.wrappedFirstBlastSeconds * 0.4)
      }
    }
    const comboCause = cause?.special === 'horizontal' || cause?.special === 'vertical'
      ? { orientation: cause.special, anchor: cause.anchor }
      : null
    const comboPhase = comboCause ? this.comboPhaseDelays?.get(`${comboCause.orientation}:${comboCause.anchor}`) : undefined
    if (comboCause && comboPhase !== undefined) {
      let phaseDelay = comboPhase
      if (event.kind === 'special') {
        const target = event.special === 'fish' ? event.target ?? event.anchor : event.anchor
        phaseDelay += stripeImpactSeconds(comboCause.anchor, target, comboCause.orientation, size, this.timing)
      }
      causalDelay = Math.max(causalDelay, phaseDelay)
    }
    if (event.kind !== 'creation' && cause && (cause.special === 'horizontal' || cause.special === 'vertical') && event.kind === 'special') {
      // A stripe hits the special at its own cell. For a Fish this is the fish cell
      // where the beam landed, not the later fish target.
      const sourceDelay = this.updateSpecialDelays.get(cause.anchor) ?? 0
      causalDelay = Math.max(causalDelay, sourceDelay + stripeImpactSeconds(cause.anchor, event.anchor, cause.special, size, this.timing))
    }
    const isConversionBomb = this.updateHasBombConversion && event.kind === 'special' && event.special === 'bomb' && event.anchor === this.updateConversionBombAnchor
    if (event.kind !== 'creation' && isConversionBomb) {
      // Hold the freshly repainted target stripes before the bomb beam/conversion stage starts.
      causalDelay = Math.max(causalDelay, this.updateBaseDelay + this.timing.bombConversionHoldSeconds)
    }
    if (event.kind !== 'creation' && cause?.special === 'bomb') {
      const beamDelay = this.timing.bombAnticipationSeconds + this.timing.bombBeamSeconds
      const sourceBombIsConversion = this.updateHasBombConversion && cause.anchor === this.updateConversionBombAnchor
      const conversionHold = sourceBombIsConversion ? this.timing.bombConversionHoldSeconds : 0
      const sourceDelay = this.updateSpecialDelays.get(cause.anchor) ?? this.updateBaseDelay + conversionHold
      const order = this.updateConversionAnchors.indexOf(event.kind === 'special' ? event.anchor : event.kind === 'conversion' ? event.anchor : -1)
      const damageOrder = event.kind === 'damage'
        ? event.cells.reduce((best, cell) => {
          const index = this.updateConversionAnchors.indexOf(cell)
          return index >= 0 && (best < 0 || index < best) ? index : best
        }, -1)
        : order
      if (event.kind === 'conversion') {
        // Resident target sprites are repainted at presentation time; the conversion flash/bubble
        // stage waits until the striped target hold has been visible for a beat.
        causalDelay = Math.max(causalDelay, sourceDelay)
      } else {
        // Flash converted targets begin activating at 27 ticks (0.9 s at 30 fps) and stagger by
        // 8 ticks (~0.27 s). Keep the beam stage readable before the first converted activation.
        const conversionOrder = event.kind === 'damage' ? damageOrder : order
        const activationStagger = sourceBombIsConversion
          ? Math.max(0, conversionOrder) * this.timing.convertedActivationStaggerSeconds
          : 0
        const activationHold = sourceBombIsConversion && conversionOrder >= 0
          ? this.timing.bombActivationHoldSeconds
          : 0
        causalDelay = Math.max(causalDelay, sourceDelay + beamDelay + activationHold + activationStagger)
      }
    }
    if (event.kind !== 'creation') {
      const remainingCreation = this.creationRemaining(event)
      if (remainingCreation > 0) causalDelay = Math.max(causalDelay, remainingCreation)
    }
    this.updateVisualEnd = Math.max(this.updateVisualEnd, causalDelay + this.eventTailSeconds(event))
    if (event.kind === 'special') this.updateSpecialDelays.set(event.anchor, causalDelay)
    if (event.kind === 'special' && event.special === 'fish' && event.target !== undefined) {
      this.pendingFishImpacts.set(event.target, causalDelay + this.timing.fishTravelSeconds)
    } else if (event.kind === 'damage') {
      for (const cell of event.cells) {
        const impactDelay = this.pendingFishImpacts.get(cell)
        if (impactDelay !== undefined) causalDelay = Math.max(causalDelay, impactDelay)
        this.pendingFishImpacts.delete(cell)
      }
    }
    let handle: AnimationHandle | null = null
    handle = this.host.showEffect(event, () => {
      if (handle) this.effects.delete(handle)
      if (this.disposed || this.suspended) return
      this.maybePresentTerminal()
    }, causalDelay)
    if (handle) this.effects.add(handle)
  }

  private creationRemaining(event: PresentationEffectEvent): number {
    let remaining = 0
    const now = this.now()
    const check = (occupantId: number | undefined): void => {
      if (occupantId === undefined) return
      const readyAt = this.creationReadyAt.get(occupantId)
      if (readyAt !== undefined) remaining = Math.max(remaining, readyAt - now)
    }
    if (event.kind === 'damage') {
      for (const occupantId of event.removedIds) check(occupantId)
    } else if (event.kind === 'special' || event.kind === 'conversion') {
      check(event.occupantId)
      const anchorOccupant = this.snapshot?.game.board[event.anchor]
      if (anchorOccupant) check(anchorOccupant.id)
    }
    return remaining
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
    this.host.reconcile(snapshot)
    if (mode === 'snap' || this.reducedMotion) {
      this.cancelAll()
      for (const [occupantId, cell] of cells) this.host.snapOccupant(occupantId, cell)
      return
    }
    for (const [occupantId, cell] of cells) {
      if (this.operations.has(occupantId)) continue
      this.startOperation(new Map([[occupantId, cell]]), onComplete => this.host.animateOccupant(occupantId, cell, this.timing.moveSeconds, onComplete))
    }
  }

  private eventTailSeconds(event: PresentationEffectEvent): number {
    const timing = this.timing
    if (event.kind === 'damage') {
      const stripeTravel = event.cause?.special === 'horizontal' || event.cause?.special === 'vertical'
        ? timing.stripeTravelSeconds
        : 0
      return stripeTravel + timing.crushWindupSeconds + timing.crushCollapseSeconds
    }
    if (event.kind === 'conversion') return timing.bombConversionSeconds * 1.3
    if (event.kind === 'creation') {
      return event.special === 'bomb' ? timing.bombCreationSeconds : timing.specialCreationSeconds
    }
    if (event.kind === 'combo') {
      return timing.wrappedStripeMergeSeconds + timing.wrappedStripePhaseStaggerSeconds + timing.stripeTravelSeconds
    }
    if (event.special === 'bomb') return timing.bombAnticipationSeconds + timing.bombBeamSeconds + 0.12
    if (event.special === 'fish') return timing.fishTravelSeconds
    if (event.special === 'wrapped') {
      return event.phase === 'first' ? timing.wrappedFirstBlastSeconds : timing.wrappedSecondBlastSeconds
    }
    return timing.stripeAnticipationSeconds + timing.stripeTravelSeconds
  }

  private maybePresentTerminal(): void {
    const snapshot = this.snapshot
    if (!snapshot || snapshot.game.status === 'playing') return
    if (this.suspended || this.disposed) return
    if (this.operations.size > 0 || this.effects.size > 0) return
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
    for (const operation of new Set(this.operations.values())) this.cancelOperation(operation)
    for (const handle of this.effects) handle.cancel()
    this.effects.clear()
    this.pendingWrappedDelay = null
    this.creationReadyAt.clear()
    this.visualCursorAt = 0
    this.updateVisualEnd = 0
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
