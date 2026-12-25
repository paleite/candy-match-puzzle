import { recordDamage } from './causality'
import type { Resolution } from './resolution'
import type { SwapCommand } from './interaction'
import { planCombination } from './combinations'
import { executeEffects, type Effect } from './execute-effects'
import { fishCandidates, specialCells } from './special-effects'
import { nextRandom } from './random'
import { scheduleWrappedEffect } from './delayed-effects'
import { resolveMatches } from './match-resolution'
import { schedule } from './event-queue'

/** Called only after identity and eligibility validation. */
export function acceptCommand(state: Resolution, command: SwapCommand): Resolution {
  const first = command.first.index, second = command.second.index
  const board = [...state.game.board]
  const left = board[first]!, right = board[second]!
  board[first] = right
  board[second] = left
  let game = { ...state.game, board, moves: state.game.moves - 1 }
  const effects: Effect[] = []
  const delayed: { occupantId: number; radius: number }[] = []
  if (first !== second && left.special && right.special) {
    const plan = planCombination(game, first, second)
    const suppressed = new Set([left.id, right.id])
    const retained = new Set(plan.delayed.map(effect => effect.occupantId))
    const conversions = new Map(plan.conversions.map(conversion => [conversion.occupantId, conversion.special]))
    game = { ...game, board: board.map(occupant => occupant && retained.has(occupant.id) ? { id: occupant.id, color: occupant.color, armed: true as const } : occupant && conversions.has(occupant.id) ? { id: occupant.id, color: occupant.color, special: conversions.get(occupant.id) } : occupant) }
    const retainedCells = new Set(game.board.flatMap((occupant, index) => occupant && retained.has(occupant.id) ? [index] : []))
    for (const cells of plan.footprints) effects.push({ cells: cells.filter(index => !retainedCells.has(index)), suppressActivation: suppressed })
    for (const [index, occupant] of game.board.entries()) if (occupant && conversions.has(occupant.id)) effects.push({ cells: [index] })
    const excluded = new Set([first, second])
    for (const special of plan.fish) {
      const candidates = fishCandidates(game, excluded)
      if (!candidates.length) break
      const [value, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(value * candidates.length)]!
      excluded.add(target)
      effects.push({ cells: special && special !== 'fish' ? specialCells(game, target, special) : [target], suppressActivation: suppressed })
    }
    delayed.push(...plan.delayed)
  } else if (left.special || right.special) {
    const anchor = left.special ? second : first
    const special = game.board[anchor]!.special
    const partner = left.special ? right : left
    if (special === 'bomb' && first !== second && !partner.licorice) effects.push({ cells: specialCells(game, anchor, 'bomb', partner.color), suppressActivation: new Set([game.board[anchor]!.id]) })
    else effects.push({ cells: [anchor] })
  }
  const cellCauses = new Map(state.cellCauses)
  cellCauses.set(first, state.activeCauses)
  cellCauses.set(second, state.activeCauses)
  state = { ...state, game, cellCauses }
  if (!effects.length) return resolveMatches(state, [second, first])
  const damage = executeEffects(game, effects)
  let next: Resolution = { ...recordDamage(state, damage.game, state.activeCauses), moving: new Set([...state.moving].filter(id => !damage.removedIds.has(id))), queue: schedule(state.queue, state.queue.tick, 'match', { kind: 'match' }) }
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of [...delayed, ...damage.delayed]) if (!damage.removedIds.has(effect.occupantId)) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1)
  return next
}
