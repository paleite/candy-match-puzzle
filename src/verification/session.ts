import { type GameStateSnapshot,snapshotFromGame } from '../campaign/game-state'
import {
  type BoosterCommand,
  type BoosterInventory,
  emptyBoosterInventory,
  EXTRA_MOVES,
  spendBooster,
  submitBooster,
} from '../domain/boosters'
import { createGame, type Game, isCandy, isIngredient } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { gameplayRules } from '../domain/gameplay-rules'
import { geometryOfTopology } from '../domain/geometry'
import {
  createSwapDescriptor,
  isFailedSwapAttempt,
  type SwapCommand,
  validateCommand,
} from '../domain/interaction'
import { type MatchEligibilityConfig,normalizeMatchEligibility } from '../domain/match-eligibility'
import type { MtRandomState } from '../domain/random'
import type { ReplayMove } from '../domain/replay'
import {
  advanceResolution,
  createResolution,
  enqueueCommand,
  type Resolution,
} from '../domain/resolution'
import { groups } from '../domain/specials'
import type { Level } from '../levels/schema'
import { canonicalJson, stableDigest } from './fingerprint'
import {
  checkGameStructure,
  checkInventory,
  checkLevelDefinition,
  checkResolutionState,
  checkSettledGame,
  checkTickTransition,
  phaseOfResolution,
  summarizePendingEvent,
  summarizeResolution,
} from './invariants'
import { hasLegalSwap } from './legal-swaps'
import type {
  CommandOutcome,
  FailureBoardState,
  FailureDetail,
  HistoryEntry,
  InitialStateSnapshot,
  InvariantId,
  InvariantViolation,
  PendingEventSummary,
  PresentationEventSummary,
  TickStateSummary,
  VerificationCommand,
} from './types'

export type SessionLimits = Readonly<{
  maxTicksPerTurn: number
  maxEventsPerTurn: number
  maxPendingEvents: number
}>

export const DEFAULT_SESSION_LIMITS: SessionLimits = Object.freeze({
  // Matches the domain drainResolution tick budget. Long sugar-crush cascades can
  // legitimately schedule thousands of events across hundreds of ticks, so the
  // scheduled-event counter is a generous runaway guard rather than a tight cap.
  maxTicksPerTurn: 4096,
  maxEventsPerTurn: 262144,
  maxPendingEvents: 1024,
})

const HISTORY_LIMIT = 128
const PRESENTATION_PER_TICK = 12
const NO_IN_FLIGHT: ReadonlySet<number> = new Set()

export type SessionOptions = Readonly<{
  level: Level
  seed?: number
  matchEligibility?: MatchEligibilityConfig
  inventory?: BoosterInventory
  initialGame?: Game
  gitRevision?: string
  engineFingerprint?: string
  policy?: string
  policySeed?: number
  maxTicksPerTurn?: number
  maxEventsPerTurn?: number
  maxPendingEvents?: number
}>

type TurnContext = Readonly<{
  kind: 'swap' | 'booster'
  beforeGame: Game
  commandIndex: number
  startTick: number
  startNextSequence: number
  steps: number
}>

type PresentationEvent = Resolution['presentation']['events'][number]

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function classifyException(error: unknown): InvariantId {
  const message = errorMessage(error)
  if (/transport reservation/i.test(message)) return 'movement-reservations'
  if (/logical (event timestamp|clock)/i.test(message)) return 'bounded-event-processing'
  if (/score/i.test(message)) return 'objective-score-validity'
  return 'domain-exception'
}

function validateLimit(value: number | undefined, fallback: number, label: string): number {
  const resolved = value ?? fallback
  if (!Number.isSafeInteger(resolved) || resolved < 1) throw new RangeError(`${label} must be a positive safe integer`)
  return resolved
}

function captureInitialState(game: Game): InitialStateSnapshot {
  const experimental = {
    ...(game.matchEligibility !== undefined ? { matchEligibility: { ...game.matchEligibility } } : {}),
    ...(game.lifecycle !== undefined ? { lifecycle: { ...game.lifecycle } } : {}),
    ...(game.boardAllIdle !== undefined ? { boardAllIdle: game.boardAllIdle } : {}),
  }
  return {
    snapshot: snapshotFromGame(game),
    status: game.status,
    result: game.result,
    ...(Object.keys(experimental).length ? { experimental } : {}),
  }
}

/** Stable digest of authoritative gameplay/experimental state plus inventory. */
export function gameStateDigest(game: Game, inventory: BoosterInventory): string {
  return stableDigest({
    snapshot: snapshotFromGame(game),
    status: game.status,
    result: game.result,
    inventory,
    experimental: {
      matchEligibility: game.matchEligibility ?? null,
      lifecycle: game.lifecycle ?? null,
      boardAllIdle: game.boardAllIdle ?? null,
    },
  })
}

function summarizePresentationEvent(event: PresentationEvent): PresentationEventSummary {
  const record = event as unknown as Record<string, unknown>
  return {
    id: event.id,
    tick: event.tick,
    kind: event.kind,
    ...(typeof record.occupantId === 'number' ? { occupantId: record.occupantId } : {}),
    ...(typeof record.cell === 'number' ? { cell: record.cell } : {}),
    ...(typeof record.anchor === 'number' ? { anchor: record.anchor } : {}),
    ...(typeof record.from === 'number' ? { from: record.from } : {}),
    ...(typeof record.to === 'number' ? { to: record.to } : {}),
    ...(typeof record.special === 'string' ? { special: record.special } : {}),
    ...(typeof record.color === 'string' ? { color: record.color } : {}),
    ...(typeof record.booster === 'string' ? { booster: record.booster } : {}),
    ...(typeof record.phase === 'string' ? { phase: record.phase } : {}),
    ...(typeof record.accepted === 'boolean' ? { accepted: record.accepted } : {}),
    ...(typeof record.target === 'number' ? { target: record.target } : {}),
    ...(Array.isArray(record.removedIds) ? { removedCount: record.removedIds.length } : {}),
  }
}

function summarizeTickState(state: Resolution): TickStateSummary {
  return {
    moves: state.game.moves,
    score: state.game.score,
    remaining: state.game.remaining,
    status: state.game.status,
    moving: state.moving.size,
    settling: state.settling.size,
    pending: state.queue.pending.length,
    deferred: state.matchContext.deferred.size,
  }
}

function boardIds(game: Game): Set<number> {
  const ids = new Set<number>()
  for (const occupant of game.board) if (occupant) ids.add(occupant.id)
  return ids
}

export class VerifiedSession {
  readonly level: Level
  readonly limits: SessionLimits
  readonly initial: InitialStateSnapshot
  readonly initialSeed: number
  readonly initialRngState: Readonly<{ seed: number; itemRng: MtRandomState }>
  readonly initialInventory: BoosterInventory
  readonly matchEligibility: MatchEligibilityConfig
  readonly gitRevision: string
  readonly engineFingerprint: string
  readonly policy: string | undefined
  readonly policySeed: number | undefined

  game: Game
  inventory: BoosterInventory
  failure: FailureDetail | null = null

  private commandsList: VerificationCommand[] = []
  private traceList: string[] = []
  private history: HistoryEntry[] = []
  private seenIds: Set<number>
  private retiredIds = new Set<number>()
  private lastResolution: Resolution
  private lastTick = 0

  constructor(options: SessionOptions) {
    this.level = options.level
    this.limits = {
      maxTicksPerTurn: validateLimit(options.maxTicksPerTurn, DEFAULT_SESSION_LIMITS.maxTicksPerTurn, 'maxTicksPerTurn'),
      maxEventsPerTurn: validateLimit(options.maxEventsPerTurn, DEFAULT_SESSION_LIMITS.maxEventsPerTurn, 'maxEventsPerTurn'),
      maxPendingEvents: validateLimit(options.maxPendingEvents, DEFAULT_SESSION_LIMITS.maxPendingEvents, 'maxPendingEvents'),
    }
    this.matchEligibility = normalizeMatchEligibility(options.matchEligibility ?? options.initialGame?.matchEligibility)
    this.gitRevision = options.gitRevision ?? 'unknown'
    this.engineFingerprint = options.engineFingerprint ?? 'unknown'
    this.policy = options.policy
    this.policySeed = options.policySeed
    const game = options.initialGame ?? createGame(options.seed ?? options.level.seed, options.level)
    this.game = game
    this.inventory = { ...(options.inventory ?? emptyBoosterInventory) }
    this.initial = captureInitialState(game)
    this.initialSeed = game.seed
    this.initialRngState = { seed: game.seed, itemRng: game.itemRng }
    this.initialInventory = { ...this.inventory }
    this.seenIds = boardIds(game)
    this.lastResolution = createResolution(game, this.resolutionOptions())
    this.lastTick = this.lastResolution.queue.tick
    this.runInitialChecks()
  }

  get commands(): readonly VerificationCommand[] {
    return this.commandsList
  }

  get trace(): readonly string[] {
    return this.traceList
  }

  get currentResolution(): Resolution {
    return this.lastResolution
  }

  private resolutionOptions(): Readonly<{ matchEligibility?: MatchEligibilityConfig }> {
    return this.matchEligibility.mode === 'baseline' ? {} : { matchEligibility: this.matchEligibility }
  }

  private pushHistory(entry: HistoryEntry): void {
    this.history.push(entry)
    if (this.history.length > HISTORY_LIMIT) this.history.splice(0, this.history.length - HISTORY_LIMIT)
  }

  private updateCommandHistory(index: number, outcome: 'pending' | 'accepted' | 'rejected' | 'failed'): void {
    for (let cursor = this.history.length - 1; cursor >= 0; cursor--) {
      const entry = this.history[cursor]!
      if (entry.type === 'command' && entry.index === index) {
        this.history[cursor] = { ...entry, outcome }
        return
      }
    }
  }

  private recordTick(next: Resolution, due: readonly PendingEventSummary[], presentation: readonly PresentationEvent[]): void {
    this.pushHistory({
      type: 'tick',
      tick: next.queue.tick,
      due,
      presentationCount: presentation.length,
      presentation: presentation.slice(-PRESENTATION_PER_TICK).map(summarizePresentationEvent),
      state: summarizeTickState(next),
    })
  }

  private failureBoardState(state: Resolution): FailureBoardState {
    return {
      snapshot: snapshotFromGame(state.game),
      status: state.game.status,
      result: state.game.result,
      resolution: summarizeResolution(state),
    }
  }

  private recordViolations(violations: readonly InvariantViolation[], state: Resolution, commandIndex: number, phase?: string, tick?: number): void {
    if (this.failure || violations.length === 0) return
    const primary = violations[0]!
    this.updateCommandHistory(commandIndex, 'failed')
    this.failure = {
      invariant: primary.invariant,
      message: primary.message,
      tick: tick ?? state.queue.tick,
      phase: phase ?? phaseOfResolution(state),
      commandIndex,
      boardState: this.failureBoardState(state),
      eventHistory: [...this.history],
    }
  }

  /** Failure detail reader kept as a method so control-flow narrowing cannot assume it is stable. */
  hasFailed(): boolean {
    return this.failure !== null
  }

  failureDetail(): FailureDetail | null {
    return this.failure
  }

  /** Record an externally detected invariant failure at the current settled state. */
  recordFailure(invariant: InvariantId, message: string, options: Readonly<{ commandIndex?: number; phase?: string; tick?: number; state?: Resolution }> = {}): void {
    if (this.failure) return
    const state = options.state ?? this.lastResolution
    const commandIndex = options.commandIndex ?? Math.max(-1, this.commandsList.length - 1)
    this.recordViolations([{ invariant, message }], state, commandIndex, options.phase ?? (this.commandsList.length === 0 ? 'initial' : 'command'), options.tick)
  }

  private runInitialChecks(): void {
    const violations: InvariantViolation[] = [
      ...checkLevelDefinition(this.level),
      ...checkInventory(this.inventory),
      ...checkResolutionState(this.lastResolution, {
        level: this.level,
        seenIds: this.seenIds,
        maxPendingEvents: this.limits.maxPendingEvents,
      }),
    ]
    if (violations.length) this.recordViolations(violations, this.lastResolution, -1, 'initial', 0)
  }

  /** Rebuild a resolution for a custom game state using the session's effective options. */
  createResolutionFor(game: Game): Resolution {
    return createResolution(game, this.resolutionOptions())
  }

  applyCommand(move: ReplayMove): CommandOutcome {
    if (this.hasFailed()) {
      return {
        accepted: false,
        reason: 'verification-failure',
        game: this.game,
        inventory: this.inventory,
        digest: gameStateDigest(this.game, this.inventory),
      }
    }
    const index = this.commandsList.length
    this.commandsList.push(move)
    this.pushHistory({ type: 'command', tick: this.lastTick, index, kind: move.kind, outcome: 'pending' })
    const beforeGame = this.game
    const accepted = move.kind === 'swap'
      ? this.applySwapCommand(move.command, index, beforeGame)
      : this.applyBoosterCommand(move.command, index, beforeGame)
    const failure = this.failureDetail()
    if (failure) {
      return {
        accepted: false,
        reason: failure.invariant,
        game: this.game,
        inventory: this.inventory,
        digest: gameStateDigest(this.game, this.inventory),
      }
    }
    this.updateCommandHistory(index, accepted ? 'accepted' : 'rejected')
    const outcome: CommandOutcome = {
      accepted,
      game: this.game,
      inventory: this.inventory,
      digest: gameStateDigest(this.game, this.inventory),
    }
    this.traceList.push(stableDigest(outcome))
    return outcome
  }

  private updateIdentitySets(previous: Resolution, next: Resolution): void {
    const previousIds = boardIds(previous.game)
    const nextIds = boardIds(next.game)
    for (const id of nextIds) this.seenIds.add(id)
    for (const id of previousIds) if (!nextIds.has(id)) this.retiredIds.add(id)
  }

  private checkTransitionAndState(
    previous: Resolution,
    next: Resolution,
    presentation: readonly PresentationEvent[],
    due: readonly PendingEventSummary[],
    staleArrivals: readonly { sequence: number; occupantId: number }[],
    commandIndex: number,
  ): boolean {
    this.recordTick(next, due, presentation)
    const transitionViolations = checkTickTransition(previous, next, {
      level: this.level,
      presentation,
      seenIds: this.seenIds,
      retiredIds: this.retiredIds,
      staleArrivals,
      previousTick: previous.queue.tick,
    })
    if (transitionViolations.length) {
      this.recordViolations(transitionViolations, next, commandIndex)
      return false
    }
    this.updateIdentitySets(previous, next)
    const stateViolations = checkResolutionState(next, {
      level: this.level,
      seenIds: this.seenIds,
      maxPendingEvents: this.limits.maxPendingEvents,
    })
    if (stateViolations.length) {
      this.recordViolations(stateViolations, next, commandIndex)
      return false
    }
    return true
  }

  private advanceTurn(initial: Resolution, turn: TurnContext): Resolution {
    let state = initial
    let steps = turn.steps
    for (;;) {
      if (this.failure) return state
      if (state.game.status !== 'playing') break
      const nextEvent = state.queue.pending[0]
      if (!nextEvent) {
        if (state.moving.size === 0) break
        this.recordViolations(
          [{ invariant: 'bounded-event-processing', message: `moving occupants ${[...state.moving].sort((a, b) => a - b).join(',')} have no pending arrival event` }],
          state,
          turn.commandIndex,
        )
        return state
      }
      if (steps >= this.limits.maxTicksPerTurn) {
        this.recordViolations(
          [{ invariant: 'bounded-event-processing', message: `turn exceeded ${this.limits.maxTicksPerTurn} processed ticks` }],
          state,
          turn.commandIndex,
        )
        return state
      }
      const nextTick = nextEvent.tick
      if (nextTick - turn.startTick > this.limits.maxTicksPerTurn) {
        this.recordViolations(
          [{ invariant: 'bounded-event-processing', message: `turn tick ${nextTick} exceeded start ${turn.startTick} + ${this.limits.maxTicksPerTurn}` }],
          state,
          turn.commandIndex,
        )
        return state
      }
      const previous = state
      const dueEvents = previous.queue.pending.filter(event => event.tick === nextTick)
      const dueSummaries = dueEvents.map(summarizePendingEvent)
      const staleArrivals: { sequence: number; occupantId: number }[] = []
      for (const event of dueEvents) {
        if (event.payload.kind === 'arrival' && !previous.moving.has(event.payload.occupantId)) {
          staleArrivals.push({ sequence: event.sequence, occupantId: event.payload.occupantId })
        }
      }
      const presentationStart = previous.presentation.events.length
      let advanced: Resolution
      try {
        advanced = advanceResolution(previous, nextTick, gameplayRules)
      } catch (error) {
        this.recordViolations(
          [{ invariant: classifyException(error), message: `advanceResolution threw at tick ${nextTick}: ${errorMessage(error)}` }],
          previous,
          turn.commandIndex,
        )
        return previous
      }
      steps++
      state = advanced
      if (state.queue.tick < previous.queue.tick) {
        this.recordViolations(
          [{ invariant: 'bounded-event-processing', message: `queue tick regressed from ${previous.queue.tick} to ${state.queue.tick}` }],
          state,
          turn.commandIndex,
        )
        return state
      }
      const scheduledEvents = state.queue.nextSequence - turn.startNextSequence
      if (scheduledEvents > this.limits.maxEventsPerTurn) {
        this.recordViolations(
          [{ invariant: 'bounded-event-processing', message: `turn scheduled ${scheduledEvents} events above limit ${this.limits.maxEventsPerTurn}` }],
          state,
          turn.commandIndex,
        )
        return state
      }
      const presentation = state.presentation.events.slice(presentationStart)
      if (!this.checkTransitionAndState(previous, state, presentation, dueSummaries, staleArrivals, turn.commandIndex)) return state
    }
    if (!this.hasFailed() && state.game.status !== 'failed') {
      const finalViolations = checkResolutionState(state, {
        level: this.level,
        seenIds: this.seenIds,
        maxPendingEvents: this.limits.maxPendingEvents,
      })
      if (finalViolations.length) this.recordViolations(finalViolations, state, turn.commandIndex)
    }
    return state
  }

  private compareGameplayResources(
    before: Game,
    after: Game,
    expectedFailedSwap?: SwapCommand,
  ): string | null {
    const fields = ['board', 'jelly', 'frosting', 'chocolate', 'overlay', 'seed', 'itemRng', 'nextId', 'moves', 'remaining', 'score', 'result', 'shuffles', 'status'] as const
    for (const field of fields) {
      if (canonicalJson(before[field]) !== canonicalJson(after[field])) return `gameplay resource ${field} changed`
    }
    if (expectedFailedSwap) {
      if (canonicalJson(after.lastSwap) !== canonicalJson(createSwapDescriptor(expectedFailedSwap, true, before.level.topology.columns))) {
        return 'rejected adjacent swap did not record the expected failed lastSwap descriptor'
      }
    } else if (canonicalJson(before.lastSwap) !== canonicalJson(after.lastSwap)) {
      return 'lastSwap metadata changed'
    }
    return null
  }

  private applySwapCommand(command: SwapCommand, commandIndex: number, beforeGame: Game): boolean {
    const geometry = geometryOfTopology(beforeGame.level.topology)
    const base = createResolution(beforeGame, this.resolutionOptions())
    const initial = enqueueCommand(base, command)
    const expectedAccepted = validateCommand(beforeGame, NO_IN_FLIGHT, command, geometry.columns, geometry.rows)
    const turn: TurnContext = {
      kind: 'swap',
      beforeGame,
      commandIndex,
      startTick: base.queue.tick,
      startNextSequence: base.queue.nextSequence,
      steps: 0,
    }
    const final = this.advanceTurn(initial, turn)
    if (this.failure) return false
    const swapEvent = final.presentation.events.find(event =>
      event.kind === 'swap'
      && event.command.first.index === command.first.index
      && event.command.second.index === command.second.index
      && event.command.first.id === command.first.id
      && event.command.second.id === command.second.id,
    )
    const actualAccepted = swapEvent?.kind === 'swap' ? swapEvent.accepted : false
    if (expectedAccepted !== actualAccepted) {
      this.recordViolations(
        [{ invariant: 'swap-move-cost', message: `swap acceptance mismatch: validator=${expectedAccepted} presentation=${actualAccepted}` }],
        final,
        commandIndex,
      )
      return false
    }
    if (expectedAccepted) {
      if (final.game.status === 'won') {
        if (final.game.result?.movesRemaining !== beforeGame.moves - 1) {
          this.recordViolations(
            [{ invariant: 'swap-move-cost', message: `accepted swap win reported ${String(final.game.result?.movesRemaining)} moves remaining, expected ${beforeGame.moves - 1}` }],
            final,
            commandIndex,
          )
          return false
        }
      } else if (final.game.status !== 'failed' && final.game.moves !== beforeGame.moves - 1) {
        this.recordViolations(
          [{ invariant: 'swap-move-cost', message: `accepted swap changed moves from ${beforeGame.moves} to ${final.game.moves}, expected ${beforeGame.moves - 1}` }],
          final,
          commandIndex,
        )
        return false
      }
    } else {
      const failedAttempt = isFailedSwapAttempt(beforeGame, NO_IN_FLIGHT, command, geometry.columns, geometry.rows)
      const difference = this.compareGameplayResources(beforeGame, final.game, failedAttempt ? command : undefined)
      if (difference) {
        this.recordViolations(
          [{ invariant: 'rejected-action-preservation', message: `rejected swap changed gameplay state: ${difference}` }],
          final,
          commandIndex,
        )
        return false
      }
    }
    this.game = final.game
    this.lastResolution = final
    this.lastTick = final.queue.tick
    return expectedAccepted
  }

  private applyBoosterCommand(command: BoosterCommand, commandIndex: number, beforeGame: Game): boolean {
    const beforeInventory = this.inventory
    const initial = createResolution(beforeGame, this.resolutionOptions())
    let submission
    try {
      submission = submitBooster(initial, command, beforeInventory, gameplayRules)
    } catch (error) {
      this.recordViolations(
        [{ invariant: classifyException(error), message: `submitBooster threw: ${errorMessage(error)}` }],
        initial,
        commandIndex,
        'command',
      )
      return false
    }
    if (!submission.accepted) {
      const difference = this.compareGameplayResources(beforeGame, submission.resolution.game)
      const sideEffects = submission.resolution.presentation.events.length > 0
        || submission.resolution.queue.pending.length > 0
        || submission.resolution.moving.size > 0
        || submission.resolution.settling.size > 0
        || submission.resolution.matchContext.deferred.size > 0
        || submission.resolution.sugarCrush !== null
      if (difference || sideEffects) {
        this.recordViolations(
          [{ invariant: 'rejected-action-preservation', message: `rejected booster ${command.booster} (${submission.reason}) mutated state: ${difference ?? 'resolution side effects'}` }],
          submission.resolution,
          commandIndex,
          'command',
        )
        return false
      }
      this.lastResolution = initial
      this.lastTick = initial.queue.tick
      return false
    }
    if (beforeInventory[command.booster] <= 0) {
      this.recordViolations(
        [{ invariant: 'booster-inventory-consumption', message: `booster ${command.booster} was accepted with inventory ${beforeInventory[command.booster]}` }],
        submission.resolution,
        commandIndex,
        'command',
      )
      return false
    }
    const nextInventory = spendBooster(beforeInventory, command.booster)
    const inventoryOk = (Object.keys(beforeInventory) as (keyof BoosterInventory)[]).every(booster =>
      booster === command.booster
        ? nextInventory[booster] === beforeInventory[booster] - 1
        : nextInventory[booster] === beforeInventory[booster],
    )
    if (!inventoryOk) {
      this.recordViolations(
        [{ invariant: 'booster-inventory-consumption', message: `booster ${command.booster} did not consume exactly one inventory item` }],
        submission.resolution,
        commandIndex,
        'command',
      )
      return false
    }

    let state = submission.resolution
    const presentation = state.presentation.events.slice(initial.presentation.events.length)
    const transitioned = this.checkTransitionAndState(initial, state, presentation, [], [], commandIndex)
    if (!transitioned) return false

    if (state.game.status === 'playing' && (state.queue.pending.length > 0 || state.moving.size > 0 || state.settling.size > 0)) {
      const turn: TurnContext = {
        kind: 'booster',
        beforeGame,
        commandIndex,
        startTick: initial.queue.tick,
        startNextSequence: initial.queue.nextSequence,
        steps: 1,
      }
      state = this.advanceTurn(state, turn)
      if (this.failure) return false
    } else if (state.game.status !== 'failed' && state.queue.pending.length === 0 && state.moving.size === 0 && state.settling.size === 0) {
      const finalViolations = checkResolutionState(state, {
        level: this.level,
        seenIds: this.seenIds,
        maxPendingEvents: this.limits.maxPendingEvents,
      })
      if (finalViolations.length) {
        this.recordViolations(finalViolations, state, commandIndex)
        return false
      }
    }

    const effectViolation = this.checkBoosterEffect(command, beforeGame, state, submission.resolution.presentation.events)
    if (effectViolation) {
      this.recordViolations([effectViolation], state, commandIndex)
      return false
    }
    this.game = state.game
    this.inventory = nextInventory
    this.lastResolution = state
    this.lastTick = state.queue.tick
    return true
  }

  private checkBoosterEffect(command: BoosterCommand, beforeGame: Game, state: Resolution, submissionEvents: readonly PresentationEvent[]): InvariantViolation | null {
    const after = state.game
    if (!submissionEvents.some(event => event.kind === 'booster' && event.booster === command.booster)) {
      return { invariant: 'booster-effect', message: `accepted booster ${command.booster} emitted no booster presentation event` }
    }
    if (command.booster === 'extraMoves') {
      if (after.moves !== beforeGame.moves + EXTRA_MOVES) {
        return { invariant: 'booster-effect', message: `extraMoves changed moves from ${beforeGame.moves} to ${after.moves}, expected +${EXTRA_MOVES}` }
      }
      const fields = ['board', 'jelly', 'frosting', 'chocolate', 'overlay', 'seed', 'itemRng', 'nextId', 'remaining', 'score', 'result', 'shuffles', 'status', 'lastSwap'] as const
      for (const field of fields) {
        if (canonicalJson(beforeGame[field]) !== canonicalJson(after[field])) {
          return { invariant: 'booster-effect', message: `extraMoves mutated gameplay resource ${field}` }
        }
      }
      return null
    }
    if (command.booster === 'shuffle') {
      const beforeIds = new Map<number, (typeof beforeGame.board)[number]>()
      for (const occupant of beforeGame.board) if (occupant) beforeIds.set(occupant.id, occupant)
      const afterIds = new Map<number, (typeof after.board)[number]>()
      for (const occupant of after.board) if (occupant) afterIds.set(occupant.id, occupant)
      if (beforeIds.size !== afterIds.size) return { invariant: 'booster-effect', message: 'accepted shuffle changed occupant count' }
      for (const [id, occupant] of beforeIds) {
        const moved = afterIds.get(id)
        if (!moved || canonicalJson(moved) !== canonicalJson(occupant)) {
          return { invariant: 'booster-effect', message: `accepted shuffle did not preserve occupant ${id}` }
        }
      }
      for (let cell = 0; cell < beforeGame.board.length; cell++) {
        const occupant = beforeGame.board[cell]
        const eligible = !!occupant && isCandy(occupant) && !isTemporaryWrapped(occupant) && !occupant.special && !occupant.licorice && (beforeGame.overlay[cell] ?? 0) === 0
        if (!eligible && canonicalJson(beforeGame.board[cell]) !== canonicalJson(after.board[cell])) {
          return { invariant: 'booster-effect', message: `accepted shuffle moved locked or special occupant at cell ${cell}` }
        }
      }
      const fields = ['jelly', 'frosting', 'chocolate', 'overlay', 'itemRng', 'nextId', 'moves', 'remaining', 'score', 'result', 'shuffles', 'status', 'lastSwap'] as const
      for (const field of fields) {
        if (canonicalJson(beforeGame[field]) !== canonicalJson(after[field])) {
          return { invariant: 'booster-effect', message: `accepted shuffle mutated gameplay resource ${field}` }
        }
      }
      let visibleChange = false
      for (let cell = 0; cell < beforeGame.board.length; cell++) {
        const beforeOccupant = beforeGame.board[cell]
        const afterOccupant = after.board[cell]
        const signature = (occupant: typeof beforeOccupant): string => {
          if (!occupant) return 'empty'
          if (isIngredient(occupant)) return `ingredient:${occupant.ingredient}`
          if (occupant.special) return `special:${occupant.special}:${occupant.color}`
          if (occupant.licorice) return `licorice:${occupant.color}`
          if (occupant.temporary) return `temporary:${occupant.color}`
          return `normal:${occupant.color}`
        }
        if (signature(beforeOccupant) !== signature(afterOccupant)) {
          visibleChange = true
          break
        }
      }
      if (!visibleChange) return { invariant: 'booster-effect', message: 'accepted shuffle produced no visible board change' }
      const shuffleGeometry = geometryOfTopology(after.level.topology)
      if (groups(after.board, shuffleGeometry.columns, shuffleGeometry.rows).length > 0) return { invariant: 'booster-effect', message: 'accepted shuffle left an initial match' }
      if (!hasLegalSwap(after)) return { invariant: 'booster-effect', message: 'accepted shuffle left no legal command' }
      return null
    }
    const target = command.target
    if (beforeGame.board[target.index]?.id !== target.id) {
      return { invariant: 'booster-effect', message: `accepted hammer target ${target.id} at ${target.index} was not present before the turn` }
    }
    const overlay = beforeGame.overlay[target.index] ?? 0
    const stillPresent = after.board.some(occupant => occupant?.id === target.id)
    if (overlay === 0 && stillPresent) {
      return { invariant: 'booster-effect', message: `accepted hammer failed to remove unprotected target ${target.id}` }
    }
    if (overlay > 0 && !stillPresent) {
      return { invariant: 'booster-effect', message: `accepted hammer removed overlay-protected target ${target.id}` }
    }
    if (after.status === 'won') {
      if (after.result?.movesRemaining !== beforeGame.moves) {
        return { invariant: 'booster-effect', message: `accepted hammer win reported ${String(after.result?.movesRemaining)} moves remaining, expected ${beforeGame.moves}` }
      }
    } else if (after.status !== 'failed' && after.moves !== beforeGame.moves) {
      return { invariant: 'booster-effect', message: `accepted hammer changed moves from ${beforeGame.moves} to ${after.moves}` }
    }
    return null
  }

  /** Apply a batch of commands (used by replay/reproduction) and return this session. */
  applyCommands(moves: readonly ReplayMove[]): VerifiedSession {
    for (const move of moves) {
      if (this.failure) break
      this.applyCommand(move)
    }
    return this
  }

  digest(): string {
    return gameStateDigest(this.game, this.inventory)
  }

  gameSnapshot(): GameStateSnapshot {
    return snapshotFromGame(this.game)
  }

  settledViolations(): InvariantViolation[] {
    return checkSettledGame(this.game, this.level)
  }

  structureViolations(): InvariantViolation[] {
    return checkGameStructure(this.game, this.level, { seenIds: this.seenIds })
  }
}
