import { acceptCommand } from './command-resolution'
import { isCandy } from './core'
import { isTemporaryWrapped } from './eligibility'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { applyTurnEndFeatures } from './feature-effects'
import { bumpMetric, hasFeatureTurnEnd, isFeatureHeld, isFeatureMarmaladeBlocked } from './feature-state'
import { geometryOfTopology, orthogonalNeighbors } from './geometry'
import { hasLegalCommand } from './legal-commands'
import { emptyMatchContext, pendingContextCauses } from './match-context'
import { resolveMatches } from './match-resolution'
import { clearWaves, startWave, storeWave } from './match-wave'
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
    if (!occupant || !isTemporaryWrapped(occupant)) continue
    for (const cause of occupant.temporary.causes) pendingCauses.add(cause)
  }
  for (const cause of pendingContextCauses(state.matchContext, game.board, state.cellCauses)) pendingCauses.add(cause)
  const completed = new Set<number>()
  for (const [commandId, removed] of state.chocolateCommands.entries()) {
    if (removed === null || pendingCauses.has(commandId)) continue
    completed.add(commandId)
    if (removed) continue
    const geometry = geometryOfTopology(game.level.topology)
    const candidates = game.board.flatMap((candy, index) => isCandy(candy) && !state.moving.has(candy.id) && !isTemporaryWrapped(candy) && !candy.special && !candy.licorice && !game.overlay[index] && !isFeatureHeld(game.features, index) && !isFeatureMarmaladeBlocked(game.features, index) && orthogonalNeighbors(index, geometry).some(neighbor => game.chocolate[neighbor]) ? [index] : [])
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

function runTurnEndFeatures(state: Resolution): Resolution {
  const game = state.game
  if (!hasFeatureTurnEnd(game.level)) return state
  const started = game.features.metrics.turnsStarted ?? 0
  const applied = game.features.metrics.turnEndApplied ?? 0
  if (started <= 0 || applied >= started) return state
  const result = applyTurnEndFeatures(game)
  let nextGame = result.game
  const markerDelta = started - (nextGame.features.metrics.turnEndApplied ?? 0)
  if (markerDelta > 0) nextGame = { ...nextGame, features: { ...nextGame.features, metrics: bumpMetric(nextGame.features.metrics, 'turnEndApplied', markerDelta) } }
  let next: Resolution = { ...state, game: nextGame }
  const presentation: PresentationPayload[] = []
  let removed = 0
  if (result.effects.length) {
    const startedTurn = startWave({ ...next, game: nextGame }, 'command')
    const executed = executeEffects(nextGame, result.effects, startedTurn.wave)
    nextGame = executed.game
    removed = executed.removedIds.size
    next = storeWave({ ...startedTurn.state, game: nextGame }, executed.wave)
    presentation.push(...executed.presentation)
  }
  if (nextGame !== game) presentation.push(hudPresentation(nextGame))
  if (presentation.length) next = emitPresentation(next, ...presentation)
  if (result.needsSettlement || removed > 0) {
    next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  }
  return next
}

function evaluateTerminal(state: Resolution): Resolution {
  state = completeCommands(state)
  let game = state.game
  state = clearWaves({ ...state, chocolateCommands: [], cellCauses: new Map(), activeCauses: [], matchContext: emptyMatchContext() })
  if (game.status !== 'playing') return state
  if (state.sugarCrush) return advanceSugarCrush(state)
  if (!objectivesComplete(objectiveState(game)) && hasFeatureTurnEnd(game.level)) {
    state = runTurnEndFeatures(state)
    game = state.game
    if (state.queue.pending.length > 0) return state
  }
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
