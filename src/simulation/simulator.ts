import { createGame, matches, move, size, type Game } from '../domain/core'
import type { Level } from '../levels/schema'
function chooseMove(game: Game): [number, number] | undefined {
  let best: [number, number] | undefined
  let bestScore = -1
  for (let first = 0; first < game.board.length; first++) {
    const candy = game.board[first]
    if (!candy) continue
    if (candy.special) return [first, first]
    for (const second of [first + 1, first + size]) {
      if (second >= game.board.length || (second === first + 1 && second % size === 0)) continue
      const partner = game.board[second]
      if (!partner) continue
      const board = [...game.board]
      board[first] = partner
      board[second] = candy
      const cleared = matches(board)
      if (!cleared.size && !partner.special) continue
      const score = cleared.size + [...cleared].filter(index => board[index]?.color === game.level.targetColor).length * 3 + (partner.special ? 10 : 0)
      if (score > bestScore) { bestScore = score; best = [first, second] }
    }
  }
  return best
}
export function simulate(level: Level, runs: number) {
  const count = Math.min(100, Math.max(1, Math.floor(runs)))
  let wins = 0, movesUsed = 0, shortfall = 0
  for (let run = 0; run < count; run++) {
    let game = createGame((level.seed + run) >>> 0, level)
    for (let turn = 0; turn < level.moves && game.status === 'playing'; turn++) {
      const command = chooseMove(game)
      if (!command) break
      const next = move(game, ...command).game
      if (next === game) break
      game = next
    }
    if (game.status === 'won') wins++
    movesUsed += level.moves - game.moves
    shortfall += game.remaining
  }
  return { runs: count, wins, winRate: wins / count, meanMoves: movesUsed / count, meanShortfall: shortfall / count }
}
