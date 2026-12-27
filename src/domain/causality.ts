import type { Game } from './core'
import { pruneDeferredAfterDamage } from './match-context'
import type { Resolution } from './resolution'

export type Causes = readonly number[]
export function mergeCauses(...groups: readonly Causes[]): Causes {
  return [...new Set(groups.flat())].sort((first, second) => first - second)
}

/** Attribute newly opened cells and chocolate removal to the effect's causes. */
export function recordDamage(state: Resolution, game: Game, causes: Causes): Resolution {
  const cellCauses = new Map(state.cellCauses)
  for (let index = 0; index < game.board.length; index++) {
    if ((state.game.board[index] && !game.board[index]) || (state.game.chocolate[index] && !game.chocolate[index]) || (state.game.frosting[index] && !game.frosting[index])) {
      cellCauses.set(index, causes)
    }
  }
  const removedChocolate = state.game.chocolate.some((present, index) => present && !game.chocolate[index])
  const matchContext = pruneDeferredAfterDamage(state.matchContext, game.board)
  return { ...state, game, cellCauses, matchContext, chocolateCommands: state.chocolateCommands.map((removed, index) => removed === null ? null : removed || (removedChocolate && causes.includes(index))) }
}
