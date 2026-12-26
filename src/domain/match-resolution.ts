import { mergeCauses, recordDamage } from './causality'
import type { Candy } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { chooseCreationAnchor, startWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { matchDamageEffect } from './special-effects'
import { groups } from './specials'

export function resolveMatches(state: Resolution, preferredAnchors: readonly number[] = []): Resolution {
  const settled = state.game.board.map(occupant => occupant && !state.moving.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return state
  const creations = new Map<number, Candy>()
  const reserved = new Set<number>()
  let nextId = state.game.nextId
  for (const pattern of patterns) {
    if (!pattern.special) continue
    const anchor = chooseCreationAnchor(pattern, preferredAnchors, settled, state.game.overlay, reserved)
    if (anchor === undefined) continue
    reserved.add(anchor)
    creations.set(anchor, { id: nextId++, color: settled[anchor]!.color, special: pattern.special })
  }
  const started = startWave(state, 'match', new Set([...creations.values()].map(creation => creation.id)))
  let wave = started.wave
  let next = started.state
  for (const pattern of patterns) {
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
    const pattern = patterns.find(candidate => candidate.cells.includes(index))!
    cellCauses.set(index, mergeCauses(...pattern.cells.map(cell => state.cellCauses.get(cell) ?? [])))
    if (creation.special) createdPoints += scorePoints.specialCreation[creation.special]
  }
  return { ...next, cellCauses, game: awardScore({ ...next.game, board, nextId }, createdPoints), queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
}
