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

function pendingArrivalCanAffect(
  state: Resolution,
  pattern: Readonly<{ cells: readonly number[] }>,
): number | undefined {
  const color = state.game.board[pattern.cells[0] ?? -1]?.color
  if (!color) return undefined
  let maxRow = -1
  let minColumn = 8
  let maxColumn = -1
  for (const index of pattern.cells) {
    const row = Math.floor(index / 8)
    const column = index % 8
    maxRow = Math.max(maxRow, row)
    minColumn = Math.min(minColumn, column)
    maxColumn = Math.max(maxColumn, column)
  }
  let earliest: number | undefined
  for (const event of state.queue.pending) {
    if (event.payload.kind !== 'arrival') continue
    const { occupantId, destination } = event.payload
    if (!state.moving.has(occupantId)) continue
    const occupant = state.game.board[destination]
    if (!occupant || occupant.id !== occupantId || occupant.armed || occupant.licorice || occupant.special === 'bomb' || occupant.color !== color) continue
    const row = Math.floor(destination / 8)
    const column = destination % 8
    // A committed same-color arrival can extend, intersect or square a pattern
    // only when it is in the pattern's nearby columns and not already below it.
    if (row <= maxRow + 1 && column >= minColumn - 1 && column <= maxColumn + 1) {
      earliest = earliest === undefined ? event.tick : Math.min(earliest, event.tick)
    }
  }
  return earliest
}

export function resolveMatches(state: Resolution, preferredAnchors: readonly number[] = []): Resolution {
  if (state.settling.size) return state
  const settled = state.game.board.map(occupant => occupant && !state.moving.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return state
  let retryTick: number | undefined
  for (const pattern of patterns) {
    const pendingTick = pendingArrivalCanAffect(state, pattern)
    if (pendingTick !== undefined) retryTick = retryTick === undefined ? pendingTick + 1 : Math.min(retryTick, pendingTick + 1)
  }
  if (retryTick !== undefined) {
    return { ...state, queue: schedule(state.queue, Math.max(state.queue.tick, retryTick), 'match', { kind: 'match' }) }
  }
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
