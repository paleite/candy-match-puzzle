import { nextRandom } from './random'
import type { Game } from './core'
import { applyDamage } from './damage'
import { fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type Effect = { cells: readonly number[]; suppressActivation?: ReadonlySet<number> }
export function executeEffects(initial: Game, initialEffects: readonly Effect[]) {
  let game = initial
  const pending = [...initialEffects]
  const activated = new Set<number>()
  const removedIds = new Set<number>()
  let chocolateRemoved = false
  const delayed: { occupantId: number; radius: number }[] = []
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (cursor >= 4096) return { game: { ...game, status: 'failed' as const }, removedIds, chocolateRemoved, delayed }
    const effect = pending[cursor]!
    const retained = new Map<number, NonNullable<Game['board'][number]>>()
    for (const index of new Set(effect.cells)) {
      const occupant = game.board[index]
      if (!occupant?.special || game.overlay[index] || activated.has(occupant.id) || effect.suppressActivation?.has(occupant.id)) continue
      activated.add(occupant.id)
      const special: Special = occupant.special
      if (special === 'fish') {
        const candidates = fishCandidates(game, new Set(effect.cells))
        if (candidates.length) {
          const [random, seed] = nextRandom(game.seed)
          game = { ...game, seed }
          pending.push({ cells: [candidates[Math.floor(random * candidates.length)]!] })
        }
      } else {
        const color = special === 'bomb' ? game.level.weights.map((_, colorIndex) => (['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const)[colorIndex]!).reduce((best, candidate) => game.board.filter(item => item && !item.licorice && item.special !== 'bomb' && item.color === candidate).length > game.board.filter(item => item && !item.licorice && item.special !== 'bomb' && item.color === best).length ? candidate : best) : undefined
        pending.push({ cells: specialCells(game, index, special, color).filter(cell => cell !== index) })
        if (special === 'wrapped') {
          retained.set(index, { id: occupant.id, color: occupant.color, armed: true })
          delayed.push({ occupantId: occupant.id, radius: 1 })
        }
      }
    }
    const result = applyDamage(game, [effect.cells.filter(index => !retained.has(index))])
    game = { ...result.game, board: result.game.board.map((occupant, index) => retained.get(index) ?? occupant) }
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)) }
}
