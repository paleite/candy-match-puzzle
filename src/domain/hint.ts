import { type Game, size } from './core'
import { validateCommand } from './interaction'

const idle = new Set<number>()

/** Shared settled-board search for hints and automatic shuffle detection. */
export function findHint(game: Game): readonly [number, number] | null {
  if (game.status !== 'playing' || game.moves <= 0) return null
  for (let index = 0; index < game.board.length; index++) {
    const first = game.board[index]
    if (!first) continue
    const neighbors = [index % size < size - 1 ? index + 1 : -1, index + size < game.board.length ? index + size : -1]
    for (const second of neighbors) {
      if (second < 0) continue
      const other = game.board[second]
      if (!other) continue
      if (validateCommand(game, idle, { first: { index, id: first.id }, second: { index: second, id: other.id } }, size)) return [index, second]
    }
  }
  return null
}
