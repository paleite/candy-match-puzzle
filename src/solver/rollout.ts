import { createGame, type Game, move } from '../domain/core'
import { legalCommands } from '../domain/legal-commands'
import { deriveItemRng } from '../domain/random'
import { objectiveShortfall, objectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { chooseMove } from '../simulation/simulator'

type Swap = readonly [number, number]
type Options = { samples: number; depth: number }

export type RolloutAttemptResult = Readonly<{
  won: boolean
  engineFailed: boolean
  movesLeft: number
  shortfall: number
  path: readonly Swap[]
}>

function shortfall(game: Game): number {
  return objectiveShortfall(objectiveState(game))
}

// Give every candidate the same hypothetical refills at a given move number.
// Neither actual random stream is available to the policy.
export function chooseRollout(board: Omit<Game, 'seed' | 'itemRng'>, { samples, depth }: Options) {
  const turn = board.level.moves - board.moves
  const scenarios = Array.from({ length: samples }, (_, i) => {
    const seed = Math.imul(turn * 128 + i + 1, 0x9e3779b1) >>> 0
    return { ...board, seed, itemRng: deriveItemRng(seed) }
  })
  let best: Swap | undefined
  let bestValue = -Infinity
  const initial = Math.max(1, shortfall(scenarios[0]!))
  for (const command of legalCommands(scenarios[0]!)) {
    const swap: Swap = [command.first.index, command.second.index]
    let value = 0
    for (const scenario of scenarios) {
      let result = move(scenario, ...swap).game
      for (let step = 1; step < depth && result.status === 'playing'; step++) {
        const next = chooseMove(result)
        if (!next) break
        result = move(result, next.first.index, next.second.index).game
      }
      if (result.status === 'failed') value -= 1
      else if (result.status === 'won') value += 1 + (result.result?.movesRemaining ?? 0) / board.moves
      else value += 1 - shortfall(result) / initial
    }
    if (value > bestValue) {
      bestValue = value
      best = swap
    }
  }
  return best
}

export function rolloutAttempt(level: Level, seed: number, options: Options): RolloutAttemptResult {
  let game = createGame(seed, level)
  const path: Swap[] = []
  while (game.status === 'playing' && game.moves > 0) {
    const { board, level: currentLevel, jelly, frosting, chocolate, overlay, features, lastSwap, nextId, moves, remaining, score, result, shuffles, status, matchEligibility, lifecycle, boardAllIdle } = game
    const swap = chooseRollout({
      board,
      level: currentLevel,
      jelly,
      frosting,
      chocolate,
      overlay,
      features,
      lastSwap,
      nextId,
      moves,
      remaining,
      score,
      result,
      shuffles,
      status,
      ...(matchEligibility ? { matchEligibility } : {}),
      ...(lifecycle ? { lifecycle } : {}),
      ...(boardAllIdle !== undefined ? { boardAllIdle } : {}),
    }, options)
    if (!swap) throw new Error('No swap on active board')
    const next = move(game, ...swap).game
    if (next.status === 'playing' && next.moves >= game.moves) throw new Error('Swap did not advance')
    path.push(swap)
    game = next
  }
  let replay = createGame(seed, level)
  for (const swap of path) replay = move(replay, ...swap).game
  if (JSON.stringify(replay) !== JSON.stringify(game)) throw new Error('Rollout path failed replay')
  return {
    won: game.status === 'won',
    engineFailed: game.status === 'failed',
    movesLeft: game.result?.movesRemaining ?? game.moves,
    shortfall: shortfall(game),
    path,
  }
}
