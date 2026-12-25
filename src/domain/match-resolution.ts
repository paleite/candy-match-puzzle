import { mergeCauses, recordDamage } from './causality'
import { groups } from './specials'
import { matchDamageCells } from './special-effects'
import { executeEffects } from './execute-effects'
import { schedule } from './event-queue'
import { scheduleWrappedEffect } from './delayed-effects'
import type { Resolution } from './resolution'
import type { Candy } from './core'

export function resolveMatches(state: Resolution, preferredAnchors: readonly number[] = []): Resolution {
  const settled = state.game.board.map(occupant => occupant && !state.moving.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return state
  const creations = new Map<number, Candy>()
  let nextId = state.game.nextId
  for (const pattern of patterns) {
    if (!pattern.special) continue
    const anchor = [...preferredAnchors, ...pattern.intersections, ...pattern.cells].find(index => pattern.cells.includes(index) && settled[index] && !settled[index]?.special && !state.game.overlay[index])
    if (anchor !== undefined) creations.set(anchor, { id: nextId++, color: settled[anchor]!.color, special: pattern.special })
  }
  let next: Resolution = state
  for (const pattern of patterns) {
    const causes = mergeCauses(...pattern.cells.map(index => state.cellCauses.get(index) ?? []))
    const damage = executeEffects(next.game, [{ cells: matchDamageCells(next.game, pattern.cells) }])
    next = { ...recordDamage(next, damage.game, causes), activeCauses: causes, presentation: [...next.presentation, ...damage.presentation], moving: new Set([...next.moving].filter(id => !damage.removedIds.has(id))) }
    for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1)
  }
  const board = next.game.board.map((occupant, index) => occupant ?? creations.get(index) ?? null)
  const cellCauses = new Map(next.cellCauses)
  for (const [index, creation] of creations) {
    if (board[index]?.id !== creation.id) continue
    const pattern = patterns.find(candidate => candidate.cells.includes(index))!
    cellCauses.set(index, mergeCauses(...pattern.cells.map(cell => state.cellCauses.get(cell) ?? [])))
  }
  return { ...next, cellCauses, game: { ...next.game, board, nextId }, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
}
