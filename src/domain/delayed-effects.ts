import { recordDamage } from './causality'
import { areaCells } from './effects'
import { isInFlight } from './eligibility'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { activeWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution } from './resolution'
import { awardScore, scorePoints } from './scoring'

export function scheduleWrappedEffect(state: Resolution, occupantId: number, radius: number, delayTicks: number, waveId: number): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick + delayTicks, 'effect', { kind: 'effect', occupantId, radius, causes: state.activeCauses, waveId }) }
}

export function resolveWrappedEffect(state: Resolution, occupantId: number, radius: number): Resolution {
  const anchor = state.game.board.findIndex(occupant => occupant?.id === occupantId)
  if (anchor < 0 || !state.game.board[anchor]?.armed) return state
  const wave = activeWave(state)
  if (isInFlight(state.moving, state.settling, occupantId)) return scheduleWrappedEffect(state, occupantId, radius, 1, wave.id)
  const game = { ...state.game, board: state.game.board.map(occupant => occupant?.id === occupantId ? { id: occupant.id, color: occupant.color } : occupant) }
  const executed = executeEffects(game, [{ cells: areaCells(8, anchor, radius).filter(index => state.game.level.topology.playable[index]) }], wave)
  const scored = executed.removedIds.has(occupantId) ? awardScore(executed.game, scorePoints.specialRemoval - scorePoints.candyRemoval) : executed.game
  let next = recordDamage(state, scored, state.activeCauses)
  next = storeWave(next, executed.wave)
  const moving = new Set([...next.moving].filter(id => !executed.removedIds.has(id)))
  const settling = new Set([...next.settling].filter(id => !executed.removedIds.has(id)))
  const targetCells = areaCells(8, anchor, radius).filter(index => state.game.level.topology.playable[index])
  next = emitPresentation({ ...next, moving, settling }, { kind: 'special', special: 'wrapped', anchor, occupantId, phase: 'second', targetCells }, ...executed.presentation)
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of executed.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
  return next
}
