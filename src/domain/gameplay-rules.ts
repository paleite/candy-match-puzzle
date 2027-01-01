import { acceptCommand } from './command-resolution'
import { isTemporaryWrapped } from './eligibility'
import { hasLegalCommand } from './legal-commands'
import { emptyMatchContext, pendingContextCauses } from './match-context'
import { resolveMatches } from './match-resolution'
import { clearWaves } from './match-wave'
import { hudPresentation, type PresentationPayload } from './presentation'
import { nextRandom } from './random'
import { emitPresentation, type Resolution, type ResolutionRules } from './resolution'
import { finalizeAttempt, objectivesComplete,objectiveState } from './scoring'
import { shuffleEligible } from './shuffle'
import { spawnDispensers } from './spawn'
import { advanceSugarCrush, beginSugarCrush } from './sugar-crush'
import { resolveStabilityTick } from './temporary-wrapped'

export { hasLegalCommand }

function completeCommands(state: Resolution): Resolution {
  let game = state.game
  const presentation: PresentationPayload[] = []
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
    const removedOccupant = game.board[target]
    game = { ...game, seed, chocolate: game.chocolate.map((present, index) => present || index === target), board: game.board.map((candy, index) => index === target ? null : candy) }
    if (removedOccupant) presentation.push({ kind: 'remove', occupantId: removedOccupant.id, cell: target })
    presentation.push({
      kind: 'layer',
      index: target,
      jelly: game.jelly[target] ?? 0,
      frosting: game.frosting[target] ?? 0,
      chocolate: game.chocolate[target] ?? false,
      overlay: game.overlay[target] ?? 0,
    })
  }
  const next: Resolution = { ...state, game, chocolateCommands: state.chocolateCommands.map((removed, index) => completed.has(index) ? null : removed), cellCauses: new Map([...state.cellCauses].map(([index, causes]) => [index, causes.filter(cause => !completed.has(cause))])), activeCauses: [] }
  return presentation.length ? emitPresentation(next, ...presentation) : next
}

function evaluateTerminal(state: Resolution): Resolution {
  state = completeCommands(state)
  const game = state.game
  state = clearWaves({ ...state, chocolateCommands: [], cellCauses: new Map(), activeCauses: [], matchContext: emptyMatchContext() })
  if (game.status !== 'playing') return state
  if (state.sugarCrush) return advanceSugarCrush(state)
  if (objectivesComplete(objectiveState(game))) return beginSugarCrush(state)
  if (game.moves <= 0) {
    const lost = finalizeAttempt(game, 'lost')
    return emitPresentation({ ...state, game: lost }, hudPresentation(lost))
  }
  if (hasLegalCommand(game)) return state
  // Dead-board recovery shares the bounded meaningful-shuffle contract with the
  // manual booster: exhaustion finalizes the attempt as failed and never increments
  // the automatic shuffle counter; success increments it once and emits the moves.
  const shuffled = shuffleEligible(game)
  if (shuffled.game) {
    const nextGame = { ...shuffled.game, shuffles: game.shuffles + 1 }
    const positions = new Map<number, number>()
    game.board.forEach((occupant, index) => { if (occupant) positions.set(occupant.id, index) })
    const moves: PresentationPayload[] = []
    shuffled.game.board.forEach((occupant, index) => {
      if (!occupant) return
      const from = positions.get(occupant.id)
      if (from !== undefined && from !== index) moves.push({ kind: 'move', occupantId: occupant.id, from, to: index, reason: 'shuffle' })
    })
    return moves.length ? emitPresentation({ ...state, game: nextGame }, ...moves) : { ...state, game: nextGame }
  }
  const failed = finalizeAttempt({ ...game, seed: shuffled.seed }, 'failed')
  return emitPresentation({ ...state, game: failed }, hudPresentation(failed))
}

export const gameplayRules: ResolutionRules = {
  accept: acceptCommand,
  match: resolveMatches,
  spawn: spawnDispensers,
  complete: completeCommands,
  terminal: evaluateTerminal,
  stability: resolveStabilityTick,
}
