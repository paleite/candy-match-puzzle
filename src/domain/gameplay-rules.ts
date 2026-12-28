import { acceptCommand } from './command-resolution'
import { isTemporaryWrapped } from './eligibility'
import { emptyMatchContext, pendingContextCauses } from './match-context'
import { resolveMatches } from './match-resolution'
import { clearWaves } from './match-wave'
import { nextRandom } from './random'
import type { Resolution, ResolutionRules } from './resolution'
import { finalizeAttempt, objectivesComplete,objectiveState } from './scoring'
import { hasLegalCommand, shuffleEligible } from './shuffle'
import { spawnDispensers } from './spawn'
import { resolveStabilityTick } from './temporary-wrapped'

export { hasLegalCommand }

function completeCommands(state: Resolution): Resolution {
  let game = state.game
  const pendingCauses = new Set<number>()
  for (const event of state.queue.pending) {
    const payload = event.payload
    if (payload.kind === 'arrival' && state.moving.has(payload.occupantId)) for (const cause of state.cellCauses.get(payload.destination) ?? []) pendingCauses.add(cause)
  }
  for (const occupant of state.game.board) {
    if (!occupant || !isTemporaryWrapped(occupant) || !('temporary' in occupant) || !occupant.temporary) continue
    for (const cause of occupant.temporary.causes) pendingCauses.add(cause)
  }
  for (const cause of pendingContextCauses(state.matchContext, game.board, state.cellCauses)) pendingCauses.add(cause)
  const completed = new Set<number>()
  for (const [commandId, removed] of state.chocolateCommands.entries()) {
    if (removed === null || pendingCauses.has(commandId)) continue
    completed.add(commandId)
    if (removed) continue
    const candidates = game.board.flatMap((candy, index) => candy && !state.moving.has(candy.id) && !isTemporaryWrapped(candy) && !candy.special && !candy.licorice && !game.overlay[index] && [index - 1, index + 1, index - 8, index + 8].some(neighbor => neighbor >= 0 && neighbor < 64 && Math.abs(neighbor % 8 - index % 8) + Math.abs(Math.floor(neighbor / 8) - Math.floor(index / 8)) === 1 && game.chocolate[neighbor]) ? [index] : [])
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
  state = clearWaves({ ...state, chocolateCommands: [], cellCauses: new Map(), activeCauses: [], matchContext: emptyMatchContext() })
  if (game.status !== 'playing') return state
  if (objectivesComplete(objectiveState(game))) return { ...state, game: finalizeAttempt(game, 'won') }
  if (game.moves <= 0) return { ...state, game: finalizeAttempt(game, 'lost') }
  if (hasLegalCommand(game)) return state
  const shuffled = shuffleEligible(game)
  if (shuffled.game) return { ...state, game: { ...shuffled.game, shuffles: game.shuffles + 1 } }
  return { ...state, game: finalizeAttempt({ ...game, seed: shuffled.seed }, 'failed') }
}

export const gameplayRules: ResolutionRules = {
  accept: acceptCommand,
  match: resolveMatches,
  spawn: spawnDispensers,
  complete: completeCommands,
  terminal: evaluateTerminal,
  stability: resolveStabilityTick,
}
