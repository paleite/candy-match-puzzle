import { type Board, type Game, isCandy } from './core'
import { isTemporaryWrapped, matchableBoard } from './eligibility'
import { isFeatureHardBlocked, isFeatureHeld, isFeatureMarmaladeBlocked } from './feature-state'
import { geometryOfTopology } from './geometry'
import { hasLegalCommand } from './legal-commands'
import { nextRandom } from './random'
import { groups } from './specials'

export type ShuffleResult = Readonly<{ game: Game | null; seed: number }>

function hasVisibleChange(original: Board, candidate: Board): boolean {
  if (original.length !== candidate.length) return true
  for (let index = 0; index < candidate.length; index++) {
    const before = original[index], after = candidate[index]
    if (before === after) continue
    if (!before || !after) return true
    if (!isCandy(before) || !isCandy(after)) return true
    if (before.color !== after.color) return true
    if (before.special !== after.special || before.licorice !== after.licorice) return true
    if (before.modifier !== after.modifier || before.bombCountdown !== after.bombCountdown) return true
    if (isTemporaryWrapped(before) !== isTemporaryWrapped(after)) return true
  }
  return false
}

/**
 * Bounded Fisher-Yates over eligible normal candies. Preserves blockers,
 * specials, locked/overlay cells and temporary wrapped candies.
 *
 * An accepted shuffle must visibly change the board (identical-color identity
 * swaps do not count), leave no initial matches and leave at least one legal
 * command. Exhausting the attempt bound returns null; manual boosters map that
 * to an `unsafe-shuffle` rejection without touching inventory or game state,
 * while automatic dead-board recovery finalizes the attempt as failed.
 */
export function shuffleEligible(game: Game, attempts = 100): ShuffleResult {
  const geometry = geometryOfTopology(game.level.topology)
  const eligible = game.board.flatMap((occupant, index) => isCandy(occupant) && !isTemporaryWrapped(occupant) && !occupant.special && !occupant.licorice && !occupant.modifier && occupant.bombCountdown === undefined && !game.overlay[index] && !isFeatureHardBlocked(game.features, index) && !isFeatureHeld(game.features, index) && !isFeatureMarmaladeBlocked(game.features, index) ? [index] : [])
  if (eligible.length < 2) return { game: null, seed: game.seed }
  let seed = game.seed
  for (let attempt = 0; attempt < attempts; attempt++) {
    const board = [...game.board]
    for (let position = eligible.length - 1; position > 0; position--) {
      const [value, nextSeed] = nextRandom(seed)
      seed = nextSeed
      const first = eligible[position]!, second = eligible[Math.floor(value * (position + 1))]!
      const occupant = board[first] ?? null
      board[first] = board[second] ?? null
      board[second] = occupant
    }
    const candidate = { ...game, board, seed }
    if (hasVisibleChange(game.board, board) && !groups(matchableBoard(candidate), geometry.columns, geometry.rows).length && hasLegalCommand(candidate)) return { game: candidate, seed }
  }
  return { game: null, seed }
}
