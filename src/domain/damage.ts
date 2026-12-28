import type { Game } from './core'
import { type DamageEffect, effectTargets } from './effects'
import { canBeRemovedByEffect } from './eligibility'

export type DamageResult = Readonly<{ game: Game; removedIds: ReadonlySet<number>; chocolateRemoved: boolean }>

/** Apply each effect once per cell. Direct hits damage layers and occupants. Adjacent hits damage blockers only. */
export function applyDamage(game: Game, effects: readonly DamageEffect[]): DamageResult {
  const board = [...game.board]
  const jelly = [...game.jelly]
  const frosting = [...game.frosting]
  const overlay = [...game.overlay]
  const chocolate = [...game.chocolate]
  const removedIds = new Set<number>()
  let remaining = game.remaining
  let chocolateRemoved = false
  const removeOccupant = (index: number): void => {
    const occupant = board[index]
    if (!occupant) return
    board[index] = null
    removedIds.add(occupant.id)
    if (!occupant.licorice && occupant.special !== 'bomb' && occupant.color === game.level.targetColor) remaining = Math.max(0, remaining - 1)
  }
  for (const effect of effects) {
    const targets = effectTargets(effect, board.length)
    for (const index of targets.cells) {
      if (overlay[index]! > 0) overlay[index] = overlay[index]! - 1
      else {
        const occupant = board[index]
        if (canBeRemovedByEffect(occupant)) removeOccupant(index)
      }
      if (frosting[index]! > 0) frosting[index] = frosting[index]! - 1
      if (chocolate[index]) { chocolate[index] = false; chocolateRemoved = true }
      if (jelly[index]! > 0) jelly[index] = jelly[index]! - 1
    }
    for (const index of targets.adjacent) {
      const occupant = board[index]
      if (occupant?.licorice) {
        removeOccupant(index)
        if (jelly[index]! > 0) jelly[index] = jelly[index]! - 1
      }
      if (frosting[index]! > 0) frosting[index] = frosting[index]! - 1
      if (chocolate[index]) { chocolate[index] = false; chocolateRemoved = true }
    }
  }
  return {
    game: { ...game, board, remaining, chocolate, frosting, overlay, jelly },
    removedIds, chocolateRemoved,
  }
}
