import type { Game } from './core'
import { isTemporaryWrapped } from './eligibility'
import { findHint } from './hint'
import { nextRandom } from './random'
import { groups } from './specials'

export function hasLegalCommand(game: Game): boolean {
  return findHint(game) !== null
}

export type ShuffleResult = Readonly<{ game: Game | null; seed: number }>

/** Bounded Fisher-Yates over eligible normal candies. Preserves blockers, specials and overlays. */
export function shuffleEligible(game: Game, attempts = 100): ShuffleResult {
  const eligible = game.board.flatMap((occupant, index) => occupant && !isTemporaryWrapped(occupant) && !occupant.special && !occupant.licorice && !game.overlay[index] ? [index] : [])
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
    if (!groups(board, 8).length && hasLegalCommand(candidate)) return { game: candidate, seed }
  }
  return { game: null, seed }
}
