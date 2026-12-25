import { nextRandom } from './random'
import type { Game } from './core'
import { applyDamage } from './damage'
import { fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type DamagePresentationEvent = Readonly<{ kind: 'damage'; cells: readonly number[]; removedIds: readonly number[] }> | Readonly<{ kind: 'special'; special: Special; anchor: number; target?: number }>
export type Effect = { cells: readonly number[]; suppressActivation?: ReadonlySet<number> } | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number> }
export function executeEffects(initial: Game, initialEffects: readonly Effect[]) {
  let game = initial
  const presentation: DamagePresentationEvent[] = []
  const pending = [...initialEffects]
  const activated = new Set<number>()
  const removedIds = new Set<number>()
  let chocolateRemoved = false
  const delayed: { occupantId: number; radius: number }[] = []
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (cursor >= 4096) return { game: { ...game, status: 'failed' as const }, removedIds, chocolateRemoved, delayed, presentation }
    const queued = pending[cursor]!
    let effect: Extract<Effect, { cells: readonly number[] }>
    if ('fish' in queued) {
      const candidates = fishCandidates(game, new Set([...queued.excluded, ...(queued.reservations ?? [])]))
      if (!candidates.length) continue
      const [random, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(random * candidates.length)]!
      queued.reservations?.add(target)
      presentation.push({ kind: 'special', special: 'fish', anchor: [...queued.excluded][0] ?? target, target })
      const occupant = game.board[target]
      if (queued.special === 'wrapped' && occupant && !occupant.special && !occupant.licorice && !occupant.armed && !game.overlay[target]) {
        game = { ...game, board: game.board.map((item, index) => index === target ? { id: occupant.id, color: occupant.color, special: 'wrapped' as const } : item) }
        effect = { cells: [target] }
      } else {
        effect = { cells: queued.special && queued.special !== 'fish' ? specialCells(game, target, queued.special) : [target] }
      }
    } else effect = queued
    const retained = new Map<number, NonNullable<Game['board'][number]>>()
    for (const index of new Set(effect.cells)) {
      const occupant = game.board[index]
      if (!occupant?.special || game.overlay[index] || activated.has(occupant.id) || effect.suppressActivation?.has(occupant.id)) continue
      activated.add(occupant.id)
      const special: Special = occupant.special
      if (special !== 'fish') presentation.push({ kind: 'special', special, anchor: index })
      if (special === 'fish') {
        pending.push({ fish: true, excluded: new Set(effect.cells) })
      } else {
        const color = special === 'bomb' ? game.level.weights.map((_, colorIndex) => (['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const)[colorIndex]!).reduce((best, candidate) => game.board.filter(item => item && !item.armed && !item.licorice && item.special !== 'bomb' && item.color === candidate).length > game.board.filter(item => item && !item.armed && !item.licorice && item.special !== 'bomb' && item.color === best).length ? candidate : best) : undefined
        pending.push({ cells: specialCells(game, index, special, color).filter(cell => cell !== index) })
        if (special === 'wrapped') {
          retained.set(index, { id: occupant.id, color: occupant.color, armed: true })
          delayed.push({ occupantId: occupant.id, radius: 1 })
        }
      }
    }
    const result = applyDamage(game, [effect.cells.filter(index => !retained.has(index))])
    game = { ...result.game, board: result.game.board.map((occupant, index) => retained.get(index) ?? occupant) }
    presentation.push({ kind: 'damage', cells: effect.cells, removedIds: [...result.removedIds] })
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)), presentation }
}
