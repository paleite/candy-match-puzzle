import { recordDamage } from './causality'
import { planCombination } from './combinations'
import type { Game } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { areaCells } from './effects'
import { inFlightIds } from './eligibility'
import { schedule } from './event-queue'
import { type DamagePresentationEvent, type Effect, executeEffects } from './execute-effects'
import type { SwapCommand } from './interaction'
import { addPendingOwner } from './match-context'
import { resolveMatches } from './match-resolution'
import { startWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution, scheduleMatchWakeup } from './resolution'
import { awardScore, scorePoints } from './scoring'
import { specialCells } from './special-effects'
import { eligibleGroups } from './specials'

/** Called only after identity and eligibility validation. */
export function acceptCommand(state: Resolution, command: SwapCommand): Resolution {
  const first = command.first.index, second = command.second.index
  const board = [...state.game.board]
  const left = board[first]!, right = board[second]!
  board[first] = right
  board[second] = left
  let game: Game = { ...state.game, board, moves: state.game.moves - 1 }
  const matchGroups = eligibleGroups(game.board, inFlightIds(state.moving, state.settling), 8)
  const preferredOccupantIds = [left.id, right.id].filter(id => game.board.some(occupant => occupant?.id === id))
  const effects: Effect[] = []
  const delayed: { occupantId: number; radius: number }[] = []
  const firstWrappedEvents: DamagePresentationEvent[] = []
  let bombEvent: DamagePresentationEvent | undefined
  if (first !== second && left.special && right.special) {
    const plan = planCombination(game, first, second)
    const suppressed = new Set([left.id, right.id])
    const retained = new Set(plan.delayed.map(effect => effect.occupantId))
    const conversions = new Map(plan.conversions.map(conversion => [conversion.occupantId, conversion.special]))
    const converted = { ...game, board: board.map(occupant => occupant && retained.has(occupant.id) ? { id: occupant.id, color: occupant.color, armed: true as const } : occupant && conversions.has(occupant.id) ? { id: occupant.id, color: occupant.color, special: conversions.get(occupant.id) } : occupant) }
    const conversionPoints = plan.conversions.reduce((total, conversion) => total + scorePoints.specialCreation[conversion.special], 0)
    game = awardScore(converted, conversionPoints + scorePoints.specialActivation[left.special] + scorePoints.specialActivation[right.special])
    const retainedCells = new Set(game.board.flatMap((occupant, index) => occupant && (retained.has(occupant.id) || conversions.has(occupant.id)) ? [index] : []))
    for (const cells of plan.footprints) effects.push({ cells: cells.filter(index => !retainedCells.has(index)), suppressActivation: suppressed })
    for (const [index, occupant] of game.board.entries()) if (occupant && conversions.has(occupant.id)) effects.push({ cells: [index] })
    const reservations = new Set<number>()
    for (const special of plan.fish) effects.push({ fish: true, special, excluded: new Set([first, second]), reservations })
    delayed.push(...plan.delayed)
    for (const effect of plan.delayed) {
      const anchor = game.board.findIndex(occupant => occupant?.id === effect.occupantId)
      if (anchor < 0 || !game.board[anchor]?.armed) continue
      const targetCells = areaCells(8, anchor, effect.radius).filter(index => game.level.topology.playable[index])
      firstWrappedEvents.push({ kind: 'special', special: 'wrapped', anchor, occupantId: effect.occupantId, phase: 'first', targetCells })
    }
  } else if (left.special || right.special) {
    const anchor = left.special ? second : first
    const special = game.board[anchor]!.special
    const partner = left.special ? right : left
    if (special === 'bomb' && first !== second && !partner.licorice) {
      game = awardScore(game, scorePoints.specialActivation.bomb)
      const targetCells = specialCells(game, anchor, 'bomb', partner.color)
      bombEvent = { kind: 'special', special: 'bomb', anchor, targetColor: partner.color, targetCells }
      effects.push({ cells: targetCells, suppressActivation: new Set([game.board[anchor]!.id]) })
    } else if (special === 'fish' && !matchGroups.some(group => group.cells.includes(anchor))) {
      effects.push({ cells: [anchor] })
    }
  }
  const cellCauses = new Map(state.cellCauses)
  cellCauses.set(first, state.activeCauses)
  cellCauses.set(second, state.activeCauses)
  state = { ...state, game, cellCauses }
  if (!effects.length) return resolveMatches(state, { preferredAnchors: [second, first], preferredOccupantIds, causes: state.activeCauses })
  const started = startWave(state, 'command')
  const damage = executeEffects(game, effects, started.wave)
  const recorded = recordDamage(started.state, damage.game, started.state.activeCauses)
  const stored = storeWave(recorded, damage.wave)
  const moving = new Set([...stored.moving].filter(id => !damage.removedIds.has(id)))
  const settling = new Set([...stored.settling].filter(id => !damage.removedIds.has(id)))
  const owned = addPendingOwner(stored.matchContext, preferredOccupantIds, state.activeCauses)
  const presented = emitPresentation({ ...stored, matchContext: owned.context, moving, settling }, ...firstWrappedEvents, ...(bombEvent ? [bombEvent] : []), ...damage.presentation)
  let next: Resolution = scheduleMatchWakeup(presented, presented.queue.tick)
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of [...delayed, ...damage.delayed]) if (!damage.removedIds.has(effect.occupantId)) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, started.wave.id)
  return next
}
