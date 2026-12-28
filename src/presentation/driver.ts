import type { EffectId } from '../assets/manifest'
import { effectSound, swapSound } from '../audio/sound-events'
import { type Game, size } from '../domain/core'
import type { OccupantReference } from '../domain/interaction'
import type {
  PresentationBoosterEvent,
  PresentationEffectEvent,
  PresentationEvent,
  PresentationLog,
  PresentationSwapEvent,
} from '../domain/presentation'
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
  showEffect: (event: PresentationEffectEvent, onComplete: () => void, causalDelay?: number, appearanceDelay?: number) => AnimationHandle | null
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
  anchor: number
  conversions: readonly number[]
  swapCompleteAt: number
  bombStartAt: number
  conversionFeedbackAt: number
  activationBaseAt: number
}>

type HammerTarget = {
  anchor: number
  occupantId: number
  impactAt: number
  completeAt: number
  damageApplied: boolean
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
  private pendingWrapped: Readonly<{ occupantId: number; anchor: number; readyAt: number }> | null = null
  private pendingFishImpactAt = new Map<number, number>()
  private wrappedSecondReadyAt = new Map<number, number>()
  private specialReadyAt = new Map<number, number>()
  private creationReadyAt = new Map<number, number>()
  private comboPhaseAt: Map<string, number> | null = null
  private bombSchedule: BombConversionSchedule | null = null
  private hammerTarget: HammerTarget | null = null
  private updateBaseDelay = 0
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
    const now = this.now()
    const acceptedSwap = incoming.some(event => event.kind === 'swap' && event.accepted)
    this.updateBaseDelay = acceptedSwap ? this.timing.swapSeconds : 0
    if (acceptedSwap) this.bombSchedule = null

    const bombConversions = incoming.filter(event => event.kind === 'conversion' && event.cause?.special === 'bomb')
    if (bombConversions.length > 0) {
      const first = bombConversions[0]
      const cause = first?.kind === 'conversion' ? first.cause : undefined
      if (cause) {
        const swapCompleteAt = now + this.updateBaseDelay
        const bombStartAt = swapCompleteAt + this.timing.bombConversionHoldSeconds
        const beamStartAt = bombStartAt + this.timing.bombAnticipationSeconds
        this.bombSchedule = {
          anchor: cause.anchor,
          conversions: bombConversions.flatMap(event => event.kind === 'conversion' ? [event.anchor] : []),
          swapCompleteAt,
          bombStartAt,
          conversionFeedbackAt: beamStartAt + this.timing.bombConversionFeedbackDelaySeconds,
          activationBaseAt: beamStartAt + this.timing.bombBeamSeconds + this.timing.bombActivationHoldSeconds,
        }
      }
    }

    for (let index = start; index < events.length; index++) {
      const event = events[index]
      if (!event || event.sequence !== index) throw new Error('Presentation sequence gap')
      this.consumedSequence = event.sequence
      if (this.reducedMotion) this.presentReduced(event, now)
      else this.present(event, now)
    }
    this.updateBaseDelay = 0
    this.reconcile(this.reducedMotion ? 'snap' : 'animate')
    this.maybePresentTerminal()
  }

  private present(event: PresentationEvent, now: number): void {
    if (event.kind === 'swap') {
      this.presentSwap(event)
      return
    }
    this.presentEffect(event, now)
  }

  private presentReduced(event: PresentationEvent, _now: number): void {
    if (event.kind === 'swap') {
      this.scheduleSound(swapSound(event.accepted), 0)
      return
    }
    const sound = effectSound(event)
    if (sound) this.scheduleSound(sound, 0)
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
    this.scheduleSound(swapSound(event.accepted), 0)
  }

  private presentEffect(event: PresentationEffectEvent, now: number): void {
    if (event.kind === 'booster') {
      this.presentBooster(event, now)
      return
    }
    let causalDelay = this.updateBaseDelay
    let appearanceDelay: number | undefined
    let suppressSound = false
    const cause = event.kind === 'damage' || event.kind === 'conversion' || event.kind === 'special' ? event.cause : undefined

    if (event.kind === 'combo') {
      const mergeEnd = now + this.updateBaseDelay + this.timing.wrappedStripeMergeSeconds
      const rowStart = mergeEnd + (event.stripe === 'horizontal' ? 0 : this.timing.wrappedStripePhaseStaggerSeconds)
      const columnStart = mergeEnd + (event.stripe === 'vertical' ? 0 : this.timing.wrappedStripePhaseStaggerSeconds)
      const anchorRow = Math.floor(event.anchor / size), anchorColumn = event.anchor % size
      this.comboPhaseAt = new Map()
      for (const row of event.rows) this.comboPhaseAt.set(`horizontal:${row * size + anchorColumn}`, rowStart)
      for (const column of event.columns) this.comboPhaseAt.set(`vertical:${anchorRow * size + column}`, columnStart)
    } else if (event.kind === 'creation') {
      // Reference 60 fps creation frames show the new special appearing just as the swap/match clear starts,
      // with its creation burst overlapping the clear rather than waiting for the crush to finish.
      causalDelay = this.updateBaseDelay
      const creationDuration = event.special === 'bomb' ? this.timing.bombCreationSeconds : this.timing.specialCreationSeconds
      this.creationReadyAt.set(event.occupantId, now + causalDelay + creationDuration)
    } else if (event.kind === 'special' && event.special === 'wrapped' && event.phase === 'second') {
      const readyAt = this.wrappedSecondReadyAt.get(event.occupantId)
      if (readyAt !== undefined) {
        causalDelay = Math.max(causalDelay, this.timing.wrappedInterBlastAnticipationSeconds, readyAt - now)
        this.wrappedSecondReadyAt.delete(event.occupantId)
      } else {
        causalDelay = Math.max(causalDelay, this.timing.wrappedInterBlastAnticipationSeconds)
      }
      this.pendingWrapped = {
        occupantId: event.occupantId,
        anchor: event.anchor,
        readyAt: now + causalDelay + this.timing.wrappedSecondBlastSeconds * 0.35,
      }
    } else if (event.kind === 'damage' && this.pendingWrapped) {
      const pending = this.pendingWrapped
      if (event.removedIds.includes(pending.occupantId) || event.cells.includes(pending.anchor)) {
        causalDelay = Math.max(causalDelay, pending.readyAt - now)
        this.pendingWrapped = null
      }
    }

    if (event.kind === 'conversion' || (event.kind === 'special' && event.special === 'wrapped' && event.phase === 'first')) {
      const fishImpactAt = this.pendingFishImpactAt.get(event.anchor)
      if (fishImpactAt !== undefined) causalDelay = Math.max(causalDelay, fishImpactAt - now)
    }
    if (cause?.special === 'fish') {
      const fishImpactAt = this.pendingFishImpactAt.get(cause.anchor)
      if (fishImpactAt !== undefined) causalDelay = Math.max(causalDelay, fishImpactAt - now)
    }
    if (event.kind === 'damage' && cause && this.specialReadyAt.has(cause.anchor)) {
      const sourceReady = this.specialReadyAt.get(cause.anchor) ?? now
      causalDelay = Math.max(causalDelay, sourceReady - now)
      if (cause.special === 'wrapped') {
        causalDelay = Math.max(causalDelay, sourceReady + this.timing.wrappedFirstBlastSeconds * 0.4 - now)
      }
    }
    if (event.kind === 'special' && cause && cause.special === 'wrapped' && this.specialReadyAt.has(cause.anchor)) {
      const sourceReady = this.specialReadyAt.get(cause.anchor) ?? now
      causalDelay = Math.max(causalDelay, sourceReady + this.timing.wrappedFirstBlastSeconds * 0.4 - now)
    }

    const comboCause = cause?.special === 'horizontal' || cause?.special === 'vertical'
      ? { orientation: cause.special, anchor: cause.anchor }
      : null
    const comboPhase = comboCause ? this.comboPhaseAt?.get(`${comboCause.orientation}:${comboCause.anchor}`) : undefined
    if (comboCause && comboPhase !== undefined) {
      let phaseDelay = comboPhase - now
      if (event.kind === 'special') {
        const target = event.special === 'fish' ? event.target ?? event.anchor : event.anchor
        phaseDelay += stripeImpactSeconds(comboCause.anchor, target, comboCause.orientation, size, this.timing)
      }
      causalDelay = Math.max(causalDelay, phaseDelay)
    }
    if (event.kind !== 'creation' && cause && (cause.special === 'horizontal' || cause.special === 'vertical') && event.kind === 'special') {
      // A stripe hits the special at its own cell. For a Fish this is the fish cell
      // where the beam landed, not the later fish target.
      const sourceReady = this.specialReadyAt.get(cause.anchor) ?? now + this.updateBaseDelay
      causalDelay = Math.max(causalDelay, sourceReady + stripeImpactSeconds(cause.anchor, event.anchor, cause.special, size, this.timing) - now)
    }

    if (event.kind === 'special' && event.special === 'bomb' && this.bombSchedule && event.anchor === this.bombSchedule.anchor) {
      causalDelay = Math.max(causalDelay, this.bombSchedule.bombStartAt - now)
    }
    if (cause?.special === 'bomb') {
      const schedule = this.bombSchedule
      if (schedule) {
        if (event.kind === 'conversion') {
          // Resident converted sprites are repainted as their own milestone at swap completion;
          // conversion bubble/star feedback overlaps the beam stage at its Flash tick onset.
          appearanceDelay = Math.max(0, schedule.swapCompleteAt - now)
          causalDelay = Math.max(causalDelay, schedule.conversionFeedbackAt - now)
        } else {
          const order = this.conversionOrder(event, schedule.conversions)
          const targetAt = order >= 0
            ? schedule.activationBaseAt + order * this.timing.convertedActivationStaggerSeconds
            : schedule.swapCompleteAt + this.timing.bombConversionHoldSeconds + this.timing.bombAnticipationSeconds + this.timing.bombBeamSeconds
          causalDelay = Math.max(causalDelay, targetAt - now)
        }
      } else {
        const sourceReady = this.specialReadyAt.get(cause.anchor) ?? now + this.updateBaseDelay
        causalDelay = Math.max(causalDelay, sourceReady + this.timing.bombAnticipationSeconds + this.timing.bombBeamSeconds - now)
      }
    }

    if (event.kind === 'damage' && this.hammerTarget && !this.hammerTarget.damageApplied && event.cells.includes(this.hammerTarget.anchor)) {
      causalDelay = Math.max(causalDelay, this.hammerTarget.impactAt - now)
      this.hammerTarget.damageApplied = true
      // The hammer impact event owns the sound at the same instant.
      suppressSound = true
    }

    if (event.kind === 'damage') {
      for (const cell of event.cells) {
        const impactAt = this.pendingFishImpactAt.get(cell)
        if (impactAt !== undefined) causalDelay = Math.max(causalDelay, impactAt - now)
        this.pendingFishImpactAt.delete(cell)
      }
    }
    if (event.kind !== 'creation') {
      const remainingCreation = this.creationRemaining(event, now)
      if (remainingCreation > 0) causalDelay = Math.max(causalDelay, remainingCreation)
    }
    if (event.kind === 'conversion') appearanceDelay ??= causalDelay

    if (event.kind === 'special') {
      this.specialReadyAt.set(event.anchor, now + causalDelay)
      if (event.special === 'wrapped' && event.phase === 'first') {
        this.wrappedSecondReadyAt.set(event.occupantId, now + causalDelay + this.timing.wrappedInterBlastAnticipationSeconds)
      }
      if (event.special === 'fish' && event.target !== undefined) {
        this.pendingFishImpactAt.set(event.target, now + causalDelay + this.timing.fishTravelSeconds)
      }
    }

    const sound = effectSound(event)
    if (sound && !suppressSound) {
      let cueDelay = causalDelay
      if (event.kind === 'conversion') cueDelay = appearanceDelay ?? causalDelay
      else if (event.kind === 'special' && event.special === 'fish' && event.target !== undefined) cueDelay = causalDelay + this.timing.fishTravelSeconds
      this.scheduleSound(sound, cueDelay)
    }
    this.showScheduled(event, causalDelay, appearanceDelay)
  }

  private presentBooster(event: PresentationBoosterEvent, now: number): void {
    let causalDelay = this.updateBaseDelay
    if (event.booster === 'hammer') {
      if (event.phase === 'activate') {
        const impactAt = now + causalDelay + this.timing.hammerAnticipationSeconds
        this.hammerTarget = {
          anchor: event.anchor,
          occupantId: event.occupantId,
          impactAt,
          completeAt: impactAt + this.timing.hammerRecoverySeconds,
          damageApplied: false,
        }
      } else if (event.phase === 'impact') {
        if (this.hammerTarget) causalDelay = Math.max(causalDelay, this.hammerTarget.impactAt - now)
      } else {
        if (this.hammerTarget) {
          causalDelay = Math.max(causalDelay, this.hammerTarget.completeAt - now)
          this.hammerTarget = null
        }
      }
    } else if (event.booster === 'shuffle') {
      if (event.phase === 'move') {
        for (const move of event.moves) {
          this.startOperation(
            new Map([[move.occupantId, move.to]]),
            onComplete => this.host.animateOccupant(move.occupantId, move.to, this.timing.reshuffleSeconds, onComplete),
          )
        }
      } else if (event.phase === 'complete') {
        causalDelay = this.updateBaseDelay + this.timing.reshuffleSeconds
      }
    }
    const sound = effectSound(event)
    if (sound) this.scheduleSound(sound, causalDelay)
    this.showScheduled(event, causalDelay)
  }

  private conversionOrder(event: Exclude<PresentationEffectEvent, PresentationBoosterEvent>, conversions: readonly number[]): number {
    if (event.kind === 'damage') {
      return event.cells.reduce((best, cell) => {
        const index = conversions.indexOf(cell)
        return index >= 0 && (best < 0 || index < best) ? index : best
      }, -1)
    }
    if (event.kind === 'special' || event.kind === 'conversion') return conversions.indexOf(event.anchor)
    return -1
  }

  private creationRemaining(event: Exclude<PresentationEffectEvent, PresentationBoosterEvent>, now: number): number {
    let remaining = 0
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

  private showScheduled(event: PresentationEffectEvent, delay: number, appearanceDelay?: number): void {
    let handle: AnimationHandle | null = null
    handle = this.host.showEffect(event, () => {
      if (handle) this.effects.delete(handle)
      if (this.disposed || this.suspended) return
      this.maybePresentTerminal()
    }, delay, appearanceDelay)
    if (handle) this.effects.add(handle)
  }

  private scheduleSound(sound: EffectId, delay: number): void {
    const cue = this.host.cueSound
    if (!cue) return
    const relative = Math.max(0, delay)
    let handle: AnimationHandle | null = null
    handle = cue(sound, relative, () => {
      if (handle) this.effects.delete(handle)
      if (this.disposed || this.suspended) return
      this.maybePresentTerminal()
    })
    if (handle) this.effects.add(handle)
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
    this.pendingWrapped = null
    this.pendingFishImpactAt.clear()
    this.wrappedSecondReadyAt.clear()
    this.specialReadyAt.clear()
    this.creationReadyAt.clear()
    this.comboPhaseAt = null
    this.bombSchedule = null
    this.hammerTarget = null
    this.updateBaseDelay = 0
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
