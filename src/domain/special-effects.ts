import { type Color, type Game, isCandy } from './core'
import { areaCells, type DamageEffect, stripeCells } from './effects'
import { isTemporaryWrapped } from './eligibility'
import { isFeatureHardBlocked, isFeatureMarmaladeBlocked } from './feature-state'
import { geometryOfTopology, orthogonalNeighbors } from './geometry'
import type { Special } from './specials'

const COLOR_ORDER: readonly Color[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange']

export type BombTarget = Readonly<{ cell: number; occupantId: number }>

function isBombTargetable(occupant: Game['board'][number], color: Game['level']['targetColor'] | undefined): occupant is NonNullable<Game['board'][number]> {
  return isCandy(occupant) && !isTemporaryWrapped(occupant) && !occupant.licorice && occupant.special !== 'bomb' && color !== undefined && occupant.color === color
}

/** Deterministic Color Bomb target when no partner color is supplied: most common eligible color. */
export function bombTargetColor(game: Game): Color {
  let best: Color = COLOR_ORDER[0]!
  let bestCount = -1
  for (const color of COLOR_ORDER) {
    const count = game.board.filter(occupant => isBombTargetable(occupant, color)).length
    if (count > bestCount) {
      best = color
      bestCount = count
    }
  }
  return best
}

/** Surviving eligible Color Bomb targets, paired with their occupant identities. */
export function bombTargets(game: Game, color: Game['level']['targetColor'] | undefined): readonly BombTarget[] {
  return game.board.flatMap((occupant, index) => isBombTargetable(occupant, color) && game.level.topology.playable[index]
    ? [{ cell: index, occupantId: occupant.id }]
    : [])
}

export function specialCells(game: Game, anchor: number, special: Exclude<Special, 'fish'>, color?: Game['level']['targetColor']): number[] {
  const geometry = geometryOfTopology(game.level.topology)
  const cells = special === 'horizontal' || special === 'vertical'
    ? stripeCells(game.board, geometry.columns, anchor, special, geometry.rows)
    : special === 'wrapped' ? areaCells(geometry.rows, geometry.columns, anchor, 1)
    : bombTargets(game, color).map(target => target.cell)
  return [...new Set([anchor, ...cells])].filter(index => game.level.topology.playable[index])
}

/** Ordered candidate tiers; caller owns seeded selection and reservations. */
export function fishCandidates(game: Game, excluded: ReadonlySet<number>): number[] {
  const featureBlocked = (index: number): boolean => isFeatureHardBlocked(game.features, index) || isFeatureMarmaladeBlocked(game.features, index)
  const available = game.board.flatMap((occupant, index) => !excluded.has(index)
    && game.level.topology.playable[index]
    && ((occupant && !isTemporaryWrapped(occupant)) || game.frosting[index] || game.chocolate[index] || game.jelly[index] || game.overlay[index] || featureBlocked(index))
    ? [index]
    : [])
  const objectives = available.filter(index => {
    const occupant = game.board[index]
    return !!game.jelly[index] || !!game.frosting[index] || featureBlocked(index) || (game.remaining > 0 && isCandy(occupant) && !occupant.licorice && occupant.special !== 'bomb' && occupant.color === game.level.targetColor)
  })
  const blockers = available.filter(index => !!game.chocolate[index] || !!game.overlay[index] || isCandy(game.board[index]) && game.board[index].licorice === true || featureBlocked(index))
  return objectives.length ? objectives : blockers.length ? blockers : available
}

/** Direct hits cover matched cells. Adjacent hits cover blockers next to matched cells. */
export function matchDamageEffect(game: Game, matched: readonly number[], matchColor?: Color): DamageEffect {
  const geometry = geometryOfTopology(game.level.topology)
  const cells = [...new Set(matched)]
  const direct = new Set(cells)
  const adjacent = new Set<number>()
  const hasAdjacentBlocker = (index: number): boolean =>
    !!game.frosting[index]
    || game.chocolate[index] === true
    || isCandy(game.board[index]) && game.board[index].licorice === true
    || isFeatureHardBlocked(game.features, index)
    || game.features.licoriceLocks[index] === true
    || isFeatureMarmaladeBlocked(game.features, index)
  const color = matchColor ?? cells.map(index => game.board[index]).find(isCandy)?.color
  for (const index of cells) {
    for (const neighbor of orthogonalNeighbors(index, geometry)) {
      if (direct.has(neighbor)) continue
      if (hasAdjacentBlocker(neighbor)) adjacent.add(neighbor)
    }
  }
  return {
    cells,
    adjacent: [...adjacent],
    ...(color ? { matchColor: color } : {}),
    hitSource: 'match',
  }
}
