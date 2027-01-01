import { recordDamage } from './causality'
import type { Color, Game } from './core'
import { isTemporaryWrapped } from './eligibility'
import { schedule } from './event-queue'
import { type DamagePresentationEvent, executeEffects } from './execute-effects'
import { startWave, storeWave } from './match-wave'
import { hudPresentation } from './presentation'
import { emitPresentation, type MatchRequest, type Resolution, scheduleMatchWakeup } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { type BombTarget,bombTargets } from './special-effects'
import { ensureStabilityTick, insertTemporaryWrapped } from './temporary-wrapped'

export type ColorBombActivationPlan = Readonly<{
  anchor: number
  occupantId: number
  targetColor: Color
  targetIds: readonly number[]
}>

/**
 * Plan a single Color Bomb + regular swap at post-swap board state. Flash's
 * DPlan_Color.setup snapshots target-color occupants before match-created
 * specials are inserted, so creation survival follows from this snapshot and
 * match removal rather than a blanket protection set.
 */
export function planColorBombActivation(game: Game, anchor: number, targetColor: Color): ColorBombActivationPlan {
  const occupant = game.board[anchor]
  if (!occupant || occupant.special !== 'bomb') throw new RangeError('Color Bomb activation anchor must hold a Color Bomb')
  return {
    anchor,
    occupantId: occupant.id,
    targetColor,
    targetIds: bombTargets(game, targetColor).map(target => target.occupantId),
  }
}

/**
 * Resolve the activation snapshot against the board after match resolution.
 * Native match-created specials reuse the anchor occupant identity, so this
 * pass explicitly excludes IDs reconfigured by a match creation in the same
 * command; this preserves the Flash snapshot-exclusion precedence contract
 * without allocating a new identity.
 */
export function survivingColorBombTargets(
  game: Game,
  plan: ColorBombActivationPlan,
  excludedTargetIds: ReadonlySet<number> = new Set(),
): Readonly<{ bombCell: number | undefined; targets: readonly BombTarget[] }> {
  const positions = new Map<number, number>()
  for (const [index, occupant] of game.board.entries()) {
    if (occupant) positions.set(occupant.id, index)
  }
  const bombCell = positions.get(plan.occupantId)
  const targets: BombTarget[] = []
  for (const occupantId of plan.targetIds) {
    if (excludedTargetIds.has(occupantId)) continue
    const cell = positions.get(occupantId)
    if (cell === undefined || !game.level.topology.playable[cell]) continue
    const occupant = game.board[cell]
    if (!occupant || occupant.color !== plan.targetColor || isTemporaryWrapped(occupant) || occupant.licorice || occupant.special === 'bomb') continue
    targets.push({ cell, occupantId })
  }
  return { bombCell, targets }
}

/** Execute the deferred Color Bomb activation after match resolution. */
export function resolveColorBombActivation(
  state: Resolution,
  plan: ColorBombActivationPlan,
  matchRequest?: MatchRequest,
  excludedTargetIds?: ReadonlySet<number>,
): Resolution {
  const snapshot = survivingColorBombTargets(state.game, plan, excludedTargetIds)
  const anchor = snapshot.bombCell ?? plan.anchor
  const game = awardScore(state.game, scorePoints.specialActivation.bomb)
  const targetCells = snapshot.targets.map(target => target.cell)
  const bombEvent: DamagePresentationEvent = {
    kind: 'special',
    special: 'bomb',
    anchor,
    occupantId: plan.occupantId,
    targetColor: plan.targetColor,
    targetCells: [...new Set([anchor, ...targetCells])],
    targets: snapshot.targets,
  }
  const effectCells = [...new Set([...(snapshot.bombCell === undefined ? [] : [snapshot.bombCell]), ...targetCells])]
  if (!effectCells.length) {
    let next = emitPresentation({ ...state, game }, bombEvent, hudPresentation(game))
    next = scheduleMatchWakeup(next, next.queue.tick, matchRequest)
    next = ensureStabilityTick(next)
    return { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  }
  const source = { special: 'bomb' as const, anchor, occupantId: plan.occupantId }
  const started = startWave({ ...state, game }, 'command')
  const damage = executeEffects(started.state.game, [{ cells: effectCells, suppressActivation: new Set([plan.occupantId]), source }], started.wave)
  const recorded = recordDamage(started.state, damage.game, started.state.activeCauses)
  const stored = storeWave(recorded, damage.wave)
  const moving = new Set([...stored.moving].filter(id => !damage.removedIds.has(id)))
  const settling = new Set([...stored.settling].filter(id => !damage.removedIds.has(id)))
  const temporaryRequests = damage.temporaryWrapped.map(request => ({ ...request, causes: started.state.activeCauses }))
  let next: Resolution = emitPresentation({ ...stored, moving, settling }, bombEvent, ...damage.presentation)
  next = scheduleMatchWakeup(next, next.queue.tick, matchRequest)
  if (temporaryRequests.length) next = insertTemporaryWrapped(next, temporaryRequests, started.state.activeCauses)
  next = ensureStabilityTick(next)
  return { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
}
