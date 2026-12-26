import { acceptCommand } from './command-resolution'
import type { Game } from './core'
import { resolveWrappedEffect } from './delayed-effects'
import { validateCommand } from './interaction'
import { resolveMatches } from './match-resolution'
import { clearWaves } from './match-wave'
import { nextRandom } from './random'
import type { Resolution, ResolutionRules } from './resolution'
import { finalizeAttempt, objectivesComplete,objectiveState } from './scoring'
import { spawnDispensers } from './spawn'
import { groups } from './specials'

export function hasLegalCommand(game: Game): boolean {
  const moving = new Set<number>()
  return game.board.some((occupant, index) => {
    if (!occupant) return false
    const first = { index, id: occupant.id }
    return [index, index + 1, index + 8].some(target => {
      const other = game.board[target]
      return !!other && validateCommand(game, moving, { first, second: { index: target, id: other.id } }, 8)
    })
  })
}

function completeCommands(state: Resolution): Resolution {
  let game = state.game
  const pendingCauses = new Set<number>()
  for (const event of state.queue.pending) {
    const payload = event.payload
    if (payload.kind === 'effect') for (const cause of payload.causes) pendingCauses.add(cause)
    if (payload.kind === 'arrival' && state.moving.has(payload.occupantId)) for (const cause of state.cellCauses.get(payload.destination) ?? []) pendingCauses.add(cause)
  }
  // Vacancies may still be filled by a moving upstream occupant.
  for (const [index, causes] of state.cellCauses) {
    if (!game.board[index] && !game.chocolate[index] && !game.frosting[index] && state.moving.size) for (const cause of causes) pendingCauses.add(cause)
  }
  const completed = new Set<number>()
  for (const [commandId, removed] of state.chocolateCommands.entries()) {
    if (removed === null || pendingCauses.has(commandId)) continue
    completed.add(commandId)
    if (removed) continue
    const candidates = game.board.flatMap((candy, index) => candy && !state.moving.has(candy.id) && !candy.armed && !candy.special && !candy.licorice && !game.overlay[index] && [index - 1, index + 1, index - 8, index + 8].some(neighbor => neighbor >= 0 && neighbor < 64 && Math.abs(neighbor % 8 - index % 8) + Math.abs(Math.floor(neighbor / 8) - Math.floor(index / 8)) === 1 && game.chocolate[neighbor]) ? [index] : [])
    if (!candidates.length) continue
    const [value, seed] = nextRandom(game.seed)
    const target = candidates[Math.floor(value * candidates.length)]!
    game = { ...game, seed, chocolate: game.chocolate.map((present, index) => present || index === target), board: game.board.map((candy, index) => index === target ? null : candy) }
  }
  return { ...state, game, chocolateCommands: state.chocolateCommands.map((removed, index) => completed.has(index) ? null : removed), cellCauses: new Map([...state.cellCauses].map(([index, causes]) => [index, causes.filter(cause => !completed.has(cause))])), activeCauses: [] }
}

function evaluateTerminal(state: Resolution): Resolution {
  state = completeCommands(state)
  const game = state.game
  state = clearWaves({ ...state, chocolateCommands: [], cellCauses: new Map(), activeCauses: [] })
  if (game.status !== 'playing') return state
  if (objectivesComplete(objectiveState(game))) return { ...state, game: finalizeAttempt(game, 'won') }
  if (game.moves <= 0) return { ...state, game: finalizeAttempt(game, 'lost') }
  if (hasLegalCommand(game)) return state
  const eligible = game.board.flatMap((occupant, index) => occupant && !occupant.armed && !occupant.special && !occupant.licorice && !game.overlay[index] ? [index] : [])
  let seed = game.seed
  for (let attempt = 0; attempt < 100; attempt++) {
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
    if (!groups(board, 8).length && hasLegalCommand(candidate)) return { ...state, game: { ...candidate, shuffles: game.shuffles + 1 } }
  }
  return { ...state, game: finalizeAttempt({ ...game, seed }, 'failed') }
}

export const gameplayRules: ResolutionRules = {
  accept: acceptCommand,
  effect: resolveWrappedEffect,
  match: resolveMatches,
  spawn: spawnDispensers,
  complete: completeCommands,
  terminal: evaluateTerminal,
}
