import { type Causes, mergeCauses, recordDamage } from './causality'
import type { Board, Color } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { inFlightIds } from './eligibility'
import { schedule } from './event-queue'
import { type CreationPresentationEvent, executeEffects } from './execute-effects'
import {
  addPendingOwner,
  type DeferredMatch,
  type MatchContext,
  type MatchOwner,
  mergeOwnerLists,
  reconcileContext,
} from './match-context'
import { chooseCreationAnchor, startWave, storeWave } from './match-wave'
import { emitPresentation, type MatchRequest, type Resolution, scheduleMatchWakeup } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { matchDamageEffect } from './special-effects'
import { groups, type MatchGroup, type Special } from './specials'
import { projectTransport } from './transport'

type ReadyCreation = Readonly<{ id: number; anchor: number; occupantId: number; color: Color; special: Special }>
type ReadyPlan = Readonly<{ pattern: MatchGroup; causes: Causes; creation?: ReadyCreation }>
type PatternData = Readonly<{
  pattern: MatchGroup
  memberIds: readonly number[]
  causes: Causes
  owners: readonly MatchOwner[]
  deferred: boolean
}>

function registerRequestOwner(state: Resolution, request: MatchRequest): Resolution {
  const preferredIds = request.preferredOccupantIds !== undefined
    ? [...request.preferredOccupantIds]
    : (request.preferredAnchors ?? []).flatMap(index => {
      const occupant = state.game.board[index]
      return occupant ? [occupant.id] : []
    })
  const causes = request.causes ?? []
  if (!preferredIds.length && !causes.length) return state
  const owned = addPendingOwner(state.matchContext, preferredIds, causes)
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

function relevantOwners(
  owners: readonly MatchOwner[],
  memberIds: readonly number[],
  causes: Causes,
): readonly MatchOwner[] {
  const memberSet = new Set(memberIds)
  const causeSet = new Set(causes)
  const result: MatchOwner[] = []
  for (const owner of owners) {
    const preferredOccupantIds = owner.preferredOccupantIds.filter(id => memberSet.has(id))
    const causeRelevant = owner.causes.some(cause => causeSet.has(cause))
    if (!preferredOccupantIds.length && !causeRelevant) continue
    result.push({ id: owner.id, preferredOccupantIds, causes: [...owner.causes] })
  }
  return result
}

function pendingArrivals(state: Resolution): Readonly<{ occupantId: number; tick: number }>[] {
  return state.queue.pending.flatMap(event => event.payload.kind === 'arrival'
    ? [{ occupantId: event.payload.occupantId, tick: event.tick }]
    : [])
}

function patternChangedByProjection(projected: Board, pattern: MatchGroup, memberIds: readonly number[]): boolean {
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
  const projectedGroups = groups(projected, 8)
  const matching = projectedGroups.filter(group => positions.some(position => group.cells.includes(position)))
  if (matching.length !== 1) return true
  const projectedGroup = matching[0]!
  if (projectedGroup.cells.length !== positions.length) return true
  if (!positions.every(position => projectedGroup.cells.includes(position))) return true
  return projectedGroup.special !== pattern.special
}

function nextArrivalTick(state: Resolution): number {
  let tick = Number.POSITIVE_INFINITY
  for (const event of state.queue.pending) {
    if (event.payload.kind !== 'arrival' || !state.moving.has(event.payload.occupantId)) continue
    if (event.tick < tick) tick = event.tick
  }
  return Number.isFinite(tick) ? Math.max(state.queue.tick, tick) : state.queue.tick + 1
}

function scheduleDeferredWakeup(state: Resolution): Resolution {
  if (!state.matchContext.deferred.size) return state
  return scheduleMatchWakeup(state, nextArrivalTick(state))
}

function preferredIndices(settled: Board, owners: readonly MatchOwner[]): number[] {
  const indexById = new Map<number, number>()
  for (const [index, occupant] of settled.entries()) if (occupant) indexById.set(occupant.id, index)
  return owners.flatMap(owner => owner.preferredOccupantIds.flatMap(id => {
    const index = indexById.get(id)
    return index === undefined ? [] : [index]
  }))
}

function reconcileNoPatterns(state: Resolution, excludedIds: ReadonlySet<number>): Resolution {
  const positions = new Set<number>()
  for (const occupant of state.game.board) if (occupant) positions.add(occupant.id)
  const deferred = new Map<number, DeferredMatch>()
  for (const [id, record] of state.matchContext.deferred) {
    if (record.memberIds.every(memberId => positions.has(memberId)) && record.memberIds.some(memberId => excludedIds.has(memberId))) deferred.set(id, record)
  }
  const next = { ...state, matchContext: reconcileContext(state.matchContext, deferred, state.matchContext.nextDeferredId) }
  return scheduleDeferredWakeup(next)
}

function executeReadyPlans(
  state: Resolution,
  ready: readonly PatternData[],
  settled: Board,
): Resolution {
  let nextId = state.game.nextId
  const reserved = new Set<number>()
  const plans: ReadyPlan[] = []
  for (const data of ready) {
    let creation: ReadyCreation | undefined
    if (data.pattern.special) {
      const anchor = chooseCreationAnchor(data.pattern, preferredIndices(settled, data.owners), settled, state.game.overlay, reserved)
      if (anchor !== undefined) {
        reserved.add(anchor)
        const occupant = settled[anchor]!
        creation = { id: nextId++, anchor, occupantId: occupant.id, color: occupant.color, special: data.pattern.special }
      }
    }
    plans.push({ pattern: data.pattern, causes: data.causes, ...(creation ? { creation } : {}) })
  }
  const started = startWave(state, 'match', new Set(plans.flatMap(plan => plan.creation ? [plan.creation.id] : [])))
  let wave = started.wave
  let next = started.state
  const activeCreations = new Map<number, ReadyCreation>()
  for (const plan of plans) if (plan.creation) activeCreations.set(plan.creation.anchor, plan.creation)
  for (const plan of plans) {
    const creation = plan.creation
    if (creation && next.game.board[creation.anchor]?.id !== creation.occupantId) activeCreations.delete(creation.anchor)
    const damage = executeEffects(next.game, [matchDamageEffect(next.game, plan.pattern.cells)], wave)
    wave = damage.wave
    const recorded = recordDamage(next, damage.game, plan.causes)
    const moving = new Set([...next.moving].filter(id => !damage.removedIds.has(id)))
    const settling = new Set([...next.settling].filter(id => !damage.removedIds.has(id)))
    next = emitPresentation({ ...recorded, activeCauses: plan.causes, moving, settling }, ...damage.presentation)
    next = storeWave(next, wave)
    for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
  }
  const board = [...next.game.board]
  const cellCauses = new Map(next.cellCauses)
  const creationEvents: CreationPresentationEvent[] = []
  let createdPoints = 0
  for (const plan of plans) {
    const creation = plan.creation
    if (!creation || !activeCreations.has(creation.anchor)) continue
    if (board[creation.anchor] !== null) continue
    board[creation.anchor] = { id: creation.id, color: creation.color, special: creation.special }
    cellCauses.set(creation.anchor, plan.causes)
    creationEvents.push({ kind: 'creation', anchor: creation.anchor, occupantId: creation.id, color: creation.color, special: creation.special })
    createdPoints += scorePoints.specialCreation[creation.special]
  }
  const game = awardScore({ ...next.game, board, nextId }, createdPoints)
  const placed = emitPresentation({ ...next, game, cellCauses }, ...creationEvents)
  const queue = schedule(placed.queue, placed.queue.tick, 'transport', { kind: 'transport' })
  return { ...placed, queue }
}

export function resolveMatches(state: Resolution, request: MatchRequest = {}): Resolution {
  state = registerRequestOwner(state, request)
  if (state.settling.size > 0) return state
  const excludedIds = inFlightIds(state.moving, state.settling)
  const settled = state.game.board.map(occupant => occupant && !excludedIds.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return reconcileNoPatterns(state, excludedIds)

  const projected = state.moving.size > 0
    ? projectTransport(state.game, state.moving, pendingArrivals(state), state.queue.tick).board
    : state.game.board
  const previousDeferred = [...state.matchContext.deferred.values()]
  const data = patterns.map((pattern): PatternData => {
    const memberIds = patternMemberIds(settled, pattern)
    const cellCauses = patternCauses(state, pattern)
    const memberSet = new Set(memberIds)
    const intersecting = previousDeferred.filter(record => record.memberIds.some(id => memberSet.has(id)))
    const owners = relevantOwners(
      mergeOwnerLists(...intersecting.map(record => record.owners), state.matchContext.pendingOwners),
      memberIds,
      cellCauses,
    )
    const causes = mergeCauses(cellCauses, ...owners.map(owner => owner.causes))
    return { pattern, memberIds, causes, owners, deferred: patternChangedByProjection(projected, pattern, memberIds) }
  })

  const ready = data.filter(item => !item.deferred)
  const deferredData = data.filter(item => item.deferred)
  let next = ready.length ? executeReadyPlans(state, ready, settled) : state
  const finalPositions = new Set<number>()
  for (const occupant of next.game.board) if (occupant) finalPositions.add(occupant.id)
  const finalInFlight = inFlightIds(next.moving, next.settling)
  const consumedIds = new Set(data.flatMap(item => item.memberIds))
  const deferred = new Map<number, DeferredMatch>()
  let nextDeferredId = state.matchContext.nextDeferredId
  for (const record of previousDeferred) {
    if (record.memberIds.some(id => consumedIds.has(id))) continue
    if (!record.memberIds.every(id => finalPositions.has(id))) continue
    if (!record.memberIds.some(id => finalInFlight.has(id))) continue
    deferred.set(record.id, record)
  }
  for (const item of deferredData) {
    if (!item.memberIds.every(id => finalPositions.has(id))) continue
    const record: DeferredMatch = { id: nextDeferredId++, memberIds: [...item.memberIds], owners: item.owners }
    deferred.set(record.id, record)
  }
  const context: MatchContext = reconcileContext(state.matchContext, deferred, nextDeferredId)
  next = { ...next, matchContext: context }
  next = scheduleDeferredWakeup(next)
  return next
}
