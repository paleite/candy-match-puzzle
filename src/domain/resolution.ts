import { type Causes, mergeCauses } from './causality'
import type { Game } from './core'
import { inFlightIds } from './eligibility'
import { advance, emptyQueue, type EventQueue, schedule } from './event-queue'
import { bumpMetric } from './feature-state'
import { createSwapDescriptor, isFailedSwapAttempt, type SwapCommand, validateCommand } from './interaction'
import {
  decodeIdleSamples,
  encodeIdleSamples,
  type IdleSinceMap,
  initializeLifecycle,
  reconcileLifecycle,
  resetIdleSamples,
  type StoredIdleSamples,
} from './lifecycle'
import { emptyMatchContext, type MatchContext } from './match-context'
import {
  type MatchEligibilityConfig,
  type MatchObservation,
  normalizeMatchEligibility,
} from './match-eligibility'
import { emptyWaveState, type WaveState } from './match-wave'
import { appendPresentation, emptyPresentationLog, hudPresentation, type PresentationLog, type PresentationPayload } from './presentation'
import { finalizeAttempt } from './scoring'
import { applyTransport, planTransport } from './transport'

/**
 * Pass-local coordinate exemption associated with the causes of the command
 * that supplied the swap. Preserved independently when match requests coalesce
 * so a pending formation cannot inherit an unrelated command's exemption.
 */
export type MatchSwapExemption = Readonly<{
  causes: Causes
  swapCells: readonly [number, number]
}>
export type MatchRequest = Readonly<{
  causes?: Causes
  swapCells?: readonly [number, number]
  swapExemptions?: readonly MatchSwapExemption[]
}>
export type ResolutionEvent =
  | { kind: 'input'; command: SwapCommand }
  | { kind: 'arrival'; occupantId: number; destination: number }
  | { kind: 'match'; request?: MatchRequest }
  | { kind: 'transport' }
  | { kind: 'terminal' }
  | { kind: 'stability' }
export type SugarCrushState = Readonly<{
  phase: 'intro' | 'moves' | 'specials' | 'post'
  movesBeforeBonus: number
  conversionsLeft: number
  movesAwarded: number
}>
export type StabilityState = Readonly<{ previousReasonableStable: boolean }>
export type Resolution = Readonly<{
  game: Game
  moving: ReadonlySet<number>
  settling: ReadonlySet<number>
  queue: EventQueue<ResolutionEvent>
  chocolateCommands: readonly (boolean | null)[]
  cellCauses: ReadonlyMap<number, Causes>
  activeCauses: Causes
  matchContext: MatchContext
  matchEligibility: MatchEligibilityConfig
  lifecycle: IdleSinceMap
  /**
   * Cached native CBoard+0x48 all-idle flag read at the start of a match pass
   * and refreshed at the end of the pass. True disables age filtering.
   */
  boardAllIdle: boolean
  matchObservations: readonly MatchObservation[]
  presentation: PresentationLog
  wave: WaveState
  stability: StabilityState
  sugarCrush: SugarCrushState | null
}>
/**
 * Explicit shadow-mode diagnostic state threaded across turns. Shadow
 * resolutions never write experimental fields into the authoritative `Game`;
 * callers continue a multi-turn comparison by passing the session extracted
 * from the previous resolution into `createResolution`.
 */
export type ShadowDiagnosticSession = Readonly<{
  matchEligibility: Readonly<{ mode: 'shadow'; threshold: number }>
  lifecycle: StoredIdleSamples
  boardAllIdle: boolean
  observations: readonly MatchObservation[]
}>
export type ResolutionOptions = Readonly<{
  matchEligibility?: MatchEligibilityConfig
  shadowSession?: ShadowDiagnosticSession
}>
function withoutExperimentalFields(game: Game): Game {
  if (game.matchEligibility === undefined && game.lifecycle === undefined && game.boardAllIdle === undefined) return game
  const stripped: Game = { ...game }
  delete stripped.matchEligibility
  delete stripped.lifecycle
  delete stripped.boardAllIdle
  return stripped
}
export function createResolution(game: Game, options: ResolutionOptions = {}): Resolution {
  const session = options.shadowSession
  if (session) {
    const sessionConfig = normalizeMatchEligibility(session.matchEligibility)
    if (sessionConfig.mode !== 'shadow') throw new Error('Shadow diagnostic session must use shadow mode')
    if (options.matchEligibility) {
      const requested = normalizeMatchEligibility(options.matchEligibility)
      if (requested.mode !== sessionConfig.mode || requested.threshold !== sessionConfig.threshold) {
        throw new Error('Conflicting match eligibility and shadow diagnostic session configuration')
      }
    }
  }
  const matchEligibility = normalizeMatchEligibility(options.matchEligibility ?? session?.matchEligibility ?? game.matchEligibility)
  const empty = new Set<number>()
  const lifecycle = matchEligibility.mode === 'baseline'
    ? new Map<number, number>()
    : session
      ? reconcileLifecycle(decodeIdleSamples(session.lifecycle), game.board, empty, empty, 0)
      : game.lifecycle
        ? reconcileLifecycle(decodeIdleSamples(game.lifecycle), game.board, empty, empty, 0)
        : initializeLifecycle(game.board)
  // Native CBoard starts with +0x48 = 0 (active) and never refreshes it during
  // board setup. Age-gated resolutions inherit the persisted cache, defaulting
  // to active on the first pass; a shadow diagnostic session carries its own
  // cache and otherwise starts active.
  const boardAllIdle = matchEligibility.mode === 'baseline'
    ? false
    : session
      ? session.boardAllIdle
      : game.boardAllIdle ?? false
  const stripped = withoutExperimentalFields(game)
  // Shadow mode is read-only diagnostics: it must not persist experimental
  // fields onto the authoritative game returned from resolution.
  const seededGame = matchEligibility.mode === 'baseline'
    ? stripped
    : matchEligibility.mode === 'age-gate'
      ? { ...stripped, matchEligibility, lifecycle: encodeIdleSamples(lifecycle, game.board, empty, empty, 0), boardAllIdle }
      : stripped
  return { game: seededGame, moving: new Set(), settling: new Set(), queue: emptyQueue<ResolutionEvent>(), chocolateCommands: [], cellCauses: new Map(), activeCauses: [], matchContext: emptyMatchContext(), matchEligibility, lifecycle, boardAllIdle, matchObservations: session ? [...session.observations] : [], presentation: emptyPresentationLog(), wave: emptyWaveState(), stability: { previousReasonableStable: false }, sugarCrush: null }
}
/** Reconcile occupant lifecycle state after a board/event transition. */
export function synchronizeLifecycle(
  state: Resolution,
  landedIds: Iterable<number> = [],
): Resolution {
  if (state.matchEligibility.mode === 'baseline') return state
  const lifecycle = reconcileLifecycle(state.lifecycle, state.game.board, state.moving, state.settling, state.queue.tick, landedIds)
  const synchronized: Resolution = { ...state, lifecycle }
  if (state.matchEligibility.mode !== 'age-gate') return synchronized
  const game: Game = {
    ...state.game,
    matchEligibility: state.matchEligibility,
    lifecycle: encodeIdleSamples(lifecycle, state.game.board, state.moving, state.settling, state.queue.tick),
  }
  return { ...synchronized, game }
}
/**
 * Clear idle credit after converting a live occupant's type in place. Native
 * ChangeItemType -> ConfigureBoardItem resets +0x140 to zero; the resident
 * occupant ID survives, so lifecycle must be reset explicitly.
 */
export function resetIdleLifecycle(
  state: Resolution,
  occupantIds: Iterable<number>,
): Resolution {
  if (state.matchEligibility.mode === 'baseline') return state
  const requested = new Set(occupantIds)
  if (!requested.size) return state
  const live = new Set<number>()
  for (const occupant of state.game.board) if (occupant) live.add(occupant.id)
  const reset = new Set<number>()
  for (const id of requested) if (live.has(id)) reset.add(id)
  if (!reset.size) return state
  const lifecycle = resetIdleSamples(state.lifecycle, reset, state.queue.tick)
  return synchronizeLifecycle({ ...state, lifecycle })
}

/**
 * Native CBoard+0x60 recomputes CBoard+0x48 at the end of a resolution pass
 * (after spawner transfer) by checking item states {1,2,3,4,6,7,9}. The
 * project has no persistent removal/animation item states, so in-flight
 * moving/settling occupants, pending arrival/transport work and any transport
 * event scheduled by an applied match stand in for that active set. The
 * cached value is refreshed only after a pass, never read live by the gate.
 */
export function refreshBoardIdleCache(state: Resolution): Resolution {
  const mode = state.matchEligibility.mode
  if (mode === 'baseline') return state
  const active = state.moving.size > 0 || state.settling.size > 0 || state.queue.pending.some(event =>
    event.payload.kind === 'transport' ||
    (event.payload.kind === 'arrival' && state.moving.has(event.payload.occupantId)),
  )
  const boardAllIdle = !active
  if (state.boardAllIdle === boardAllIdle && (mode !== 'age-gate' || state.game.boardAllIdle === boardAllIdle)) return state
  if (mode !== 'age-gate') return { ...state, boardAllIdle }
  return { ...state, boardAllIdle, game: { ...state.game, boardAllIdle } }
}

/**
 * Snapshot the diagnostic state of a shadow-mode resolution so the next
 * resolution can continue the same session across turns.
 */
export function shadowDiagnosticSession(state: Resolution): ShadowDiagnosticSession {
  if (state.matchEligibility.mode !== 'shadow') throw new Error('Shadow diagnostic session requires a shadow-mode resolution')
  return {
    matchEligibility: { mode: 'shadow', threshold: state.matchEligibility.threshold },
    lifecycle: encodeIdleSamples(state.lifecycle, state.game.board, state.moving, state.settling, state.queue.tick),
    boardAllIdle: state.boardAllIdle,
    observations: [...state.matchObservations],
  }
}

function sameCauses(left: Causes, right: Causes): boolean {
  return left.length === right.length && left.every((cause, index) => cause === right[index])
}

function normalizeSwapExemptions(entries: readonly MatchSwapExemption[]): readonly MatchSwapExemption[] {
  const normalized: MatchSwapExemption[] = []
  for (const entry of entries) {
    const causes = mergeCauses(entry.causes)
    const first = entry.swapCells[0]
    const second = entry.swapCells[1]
    if (normalized.some(existing =>
      sameCauses(existing.causes, causes) && existing.swapCells[0] === first && existing.swapCells[1] === second)) continue
    normalized.push({ causes, swapCells: [first, second] })
  }
  return normalized.sort((left, right) => {
    const length = Math.min(left.causes.length, right.causes.length)
    for (let index = 0; index < length; index++) {
      const difference = left.causes[index]! - right.causes[index]!
      if (difference) return difference
    }
    return left.causes.length - right.causes.length ||
      left.swapCells[0] - right.swapCells[0] ||
      left.swapCells[1] - right.swapCells[1]
  })
}

/** Coordinate exemptions carried by a request, each scoped to its command causes. */
export function matchSwapExemptions(request: MatchRequest | undefined): readonly MatchSwapExemption[] {
  if (!request) return []
  const entries: MatchSwapExemption[] = [...(request.swapExemptions ?? [])]
  if (request.swapCells) entries.push({ causes: request.causes ?? [], swapCells: request.swapCells })
  return normalizeSwapExemptions(entries)
}

function buildMatchRequest(causes: Causes, swapExemptions: readonly MatchSwapExemption[]): MatchRequest | undefined {
  const normalizedCauses = mergeCauses(causes)
  const exemptions = normalizeSwapExemptions(swapExemptions)
  if (!normalizedCauses.length && !exemptions.length) return undefined
  if (exemptions.length === 1 && sameCauses(exemptions[0]!.causes, normalizedCauses)) {
    return {
      ...(normalizedCauses.length ? { causes: normalizedCauses } : {}),
      swapCells: exemptions[0]!.swapCells,
    }
  }
  return {
    ...(normalizedCauses.length ? { causes: normalizedCauses } : {}),
    ...(exemptions.length ? { swapExemptions: exemptions } : {}),
  }
}

function mergeMatchRequests(left: MatchRequest | undefined, right: MatchRequest | undefined): MatchRequest | undefined {
  const causes = mergeCauses(left?.causes ?? [], right?.causes ?? [])
  const exemptions = [...matchSwapExemptions(left), ...matchSwapExemptions(right)]
  return buildMatchRequest(causes, exemptions)
}

function sameMatchRequest(left: MatchRequest | undefined, right: MatchRequest | undefined): boolean {
  if (left === right) return true
  if (!sameCauses(mergeCauses(left?.causes ?? []), mergeCauses(right?.causes ?? []))) return false
  const leftExemptions = matchSwapExemptions(left)
  const rightExemptions = matchSwapExemptions(right)
  if (leftExemptions.length !== rightExemptions.length) return false
  return leftExemptions.every((entry, index) => {
    const other = rightExemptions[index]!
    return sameCauses(entry.causes, other.causes) &&
      entry.swapCells[0] === other.swapCells[0] &&
      entry.swapCells[1] === other.swapCells[1]
  })
}

/** Keep at most one pending match wakeup at the earliest required tick. */
export function scheduleMatchWakeup(state: Resolution, tick: number, request?: MatchRequest): Resolution {
  const requested = Math.max(state.queue.tick, tick)
  const matches = state.queue.pending.filter(event => event.payload.kind === 'match')
  const earliest = matches[0]
  if (earliest && earliest.tick <= requested) {
    if (!request && matches.length === 1) return state
    let merged = earliest.payload.kind === 'match' ? earliest.payload.request : undefined
    for (const event of matches.slice(1)) {
      if (event.payload.kind === 'match') merged = mergeMatchRequests(merged, event.payload.request)
    }
    merged = mergeMatchRequests(merged, request)
    const earliestRequest = earliest.payload.kind === 'match' ? earliest.payload.request : undefined
    const pending = state.queue.pending
      .filter(event => event === earliest || event.payload.kind !== 'match')
      .map(event => event === earliest && !sameMatchRequest(earliestRequest, merged)
        ? { ...event, payload: { kind: 'match' as const, ...(merged ? { request: merged } : {}) } }
        : event)
    return { ...state, queue: { ...state.queue, pending } }
  }
  let effectiveRequest = request
  for (const event of matches) {
    if (event.payload.kind === 'match') effectiveRequest = mergeMatchRequests(effectiveRequest, event.payload.request)
  }
  const remaining = matches.length ? state.queue.pending.filter(event => event.payload.kind !== 'match') : state.queue.pending
  const payload: ResolutionEvent = { kind: 'match', ...(effectiveRequest ? { request: effectiveRequest } : {}) }
  const queue = schedule({ ...state.queue, pending: remaining }, requested, 'match', payload)
  return { ...state, queue }
}
export function enqueueCommand(state: Resolution, command: SwapCommand): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick, 'input', { kind: 'input', command }) }
}
export function emitPresentation(state: Resolution, ...payloads: readonly PresentationPayload[]): Resolution {
  if (!payloads.length) return state
  return { ...state, presentation: appendPresentation(state.presentation, state.queue.tick, payloads) }
}
/** Hooks must resolve only the current phase, never a complete turn. */
export type ResolutionRules = {
  accept: (state: Resolution, command: SwapCommand) => Resolution
  match: (state: Resolution, request?: MatchRequest) => Resolution
  spawn: (state: Resolution) => Resolution
  complete: (state: Resolution) => Resolution
  terminal: (state: Resolution) => Resolution
  stability: (state: Resolution) => Resolution
}
export function advanceResolution(initial: Resolution, tick: number, rules: ResolutionRules): Resolution {
  const result = advance(initial, initial.queue, tick, (previous, queue, event) => {
    let state: Resolution = { ...previous, queue, activeCauses: [] }
    const payload = event.payload
    switch (payload.kind) {
      case 'input': {
        const inFlight = inFlightIds(state.moving, state.settling)
        const { columns, rows } = state.game.level.topology
        const accepted = validateCommand(state.game, inFlight, payload.command, columns, rows)
        if (state.game.status === 'playing' && payload.command.first.index !== payload.command.second.index && state.game.board[payload.command.first.index]?.id === payload.command.first.id && state.game.board[payload.command.second.index]?.id === payload.command.second.id) state = emitPresentation(state, { kind: 'swap', command: payload.command, accepted })
        if (accepted) {
          state = rules.accept({ ...state, chocolateCommands: [...state.chocolateCommands, false], activeCauses: [state.chocolateCommands.length] }, payload.command)
          state = emitPresentation(state, hudPresentation(state.game))
        } else if (isFailedSwapAttempt(state.game, inFlight, payload.command, columns, rows)) state = { ...state, game: { ...state.game, lastSwap: createSwapDescriptor(payload.command, true, columns) } }
        break
      }
      case 'arrival': {
        if (!state.moving.has(payload.occupantId)) break
        const moving = new Set(state.moving)
        moving.delete(payload.occupantId)
        const settling = new Set(state.settling)
        settling.add(payload.occupantId)
        state = { ...state, moving, settling }
        state = { ...state, queue: schedule(state.queue, event.tick, 'transport', { kind: 'transport' }) }
        break
      }
      case 'match': state = rules.match(state, payload.request); break
      case 'transport': {
        const hadArrivals = state.settling.size > 0
        const landing = new Set(state.settling)
        const transfers = planTransport(state.game, state.moving)
        const moving = new Set(state.moving)
        const cellCauses = new Map(state.cellCauses)
        let pending = state.queue
        for (const transfer of transfers) {
          moving.add(transfer.occupantId)
          const vacancyCauses = cellCauses.get(transfer.destination) ?? []
          const occupantCauses = cellCauses.get(transfer.source) ?? []
          cellCauses.set(transfer.source, vacancyCauses)
          cellCauses.set(transfer.destination, mergeCauses(occupantCauses, vacancyCauses))
          pending = schedule(pending, event.tick + 1, 'arrival', { kind: 'arrival', occupantId: transfer.occupantId, destination: transfer.destination })
        }
        if (transfers.length) state = emitPresentation(state, ...transfers.map(transfer => ({ kind: 'move' as const, occupantId: transfer.occupantId, from: transfer.source, to: transfer.destination, reason: 'transport' as const })))
        const portalTransfers = transfers.filter(transfer => transfer.portal !== undefined)
        let features = state.game.features
        if (portalTransfers.length) {
          const portals = features.portals.map((portal, index) => {
            const uses = portalTransfers.filter(transfer => transfer.portal === index).length
            return uses ? { ...portal, uses: portal.uses + uses } : portal
          })
          features = { ...features, portals, metrics: bumpMetric(features.metrics, 'portalsUsed', portalTransfers.length) }
        }
        state = rules.spawn({ ...state, cellCauses, moving, settling: new Set(), queue: pending, game: { ...state.game, board: applyTransport(state.game.board, transfers), features } })
        state = synchronizeLifecycle(state, landing)
        if (hadArrivals) state = scheduleMatchWakeup(state, event.tick)
        break
      }
      case 'terminal':
        if (!state.moving.size && !state.queue.pending.length && !state.matchContext.deferred.size) state = rules.terminal(state)
        break
      case 'stability': state = rules.stability(state); break
    }
    state = synchronizeLifecycle(state)
    if (payload.kind !== 'terminal' && !state.queue.pending.some(item => item.tick === event.tick && item.phase !== 'input' && item.phase !== 'terminal')) state = rules.complete(state)
    state = synchronizeLifecycle(state)
    if (payload.kind !== 'terminal' && !state.moving.size && !state.queue.pending.length && !state.matchContext.deferred.size) {
      state = { ...state, queue: schedule(state.queue, event.tick, 'terminal', { kind: 'terminal' }) }
    }
    // Native CBoard refreshes +0x48 once per resolution pass, after spawner
    // transfer. In the event model refresh at the logical tick boundary so
    // same-tick match passes still read the previous pass's cached value.
    if (!state.queue.pending.some(item => item.tick === event.tick)) state = refreshBoardIdleCache(state)
    return { state, queue: state.queue }
  })
  if (!result.exhausted) return { ...result.state, queue: result.queue }
  const failed = finalizeAttempt(result.state.game, 'failed')
  const failedState = emitPresentation({ ...result.state, game: failed }, hudPresentation(failed))
  return { ...failedState, queue: result.queue, game: failed }
}
