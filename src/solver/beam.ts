import { createGame, type Game, move, size } from '../domain/core'
import { validateCommand } from '../domain/interaction'
import { objectiveShortfall, objectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { chooseMove } from '../simulation/simulator'

type Swap = readonly [number, number]
type Branch = { game: Game; path: Swap[]; shortfall: number; specials: number }

const settled: ReadonlySet<number> = new Set()

export function* swaps(game: Game): Generator<Swap> {
  for (const [index, candy] of game.board.entries()) {
    if (!candy) continue
    for (const neighbor of [index + 1, index + size]) {
      const other = game.board[neighbor]
      if (!other) continue
      const first = { index, id: candy.id }
      const second = { index: neighbor, id: other.id }
      if (!validateCommand(game, settled, { first, second }, size)) continue
      // Legality is symmetric, but the origin of a combination may differ.
      yield [index, neighbor]
      yield [neighbor, index]
    }
  }
}

function branch(game: Game, path: Swap[]): Branch {
  return {
    game, path,
    shortfall: objectiveShortfall(objectiveState(game)),
    specials: game.board.filter(candy => candy?.special).length,
  }
}

function key(game: Game): string {
  // All branches share a level. The next valid command replaces lastSwap.
  // Keep occupant IDs, both RNG streams and every mutable obstacle layer.
  return JSON.stringify([game.board, game.jelly, game.frosting, game.overlay, game.chocolate,
    game.remaining, game.moves, game.nextId, game.seed, game.itemRng, game.matchEligibility ?? null, game.lifecycle ?? null, game.boardAllIdle ?? null])
}

function compare(a: Branch, b: Branch): number {
  return a.shortfall - b.shortfall || b.specials - a.specials || b.game.score - a.game.score
}

/** Seed-aware search. A verified path provides an upper bound on moves needed. */
export function solveBeam(level: Level, seed: number, width = 4, budget = 2000) {
  if (!Number.isInteger(width) || width < 1 || width > 64) throw new RangeError('Width must be 1–64')
  if (!Number.isInteger(budget) || budget < 1 || budget > 100_000) throw new RangeError('Budget must be 1–100000')
  const start = createGame(seed, level)
  if (start.status !== 'playing') throw new Error('Failed to create opening board for ' + level.id)
  let frontier = [branch(start, [])]
  let best = frontier[0]!
  let expanded = 0
  let duplicates = 0
  let pruned = 0

  function finish(reason: 'won' | 'budget' | 'no-path') {
    let replay = createGame(seed, level)
    for (const [from, to] of best.path) replay = move(replay, from, to).game
    if (JSON.stringify(replay) !== JSON.stringify(best.game)) throw new Error('Beam path failed replay')
    return { reason, expanded, duplicates, pruned, shortfall: best.shortfall, movesLeft: replay.result?.movesRemaining ?? replay.moves, path: best.path }
  }

  for (let depth = 0; depth < level.moves && frontier.length; depth++) {
    const next = new Map<string, Branch>()
    for (const parent of frontier) {
      for (const swap of swaps(parent.game)) {
        if (expanded >= budget) return finish('budget')
        expanded++
        const game = move(parent.game, ...swap).game
        if (game.status === 'failed' || (game.result?.movesRemaining ?? game.moves) !== parent.game.moves - 1) continue
        const child = branch(game, [...parent.path, swap])
        if (game.status === 'won') {
          best = child
          return finish('won')
        }
        if (compare(child, best) < 0) best = child
        if (game.status !== 'playing') continue
        const state = key(game)
        const existing = next.get(state)
        if (existing) {
          duplicates++
          if (compare(existing, child) <= 0) continue
        }
        next.set(state, child)
      }
    }
    frontier = [...next.values()].sort(compare).slice(0, width)
    pruned += next.size - frontier.length
  }
  return finish('no-path')
}

export function greedyReference(level: Level, seed: number) {
  let game = createGame(seed, level)
  while (game.status === 'playing' && game.moves > 0) {
    const command = chooseMove(game)
    if (!command) break
    const next = move(game, command.first.index, command.second.index).game
    if (next.moves >= game.moves) break
    game = next
  }
  return { won: game.status === 'won', movesLeft: game.result?.movesRemaining ?? game.moves, shortfall: objectiveShortfall(objectiveState(game)) }
}
