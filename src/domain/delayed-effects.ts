import { recordDamage } from './causality'
import { areaCells } from './effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import type { Resolution } from './resolution'

export function scheduleWrappedEffect(state: Resolution, occupantId: number, radius: number, delayTicks: number): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick + delayTicks, 'effect', { kind: 'effect', occupantId, radius, causes: state.activeCauses }) }
}

export function resolveWrappedEffect(state: Resolution, occupantId: number, radius: number): Resolution {
  const anchor = state.game.board.findIndex(occupant => occupant?.id === occupantId)
  if (anchor < 0 || !state.game.board[anchor]?.armed) return state
  if (state.moving.has(occupantId)) return scheduleWrappedEffect(state, occupantId, radius, 1)
  const game = { ...state.game, board: state.game.board.map(occupant => occupant?.id === occupantId ? { id: occupant.id, color: occupant.color } : occupant) }
  const damage = executeEffects(game, [{ cells: areaCells(8, anchor, radius).filter(index => state.game.level.topology.playable[index]) }])
  const moving = new Set([...state.moving].filter(id => !damage.removedIds.has(id)))
  let next: Resolution = { ...recordDamage(state, damage.game, state.activeCauses), presentation: [...state.presentation, { kind: 'special', special: 'wrapped', anchor }, ...damage.presentation], moving, queue: schedule(state.queue, state.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1)
  return next
}
