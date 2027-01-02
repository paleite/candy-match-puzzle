import { type Causes, mergeCauses, recordDamage } from './causality'
import type { Board, Color, TemporaryWrappedRequest } from './core'
import { chooseCreationAnchor } from './creation-anchor'
import { inFlightIds, matchableBoard } from './eligibility'
import { schedule } from './event-queue'
import { type CreationPresentationEvent, executeEffects } from './execute-effects'
import { idleDeadlineTick, idleSamples } from './lifecycle'
import {
  addPendingOwner,
  type DeferredMatch,
  type MatchContext,
  type MatchOwner,
  mergeOwnerLists,
  reconcileContext,
} from './match-context'
import { type MatchObservation, type MatchObservationReason } from './match-eligibility'
import { matchGateCells } from './match-gate'
import { startWave, storeWave } from './match-wave'
import { hudPresentation } from './presentation'
import {
  emitPresentation,
  type MatchRequest,
  matchSwapExemptions,
  refreshBoardIdleCache,
  resetIdleLifecycle,
  type Resolution,
  scheduleMatchWakeup,
  synchronizeLifecycle,
} from './resolution'
import { awardScore, scorePoints } from './scoring'
import { matchDamageEffect } from './special-effects'
import { creationSpecial, groups, type MatchGroup, type Special } from './specials'
import { ensureStabilityTick, insertTemporaryWrapped } from './temporary-wrapped'
import { projectTransport } from './transport'

type ReadyCreation = Readonly<{ anchor: number; occupantId: number; color: Color; special: Special }>
type ReadyPlan = Readonly<{ pattern: MatchGroup; causes: Causes; creation?: ReadyCreation }>
/** Explicit match-resolution outputs for callers that must not inspect presentation events. */
export type MatchResolutionMetadata = {
  /** Occupant IDs reconfigured in place by match-created specials this pass. */
  readonly createdOccupantIds: Set<number>
  /** Occupant IDs whose idle lifecycle was reset/reconfigured this pass. */
  readonly reconfiguredLifecycleIds: Set<number>
}
type PatternData = Readonly<{
  pattern: MatchGroup
  memberIds: readonly number[]
  gateCells: readonly number[]
  gateMemberIds: readonly number[]
  causes: Causes
  owners: readonly MatchOwner[]
  deferred: boolean
}>
type GateDecision = Readonly<{
  eligible: boolean
  swapExempt: boolean
  boardAllIdle: boolean
  gateActive: boolean
  gateCells: readonly number[]
  gateMemberIds: readonly number[]
  missingGateCells: readonly number[]
}>

function registerRequestOwner(state: Resolution, request: MatchRequest): Resolution {
  const causes = request.causes ?? []
  if (!causes.length) return state
  const owned = addPendingOwner(state.matchContext, causes)
  return { ...state, matchContext: owned.context }
}

function patternMemberIds(board: Board, pattern: MatchGroup): number[] {
  const ids: number[] = []
  for (const index of pattern.cells) {
    const occupant = board[index]
    if (occupant) ids.push(occupant.id)
  }
  return ids
}

function patternCauses(state: Resolution, pattern: MatchGroup): Causes {
  return mergeCauses(...pattern.cells.map(index => state.cellCauses.get(index) ?? []))
}

function relevantOwners(owners: readonly MatchOwner[], causes: Causes): readonly MatchOwner[] {
  const causeSet = new Set(causes)
  const result: MatchOwner[] = []
  for (const owner of owners) {
    const relevant = owner.causes.filter(cause => causeSet.has(cause))
    if (relevant.length) result.push({ id: owner.id, causes: relevant })
  }
  return result
}

function pendingArrivals(state: Resolution): Readonly<{ occupantId: number; tick: number }>[] {
  return state.queue.pending.flatMap(event => event.payload.kind === 'arrival'
    ? [{ occupantId: event.payload.occupantId, tick: event.tick }]
    : [])
}

function patternChangedByProjection(projected: Board, pattern: MatchGroup, memberIds: readonly number[], columns: number, rows: number): boolean {
  const positionsById = new Map<number, number>()
  for (const [index, occupant] of projected.entries()) if (occupant) positionsById.set(occupant.id, index)
  const positions: number[] = []
  for (const memberId of memberIds) {
    const position = positionsById.get(memberId)
    if (position === undefined) return true
    positions.push(position)
  }
  positions.sort((first, second) => first - second)
  if (positions.length !== pattern.cells.length) return true
  for (const [offset, cell] of pattern.cells.entries()) if (positions[offset] !== cell) return true
  const projectedGroups = groups(projected, columns, rows)
  // Native records can share member cells across the claimed bitmap. Only the
  // group covering this formation's exact member positions can confirm it.
  const matching = projectedGroups.filter(group =>
    group.cells.length === positions.length && positions.every(position => group.cells.includes(position)),
  )
  if (matching.length !== 1) return true
  const projectedGroup = matching[0]!
  return projectedGroup.special !== pattern.special || projectedGroup.pattern !== pattern.pattern
}

function nextArrivalTick(state: Resolution): number | undefined {
  let tick = Number.POSITIVE_INFINITY
  for (const event of state.queue.pending) {
    if (event.payload.kind !== 'arrival' || !state.moving.has(event.payload.occupantId)) continue
    if (event.tick < tick) tick = event.tick
  }
  return Number.isFinite(tick) ? Math.max(state.queue.tick, tick) : undefined
}

function matchGateDecision(
  state: Resolution,
  pattern: MatchGroup,
  request: MatchRequest,
  formationCauses: Causes,
  board: Board,
  claimed: ReadonlySet<number>,
  columns: number,
  rows: number,
): GateDecision {
  const boardAllIdle = state.boardAllIdle
  const gateActive = !boardAllIdle
  const gateCells = matchGateCells(pattern, columns, { board, claimed, expanded: true }, rows)
  if (!gateCells.length) {
    // Native gate bypasses records whose +0x40 span is empty.
    return { eligible: true, swapExempt: false, boardAllIdle, gateActive, gateCells, gateMemberIds: [], missingGateCells: [] }
  }
  if (!gateActive) {
    // Native gate setup passes x7=0 when the cached CBoard+0x48 all-idle flag
    // is set: records resolve without age filtering.
    return { eligible: true, swapExempt: false, boardAllIdle, gateActive, gateCells, gateMemberIds: [], missingGateCells: [] }
  }
  const causeSet = new Set(formationCauses)
  const swapExempt = matchSwapExemptions(request).some(exemption =>
    (exemption.causes.length === 0 || exemption.causes.some(cause => causeSet.has(cause))) &&
    (gateCells.includes(exemption.swapCells[0]) || gateCells.includes(exemption.swapCells[1])),
  )
  const inFlight = inFlightIds(state.moving, state.settling)
  const threshold = state.matchEligibility.threshold
  const gateMemberIds: number[] = []
  const missingGateCells: number[] = []
  let insufficient = false
  for (const cell of gateCells) {
    const occupant = state.game.board[cell]
    if (!occupant) {
      missingGateCells.push(cell)
      continue
    }
    gateMemberIds.push(occupant.id)
    if (!swapExempt && idleSamples(state.lifecycle, occupant.id, state.queue.tick, inFlight) < threshold) {
      insufficient = true
    }
  }
  return {
    eligible: swapExempt || (missingGateCells.length === 0 && !insufficient),
    swapExempt,
    boardAllIdle,
    gateActive,
    gateCells,
    gateMemberIds,
    missingGateCells,
  }
}

function observeMatch(
  state: Resolution,
  pattern: MatchGroup,
  memberIds: readonly number[],
  projectionChanged: boolean,
  age: GateDecision,
): MatchObservation {
  const reasons: MatchObservationReason[] = []
  if (projectionChanged) reasons.push('projection-change')
  if (!age.eligible) {
    if (age.missingGateCells.length) reasons.push('missing-gate-member')
    else if (!age.swapExempt) reasons.push('insufficient-samples')
  }
  return {
    tick: state.queue.tick,
    cells: [...pattern.cells],
    gateCells: [...age.gateCells],
    memberIds: [...memberIds],
    projectionChanged,
    ageEligible: age.eligible,
    swapExempt: age.swapExempt,
    boardAllIdle: age.boardAllIdle,
    gateActive: age.gateActive,
    reasons,
  }
}

function deferredLivenessIds(record: DeferredMatch): readonly number[] {
  if (!record.gateMemberIds?.length) return record.memberIds
  return [...new Set([...record.memberIds, ...record.gateMemberIds])]
}

function nextAgeDeadlineTick(state: Resolution): number | undefined {
  if (state.matchEligibility.mode !== 'age-gate' || state.boardAllIdle) return undefined
  const threshold = state.matchEligibility.threshold
  const inFlight = inFlightIds(state.moving, state.settling)
  let wake: number | undefined
  for (const record of state.matchContext.deferred.values()) {
    const livenessIds = deferredLivenessIds(record)
    if (!livenessIds.length || livenessIds.some(id => inFlight.has(id))) continue
    let latest = Number.NEGATIVE_INFINITY
    let hasFiniteDeadline = false
    let missing = false
    for (const id of livenessIds) {
      const deadline = idleDeadlineTick(state.lifecycle, id, threshold, inFlight)
      if (deadline === undefined) {
        missing = true
        break
      }
      if (Number.isFinite(deadline)) {
        hasFiniteDeadline = true
        latest = Math.max(latest, deadline)
      }
    }
    if (missing || !hasFiniteDeadline) continue
    const candidate = Math.max(state.queue.tick + 1, latest)
    wake = wake === undefined ? candidate : Math.min(wake, candidate)
  }
  return wake
}

function scheduleDeferredWakeup(state: Resolution): Resolution {
  if (!state.matchContext.deferred.size) return state
  const arrival = nextArrivalTick(state)
  if (state.matchEligibility.mode !== 'age-gate') {
    return scheduleMatchWakeup(state, arrival ?? state.queue.tick + 1)
  }
  if (state.boardAllIdle) {
    // The refreshed cache disables age filtering on the next pass, so wake on
    // the next logical pass rather than waiting for idle ages to mature.
    return scheduleMatchWakeup(state, state.queue.tick + 1)
  }
  const ageDeadline = nextAgeDeadlineTick(state)
  const candidates = [arrival, ageDeadline].filter((tick): tick is number => tick !== undefined)
  const earliest = candidates.length ? Math.min(...candidates) : state.queue.tick + 1
  // Age-gate deferrals must not retry in the same tick and spin the queue.
  return scheduleMatchWakeup(state, Math.max(state.queue.tick + 1, earliest))
}

function reconcileNoPatterns(state: Resolution, excludedIds: ReadonlySet<number>): Resolution {
  const positions = new Set<number>()
  for (const occupant of state.game.board) if (occupant) positions.add(occupant.id)
  const deferred = new Map<number, DeferredMatch>()
  for (const [id, record] of state.matchContext.deferred) {
    const livenessIds = deferredLivenessIds(record)
    if (livenessIds.every(memberId => positions.has(memberId)) && livenessIds.some(memberId => excludedIds.has(memberId))) deferred.set(id, record)
  }
  let next = { ...state, matchContext: reconcileContext(state.matchContext, deferred, state.matchContext.nextDeferredId) }
  next = refreshBoardIdleCache(next)
  return scheduleDeferredWakeup(next)
}

function executeReadyPlans(
  state: Resolution,
  ready: readonly PatternData[],
  settled: Board,
  suppressedActivationIds?: ReadonlySet<number>,
): Readonly<{ state: Resolution; createdIds: ReadonlySet<number>; reconfiguredIds: ReadonlySet<number> }> {
  let rng = state.game.itemRng
  const reserved = new Set<number>()
  const plans: ReadyPlan[] = []
  for (const data of ready) {
    let creation: ReadyCreation | undefined
    const special = creationSpecial(data.pattern, state.game.lastSwap)
    if (special) {
      const selection = chooseCreationAnchor(data.pattern, settled, state.game.overlay, state.game.lastSwap, reserved, rng)
      rng = selection.rng
      if (selection.index !== undefined) {
        const anchor = selection.index
        reserved.add(anchor)
        const occupant = settled[anchor]!
        creation = { anchor, occupantId: occupant.id, color: occupant.color, special }
      }
    }
    plans.push({ pattern: data.pattern, causes: data.causes, ...(creation ? { creation } : {}) })
  }
  state = { ...state, game: { ...state.game, itemRng: rng } }
  const started = startWave(state, 'match')
  let wave = started.wave
  let next = started.state
  const activeCreations = new Map<number, ReadyCreation>()
  for (const plan of plans) if (plan.creation) activeCreations.set(plan.creation.anchor, plan.creation)
  const temporaryRequests: TemporaryWrappedRequest[] = []
  for (const plan of plans) {
    const creation = plan.creation
    if (creation && next.game.board[creation.anchor]?.id !== creation.occupantId) activeCreations.delete(creation.anchor)
    const damage = executeEffects(next.game, [matchDamageEffect(next.game, plan.pattern.cells)], wave, suppressedActivationIds)
    wave = damage.wave
    for (const request of damage.temporaryWrapped) temporaryRequests.push({ ...request, causes: plan.causes })
    const recorded = recordDamage(next, damage.game, plan.causes)
    const moving = new Set([...next.moving].filter(id => !damage.removedIds.has(id)))
    const settling = new Set([...next.settling].filter(id => !damage.removedIds.has(id)))
    // Native ConfigureBoardItem reconfigures the matched anchor in place. Its
    // stable occupant identity is not removed and re-created; suppress only the
    // anchor's transient removal event while keeping its damage/removal scoring.
    const maintainId = creation && activeCreations.has(creation.anchor) && damage.removedIds.has(creation.occupantId)
      ? creation.occupantId
      : undefined
    const damagePresentation = maintainId === undefined
      ? damage.presentation
      : damage.presentation.filter(event => !(event.kind === 'remove' && event.occupantId === maintainId))
    next = emitPresentation({ ...recorded, activeCauses: plan.causes, moving, settling }, ...damagePresentation)
    next = storeWave(next, wave)
  }
  const board = [...next.game.board]
  const cellCauses = new Map(next.cellCauses)
  const creationEvents: CreationPresentationEvent[] = []
  let createdPoints = 0
  for (const plan of plans) {
    const creation = plan.creation
    if (!creation || !activeCreations.has(creation.anchor)) continue
    if (board[creation.anchor] !== null) continue
    // Native SpawnNewItemFromDestructionPlan reconfigures the anchor CBoardItem
    // in place (ConfigureBoardItem -> item reset); occupant identity survives.
    board[creation.anchor] = { id: creation.occupantId, color: creation.color, special: creation.special }
    cellCauses.set(creation.anchor, plan.causes)
    creationEvents.push({ kind: 'creation', anchor: creation.anchor, occupantId: creation.occupantId, color: creation.color, special: creation.special })
    createdPoints += scorePoints.specialCreation[creation.special]
  }
  const game = awardScore({ ...next.game, board }, createdPoints)
  let placed = emitPresentation({ ...next, game, cellCauses }, ...creationEvents, ...(creationEvents.length ? [hudPresentation(game)] : []))
  if (temporaryRequests.length) placed = insertTemporaryWrapped(placed, temporaryRequests)
  placed = ensureStabilityTick(placed)
  if (creationEvents.length) {
    // ConfigureBoardItem resets the item's idle accumulator (+0x140) to zero.
    placed = resetIdleLifecycle(placed, creationEvents.map(event => event.occupantId))
  }
  const queue = schedule(placed.queue, placed.queue.tick, 'transport', { kind: 'transport' })
  const createdIds = new Set(creationEvents.map(event => event.occupantId))
  // Match creation reconfigures the anchor occupant in place (resetIdleLifecycle).
  // Any future in-place conversion in ready execution must add its IDs here too.
  const reconfiguredIds = new Set(createdIds)
  return { state: { ...placed, queue }, createdIds, reconfiguredIds }
}

export function resolveMatches(
  state: Resolution,
  request: MatchRequest = {},
  suppressedActivationIds?: ReadonlySet<number>,
  metadata?: MatchResolutionMetadata,
): Resolution {
  const requestCauses = request.causes ?? []
  state = synchronizeLifecycle(state)
  state = registerRequestOwner(state, request)
  const mode = state.matchEligibility.mode
  if (mode !== 'age-gate' && state.settling.size > 0) return state
  const excludedIds = inFlightIds(state.moving, state.settling)
  // Native record construction excludes falling items (states 1/2/3) but
  // includes landed state-0 items regardless of their idle age. Mask only
  // in-flight occupants here; age-gate handles young settled members at the
  // whole-record level after grouping.
  const columns = state.game.level.topology.columns
  const rows = state.game.level.topology.rows
  const executionBoard = matchableBoard(state.game).map(occupant => occupant && !excludedIds.has(occupant.id) ? occupant : null)
  const patterns = groups(executionBoard, columns, rows)
  if (!patterns.length) return reconcileNoPatterns(state, excludedIds)

  const projected = state.moving.size > 0
    ? projectTransport(state.game, state.moving, pendingArrivals(state), state.queue.tick).board
    : state.game.board
  const previousDeferred = [...state.matchContext.deferred.values()]
  const observations: MatchObservation[] = []
  const claimed = new Set<number>()
  const data = patterns.map((pattern): PatternData => {
    const memberIds = patternMemberIds(executionBoard, pattern)
    const localCauses = patternCauses(state, pattern)
    // Request causes attach only to formations they can have caused: by
    // overlapping cell causality, or to otherwise uncaused formations. A
    // coalesced request must not make every pending formation inherit every
    // command cause and coordinate exemption.
    const relevantRequestCauses = requestCauses.length === 0
      ? []
      : localCauses.length === 0
        ? requestCauses
        : requestCauses.filter(cause => localCauses.includes(cause))
    const cellCauses = mergeCauses(localCauses, relevantRequestCauses)
    const memberSet = new Set(memberIds)
    const intersecting = previousDeferred.filter(record => record.memberIds.some(id => memberSet.has(id)))
    const owners = mergeOwnerLists(
      ...intersecting.map(record => record.owners),
      relevantOwners(state.matchContext.pendingOwners, cellCauses),
    )
    const causes = mergeCauses(cellCauses, ...owners.map(owner => owner.causes))
    const projectionChanged = patternChangedByProjection(projected, pattern, memberIds, columns, rows)
    const age: GateDecision = mode === 'baseline'
      ? { eligible: true, swapExempt: false, boardAllIdle: state.boardAllIdle, gateActive: false, gateCells: [], gateMemberIds: [], missingGateCells: [] }
      : matchGateDecision(state, pattern, request, causes, executionBoard, claimed, columns, rows)
    if (mode !== 'baseline') observations.push(observeMatch(state, pattern, memberIds, projectionChanged, age))
    const deferred = mode === 'age-gate' ? projectionChanged || !age.eligible : projectionChanged
    for (const cell of pattern.cells) claimed.add(cell)
    return {
      pattern,
      memberIds,
      gateCells: age.gateCells,
      gateMemberIds: age.gateMemberIds,
      causes,
      owners,
      deferred,
    }
  })

  const ready = data.filter(item => !item.deferred)
  const deferredData = data.filter(item => item.deferred)
  let next = state
  let createdIds: ReadonlySet<number> = new Set()
  let reconfiguredIds: ReadonlySet<number> = new Set()
  if (ready.length) {
    const executed = executeReadyPlans(state, ready, executionBoard, suppressedActivationIds)
    next = executed.state
    createdIds = executed.createdIds
    reconfiguredIds = executed.reconfiguredIds
  }
  if (metadata) {
    for (const id of createdIds) metadata.createdOccupantIds.add(id)
    for (const id of reconfiguredIds) metadata.reconfiguredLifecycleIds.add(id)
  }
  const finalPositions = new Set<number>()
  for (const occupant of next.game.board) if (occupant) finalPositions.add(occupant.id)
  const finalInFlight = inFlightIds(next.moving, next.settling)
  const consumedIds = new Set(data.flatMap(item => item.memberIds))
  const deferred = new Map<number, DeferredMatch>()
  let nextDeferredId = state.matchContext.nextDeferredId
  for (const record of previousDeferred) {
    const livenessIds = deferredLivenessIds(record)
    if (livenessIds.some(id => reconfiguredIds.has(id))) continue
    if (livenessIds.some(id => consumedIds.has(id))) continue
    if (!livenessIds.every(id => finalPositions.has(id))) continue
    if (!livenessIds.some(id => finalInFlight.has(id))) continue
    deferred.set(record.id, record)
  }
  for (const item of deferredData) {
    const livenessIds = [...new Set([...item.memberIds, ...item.gateMemberIds])]
    if (livenessIds.some(id => reconfiguredIds.has(id))) continue
    if (!livenessIds.every(id => finalPositions.has(id))) continue
    const record: DeferredMatch = {
      id: nextDeferredId++,
      memberIds: [...item.memberIds],
      ...(mode === 'age-gate' && item.gateMemberIds.length ? { gateMemberIds: [...item.gateMemberIds] } : {}),
      owners: item.owners,
    }
    deferred.set(record.id, record)
  }
  const context: MatchContext = reconcileContext(state.matchContext, deferred, nextDeferredId)
  next = { ...next, matchContext: context }
  next = synchronizeLifecycle(next)
  next = refreshBoardIdleCache(next)
  next = scheduleDeferredWakeup(next)
  if (observations.length) next = { ...next, matchObservations: [...next.matchObservations, ...observations] }
  return synchronizeLifecycle(next)
}
