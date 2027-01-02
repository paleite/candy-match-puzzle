import { gameFromState } from '../campaign/game-state'
import { REPLAY_ENGINE_REVISION, type WinningReplay } from '../campaign/replays'
import type { Game } from '../domain/core'
import { geometryOfTopology } from '../domain/geometry'
import { isFailedSwapAttempt, type SwapCommand } from '../domain/interaction'
import { resolveSwapTurn } from '../domain/recording'
import type { AttemptResult } from '../domain/scoring'
import type { Level } from '../levels/schema'

export type HumanReplayStatus =
  | 'fits'
  | 'overBudget'
  | 'replayMismatch'
  | 'levelChanged'
  | 'boosterExcluded'
  | 'engineChanged'
  | 'engineFailed'

export type ReplayRun = Readonly<{
  status: Game['status']
  result: AttemptResult | null
  acceptedMoves: number
  rejectedAttempts: number
  invalidCommands: number
  invalidSequence: boolean
}>

const NO_IN_FLIGHT: ReadonlySet<number> = new Set()

/**
 * Compare the gameplay-defining level fields while allowing the move budget
 * and star thresholds to be re-evaluated by an assessment. The title is not
 * gameplay state.
 */
function gameplayDefinition(level: Level): string {
  return JSON.stringify({
    id: level.id,
    version: level.version,
    topology: level.topology,
    mode: level.mode,
    targetColor: level.targetColor,
    targetCount: level.targetCount,
    licorice: level.licorice,
    chocolate: level.chocolate,
    frosting: level.frosting,
    turtles: level.turtles,
    overlay: level.overlay,
    jelly: level.jelly,
    weights: level.weights,
    seed: level.seed,
  })
}

export function sameGameplayDefinition(original: Level, candidate: Level): boolean {
  return gameplayDefinition(original) === gameplayDefinition(candidate)
}

function replayRun(replay: WinningReplay, level: Level, initialMoves: number): ReplayRun {
  const geometry = geometryOfTopology(level.topology)
  let game = gameFromState({ ...replay.initialGame, moves: initialMoves }, level)
  let acceptedMoves = 0
  let rejectedAttempts = 0
  let invalidCommands = 0
  let invalidSequence = false
  for (const turn of replay.moves) {
    if (turn.kind !== 'swap') {
      invalidCommands++
      continue
    }
    if (game.status !== 'playing') {
      invalidSequence = true
      continue
    }
    const command: SwapCommand = turn.command
    const failedAttempt = isFailedSwapAttempt(game, NO_IN_FLIGHT, command, geometry.columns, geometry.rows)
    const resolved = resolveSwapTurn(game, command)
    const swapEvent = resolved.recording.events.find(event => event.kind === 'swap')
    const accepted = swapEvent?.kind === 'swap' && swapEvent.accepted
    if (accepted) acceptedMoves++
    else if (failedAttempt) rejectedAttempts++
    else invalidCommands++
    game = resolved.game
  }
  return {
    status: game.status,
    result: game.result,
    acceptedMoves,
    rejectedAttempts,
    invalidCommands,
    invalidSequence,
  }
}

/**
 * Validate a booster-free winning replay against its exported historical level
 * definition, then replay the same commands under the candidate move budget.
 * Historical failed swap attempts are preserved because they update lastSwap;
 * rejected commands still do not consume moves.
 */
export function checkHumanReplay(
  replay: WinningReplay,
  candidateLevel: Level,
  originalLevel: Level | undefined,
): HumanReplayStatus {
  if (replay.moves.some(turn => turn.kind === 'booster')) return 'boosterExcluded'
  if (replay.engineRevision !== undefined && replay.engineRevision !== REPLAY_ENGINE_REVISION) return 'engineChanged'
  if (!originalLevel || !sameGameplayDefinition(originalLevel, candidateLevel)) return 'levelChanged'

  const original = replayRun(replay, originalLevel, replay.initialGame.moves)
  if (original.status === 'failed') return 'engineFailed'
  if (original.status !== 'won' || original.invalidSequence || original.invalidCommands > 0) return 'replayMismatch'
  const result = original.result
  if (!result) return 'replayMismatch'
  if (result.score !== replay.result.score || result.stars !== replay.result.stars || result.movesRemaining !== replay.result.movesRemaining) {
    return 'replayMismatch'
  }
  if (original.acceptedMoves !== replay.initialGame.moves - replay.result.movesRemaining) return 'replayMismatch'

  if (original.acceptedMoves > candidateLevel.moves) return 'overBudget'
  const candidate = replayRun(replay, candidateLevel, candidateLevel.moves)
  if (candidate.status === 'failed') return 'engineFailed'
  if (candidate.status !== 'won' || candidate.invalidSequence || candidate.invalidCommands > 0) return 'replayMismatch'
  return 'fits'
}
