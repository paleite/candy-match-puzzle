import { mergeCauses, recordDamage } from './causality'
import type { Board, Candy } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { chooseCreationAnchor, startWave, storeWave } from './match-wave'
import { emitPresentation, type MatchRequest, type Resolution } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { matchDamageEffect } from './special-effects'
import { groups, type MatchGroup } from './specials'
import { futureTransportCells } from './transport'

type DeferredMatch = Readonly<{ pattern: MatchGroup; tick: number }>

function normalizeRequest(request: MatchRequest): MatchRequest {
  return {
    ...(request.preferredAnchors ? { preferredAnchors: request.preferredAnchors } : {}),
    ...(request.preferredOccupantIds ? { preferredOccupantIds: request.preferredOccupantIds } : {}),
    ...(request.causes ? { causes: request.causes } : {}),
  }
}

function preferredOccupantIds(settled: Board, request: MatchRequest): number[] {
  if (request.preferredOccupantIds !== undefined) return [...request.preferredOccupantIds]
  const ids: number[] = []
  for (const anchor of request.preferredAnchors ?? []) {
    const occupant = settled[anchor]
    if (occupant) ids.push(occupant.id)
  }
  return ids
}

function preferredIndices(settled: Board, ids: readonly number[]): number[] {
  if (!ids.length) return []
  const indexById = new Map<number, number>()
  for (const [index, occupant] of settled.entries()) if (occupant) indexById.set(occupant.id, index)
  return ids.flatMap(id => {
    const index = indexById.get(id)
    return index === undefined ? [] : [index]
  })
}

function patternAffectedByLanding(settled: Board, pattern: MatchGroup, mover: Candy, landing: number): boolean {
  const originalIds = new Set<number>()
  for (const index of pattern.cells) {
    const occupant = settled[index]
    if (occupant) originalIds.add(occupant.id)
  }
  if (originalIds.size !== pattern.cells.length) return true
  const candidate = [...settled]
  candidate[landing] = mover
  const merged = groups(candidate, 8).find(group => group.cells.some(index => {
    const occupant = candidate[index]
    return occupant !== null && occupant !== undefined && originalIds.has(occupant.id)
  }))
  if (!merged || !pattern.cells.every(index => merged.cells.includes(index))) return true
  return merged.cells.length !== pattern.cells.length || merged.special !== pattern.special
}

function pendingArrivalTick(state: Resolution, settled: Board, pattern: MatchGroup): number | undefined {
  const color = settled[pattern.cells[0] ?? -1]?.color
  if (!color) return undefined
  let earliest: number | undefined
  for (const event of state.queue.pending) {
    if (event.payload.kind !== 'arrival') continue
    const { occupantId, destination } = event.payload
    if (!state.moving.has(occupantId)) continue
    const occupant = state.game.board[destination]
    if (!occupant || occupant.id !== occupantId || occupant.armed || occupant.licorice || occupant.special === 'bomb' || occupant.color !== color) continue
    let relevant = false
    for (const landing of futureTransportCells(state.game, destination)) {
      if (patternAffectedByLanding(settled, pattern, occupant, landing)) {
        relevant = true
        break
      }
    }
    if (relevant) earliest = earliest === undefined ? event.tick : Math.min(earliest, event.tick)
  }
  return earliest
}

function retryRequest(
  state: Resolution,
  settled: Board,
  deferred: readonly DeferredMatch[],
  preferredIds: readonly number[],
  request: MatchRequest,
): MatchRequest {
  const deferredIds = new Set<number>()
  for (const { pattern } of deferred) {
    for (const index of pattern.cells) {
      const occupant = settled[index]
      if (occupant) deferredIds.add(occupant.id)
    }
  }
  const relevantPreferred = preferredIds.filter(id => deferredIds.has(id))
  const causes = mergeCauses(
    request.causes ?? [],
    ...deferred.flatMap(({ pattern }) => pattern.cells.map(index => state.cellCauses.get(index) ?? [])),
  )
  return {
    ...(relevantPreferred.length ? { preferredOccupantIds: relevantPreferred } : {}),
    ...(causes.length ? { causes } : {}),
  }
}

export function resolveMatches(state: Resolution, request: MatchRequest = {}): Resolution {
  const normalized = normalizeRequest(request)
  const effectiveRequest: MatchRequest = { ...(state.pendingMatch ?? {}), ...normalized }
  if (state.settling.size) return Object.keys(effectiveRequest).length ? { ...state, pendingMatch: effectiveRequest } : state
  const settled = state.game.board.map(occupant => occupant && !state.moving.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return { ...state, pendingMatch: undefined }
  const preferredIds = preferredOccupantIds(settled, effectiveRequest)
  const ready: MatchGroup[] = []
  const deferred: DeferredMatch[] = []
  for (const pattern of patterns) {
    const tick = pendingArrivalTick(state, settled, pattern)
    if (tick === undefined) ready.push(pattern)
    else deferred.push({ pattern, tick })
  }
  if (!ready.length) {
    const retry = retryRequest(state, settled, deferred, preferredIds, effectiveRequest)
    const tick = Math.max(state.queue.tick, Math.min(...deferred.map(item => item.tick)))
    return { ...state, pendingMatch: retry, queue: schedule(state.queue, tick, 'match', { kind: 'match', ...retry }) }
  }

  const indices = preferredIndices(settled, preferredIds)
  const creations = new Map<number, Candy>()
  const reserved = new Set<number>()
  let nextId = state.game.nextId
  for (const pattern of ready) {
    if (!pattern.special) continue
    const anchor = chooseCreationAnchor(pattern, indices, settled, state.game.overlay, reserved)
    if (anchor === undefined) continue
    reserved.add(anchor)
    creations.set(anchor, { id: nextId++, color: settled[anchor]!.color, special: pattern.special })
  }
  const started = startWave(state, 'match', new Set([...creations.values()].map(creation => creation.id)))
  let wave = started.wave
  let next = started.state
  for (const pattern of ready) {
    const causes = mergeCauses(...pattern.cells.map(index => state.cellCauses.get(index) ?? []))
    const damage = executeEffects(next.game, [matchDamageEffect(next.game, pattern.cells)], wave)
    wave = damage.wave
    const recorded = recordDamage(next, damage.game, causes)
    const moving = new Set([...next.moving].filter(id => !damage.removedIds.has(id)))
    next = emitPresentation({ ...recorded, activeCauses: causes, moving }, ...damage.presentation)
    next = storeWave(next, wave)
    for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
  }
  const board = next.game.board.map((occupant, index) => occupant ?? creations.get(index) ?? null)
  const cellCauses = new Map(next.cellCauses)
  let createdPoints = 0
  for (const [index, creation] of creations) {
    if (board[index]?.id !== creation.id) continue
    const pattern = ready.find(candidate => candidate.cells.includes(index))!
    cellCauses.set(index, mergeCauses(...pattern.cells.map(cell => state.cellCauses.get(cell) ?? [])))
    if (creation.special) createdPoints += scorePoints.specialCreation[creation.special]
  }
  const queue = schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' })
  const game = awardScore({ ...next.game, board, nextId }, createdPoints)
  if (!deferred.length) return { ...next, cellCauses, game, queue, pendingMatch: undefined }
  const retry = retryRequest(state, settled, deferred, preferredIds, effectiveRequest)
  const tick = Math.max(queue.tick, Math.min(...deferred.map(item => item.tick)))
  return { ...next, cellCauses, game, pendingMatch: retry, queue: schedule(queue, tick, 'match', { kind: 'match', ...retry }) }
}
