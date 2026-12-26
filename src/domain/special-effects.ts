import type { Game } from './core'
import { areaCells, type DamageEffect, stripeCells } from './effects'
import type { Special } from './specials'

export function specialCells(game: Game, anchor: number, special: Exclude<Special, 'fish'>, color?: Game['level']['targetColor']): number[] {
  const size = 8
  const cells = special === 'horizontal' || special === 'vertical'
    ? stripeCells(game.board, size, anchor, special)
    : special === 'wrapped' ? areaCells(size, anchor, 1)
    : game.board.flatMap((occupant, index) => occupant && !occupant.licorice && occupant.special !== 'bomb' && occupant.color === color ? [index] : [])
  return [...new Set([anchor, ...cells])].filter(index => game.level.topology.playable[index])
}

/** Ordered candidate tiers; caller owns seeded selection and reservations. */
export function fishCandidates(game: Game, excluded: ReadonlySet<number>): number[] {
  const available = game.board.flatMap((occupant, index) => !excluded.has(index) && game.level.topology.playable[index] && ((occupant && !occupant.armed) || game.frosting[index] || game.chocolate[index] || game.jelly[index] || game.overlay[index]) ? [index] : [])
  const objectives = available.filter(index => game.jelly[index] || game.frosting[index] || (game.remaining > 0 && !game.board[index]?.armed && !game.board[index]?.licorice && game.board[index]?.special !== 'bomb' && game.board[index]?.color === game.level.targetColor))
  const blockers = available.filter(index => game.chocolate[index] || game.overlay[index] || game.board[index]?.licorice)
  return objectives.length ? objectives : blockers.length ? blockers : available
}

/** Direct hits cover matched cells. Adjacent hits cover blockers next to matched cells. */
export function matchDamageEffect(game: Game, matched: readonly number[]): DamageEffect {
  const cells = [...new Set(matched)]
  const direct = new Set(cells)
  const adjacent = new Set<number>()
  for (const index of cells) {
    for (const neighbor of [index - 1, index + 1, index - 8, index + 8]) {
      if (neighbor < 0 || neighbor >= game.board.length) continue
      if (Math.abs(neighbor % 8 - index % 8) + Math.abs(Math.floor(neighbor / 8) - Math.floor(index / 8)) !== 1) continue
      if (direct.has(neighbor)) continue
      if (game.frosting[neighbor] || game.chocolate[neighbor] || game.board[neighbor]?.licorice) adjacent.add(neighbor)
    }
  }
  return { cells, adjacent: [...adjacent] }
}
