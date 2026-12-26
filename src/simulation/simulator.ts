import { createGame, type Game,matches, move, size } from '../domain/core'
import { validateCommand } from '../domain/interaction'
import { attemptResult, objectiveShortfall, objectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
function chooseMove(game: Game): [number, number] | undefined {
  let best: [number, number] | undefined
  let bestScore = -1
  for (const [first, candy] of game.board.entries()) {
    if (!candy) continue
    for (const second of [first, first + 1, first + size]) {
      const partner = game.board[second]
      if (!partner || !validateCommand(game, new Set(), { first: { index: first, id: candy.id }, second: { index: second, id: partner.id } }, size)) continue
      const board = [...game.board]; board[first] = partner; board[second] = candy
      const cleared = matches(board)
      const score = cleared.size + [...cleared].filter(index => board[index]?.color === game.level.targetColor).length * 3 + (candy.special || partner.special ? 10 : 0)
      if (score > bestScore) { bestScore = score; best = [first, second] }
    }
  }
  return best
}
export function simulate(level: Level, runs: number) {
  const count = Math.min(100, Math.max(1, Math.floor(runs)))
  let wins = 0, movesUsed = 0, shortfall = 0, score = 0, stars = 0
  for (let run = 0; run < count; run++) {
    let game = createGame((level.seed + run) >>> 0, level)
    for (let turn = 0; turn < level.moves && game.status === 'playing'; turn++) {
      const command = chooseMove(game)
      if (!command) break
      game = move(game, ...command).game
    }
    const result = attemptResult(game)
    if (game.status === 'won') wins++
    movesUsed += level.moves - game.moves
    shortfall += objectiveShortfall(objectiveState(game))
    score += result.score
    stars += result.stars
  }
  return { runs: count, wins, winRate: wins / count, meanMoves: movesUsed / count, meanScore: score / count, meanStars: stars / count, meanShortfall: shortfall / count }
}
