import type { Game } from './core'
import { countEffectHits } from './effects'

export type DamageResult = Readonly<{ game: Game; removedIds: ReadonlySet<number>; chocolateRemoved: boolean }>

/** Each footprint represents one independent effect. Overlays consume hits before occupants. */
export function applyDamage(game: Game, effects: readonly (readonly number[])[]): DamageResult {
  const hits = countEffectHits(effects, game.board.length)
  const removedIds = new Set<number>()
  let remaining = game.remaining
  let chocolateRemoved = false
  const board = game.board.map((occupant, index) => {
    if (!occupant || occupant.armed || hits[index]! <= game.overlay[index]!) return occupant
    removedIds.add(occupant.id)
    if (!occupant.licorice && occupant.special !== 'bomb' && occupant.color === game.level.targetColor) remaining = Math.max(0, remaining - 1)
    return null
  })
  const chocolate = game.chocolate.map((present, index) => {
    if (present && hits[index]! > 0) { chocolateRemoved = true; return false }
    return present
  })
  return {
    game: { ...game, board, remaining, chocolate,
      frosting: game.frosting.map((layers, index) => Math.max(0, layers - hits[index]!)),
      overlay: game.overlay.map((layers, index) => Math.max(0, layers - hits[index]!)),
      jelly: game.jelly.map((layers, index) => Math.max(0, layers - Math.max(0, hits[index]! - game.overlay[index]!))),
    },
    removedIds, chocolateRemoved,
  }
}
