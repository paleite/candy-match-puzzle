import { createGame, type Game, move, size } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { type OccupantReference, type SwapCommand, validateCommand } from '../domain/interaction'
import { attemptResult, objectiveShortfall, objectiveState, objectiveTotal } from '../domain/scoring'
import { groups, type Special } from '../domain/specials'
import type { Level } from '../levels/schema'

export type SimulationSplit = 'calibration' | 'evaluation'

export const CALIBRATION_SEED_OFFSET = 0
export const EVALUATION_SEED_OFFSET = 1_000_000
export const MAX_RUNS_PER_SPLIT = 100

export type SimulationOptions = Readonly<{ calibrationRuns?: number; evaluationRuns?: number }>

export type SimulationReport = Readonly<{
  split: SimulationSplit
  runs: number
  wins: number
  winRate: number
  meanMovesUsed: number
  meanScore: number
  meanStars: number
  meanShuffles: number
  meanObjectiveShortfall: number
  /** Share of all objective units completed, averaged over runs (0..1). */
  meanObjectiveCompletion: number
  /** Average independent attempts per win including the winning attempt; null when no win was observed. */
  meanAttemptsPerWin: number | null
}>

export type CalibrationReport = Readonly<{ calibration: SimulationReport; evaluation: SimulationReport }>

type RunOutcome = Readonly<{ won: boolean; movesUsed: number; score: number; stars: number; shuffles: number; objectiveShortfall: number }>

/** Visible state only. Seed, next ID, attempt result, and shuffle count are not readable. */
type VisibleGame = Omit<Game, 'seed' | 'nextId' | 'result' | 'shuffles'>

const NO_MOVING: ReadonlySet<number> = new Set()

const SPECIAL_SCORES: Readonly<Record<Special, number>> = {
  horizontal: 8,
  vertical: 8,
  wrapped: 12,
  bomb: 16,
  fish: 10,
}

export function seedForRun(levelSeed: number, split: SimulationSplit, run: number): number {
  if (!Number.isSafeInteger(run) || run < 0) throw new RangeError('Run index must be a nonnegative integer')
  const offset = split === 'evaluation' ? EVALUATION_SEED_OFFSET : CALIBRATION_SEED_OFFSET
  return (levelSeed + offset + run) >>> 0
}

function neighbors(index: number): number[] {
  const column = index % size
  const result: number[] = []
  if (column > 0) result.push(index - 1)
  if (column + 1 < size) result.push(index + 1)
  if (index >= size) result.push(index - size)
  if (index + size < size * size) result.push(index + size)
  return result
}

function layerScore(game: VisibleGame, index: number): number {
  const jelly = game.jelly[index] ?? 0
  const frosting = game.frosting[index] ?? 0
  const overlay = game.overlay[index] ?? 0
  const chocolate = game.chocolate[index] === true ? 4 : 0
  return jelly * 2 + frosting * 2 + overlay + chocolate
}

function candidateCommands(game: VisibleGame): readonly SwapCommand[] {
  const commands: SwapCommand[] = []
  const last = game.board.length - 1
  for (let index = 0; index <= last; index++) {
    const occupant = game.board[index]
    if (!occupant || game.overlay[index] || isTemporaryWrapped(occupant)) continue
    const first: OccupantReference = { index, id: occupant.id }
    const column = index % size
    const targets: number[] = []
    if (column + 1 < size) targets.push(index + 1)
    if (index + size <= last) targets.push(index + size)
    for (const partnerIndex of targets) {
      const partner = game.board[partnerIndex]
      if (!partner) continue
      const command: SwapCommand = { first, second: { index: partnerIndex, id: partner.id } }
      if (validateCommand(game as Game, NO_MOVING, command, size)) commands.push(command)
    }
  }
  return commands
}

function scoreCommand(game: VisibleGame, command: SwapCommand): number {
  const { first, second } = command
  const left = game.board[first.index]
  const right = game.board[second.index]
  if (!left || !right) return Number.NEGATIVE_INFINITY
  const board = [...game.board]
  board[first.index] = right
  board[second.index] = left
  const postSwap: VisibleGame = { ...game, board }
  let score = 0
  const scoredLayers = new Set<number>()
  if (left.special || right.special) score += SPECIAL_SCORES[left.special ?? right.special ?? 'horizontal']
  for (const group of groups(board, size)) {
    score += group.cells.length
    if (group.special) score += 10
    for (const cell of group.cells) {
      const occupant = board[cell]
      if (game.remaining > 0 && occupant && occupant.color === game.level.targetColor && !occupant.licorice && occupant.special !== 'bomb') score += 5
    }
    const affected = new Set<number>(group.cells)
    for (const cell of group.cells) {
      for (const neighbor of neighbors(cell)) {
        if (postSwap.frosting[neighbor] || postSwap.chocolate[neighbor] || postSwap.overlay[neighbor] || postSwap.board[neighbor]?.licorice) affected.add(neighbor)
      }
    }
    for (const cell of affected) {
      if (scoredLayers.has(cell)) continue
      scoredLayers.add(cell)
      score += layerScore(postSwap, cell)
    }
  }
  if (left.special) score += SPECIAL_SCORES[left.special]
  if (right.special) score += SPECIAL_SCORES[right.special]
  return score
}

function precedes(left: SwapCommand, right: SwapCommand): boolean {
  if (left.first.index !== right.first.index) return left.first.index < right.first.index
  return left.second.index < right.second.index
}

/** Reads visible game state only. VisibleGame has no seed, nextRandom, or future board. */
export function chooseMove(game: VisibleGame): SwapCommand | undefined {
  let best: SwapCommand | undefined
  let bestScore = Number.NEGATIVE_INFINITY
  for (const command of candidateCommands(game)) {
    const score = scoreCommand(game, command)
    if (!best || score > bestScore || (score === bestScore && precedes(command, best))) {
      best = command
      bestScore = score
    }
  }
  return best
}

function runAttempt(level: Level, seed: number): RunOutcome {
  let game = createGame(seed, level)
  while (game.status === 'playing' && game.moves > 0) {
    const command = chooseMove(game)
    if (!command) break
    const next = move(game, command.first.index, command.second.index).game
    if (next === game) break
    game = next
  }
  const result = attemptResult(game)
  const objectives = objectiveState(game)
  return {
    won: game.status === 'won',
    movesUsed: level.moves - result.movesRemaining,
    score: result.score,
    stars: result.stars,
    shuffles: game.shuffles,
    objectiveShortfall: objectiveShortfall(objectives),
  }
}

function validateRuns(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1 || value > MAX_RUNS_PER_SPLIT) throw new RangeError(`${label} must be an integer from 1 to ${MAX_RUNS_PER_SPLIT}`)
  return value
}

function runSplit(level: Level, split: SimulationSplit, runs: number): SimulationReport {
  let wins = 0
  let movesUsed = 0
  let score = 0
  let stars = 0
  let shuffles = 0
  let shortfall = 0
  const total = objectiveTotal(level)
  for (let run = 0; run < runs; run++) {
    const outcome = runAttempt(level, seedForRun(level.seed, split, run))
    if (outcome.won) wins++
    movesUsed += outcome.movesUsed
    score += outcome.score
    stars += outcome.stars
    shuffles += outcome.shuffles
    shortfall += outcome.objectiveShortfall
  }
  const meanObjectiveShortfall = shortfall / runs
  return {
    split,
    runs,
    wins,
    winRate: wins / runs,
    meanMovesUsed: movesUsed / runs,
    meanScore: score / runs,
    meanStars: stars / runs,
    meanShuffles: shuffles / runs,
    meanObjectiveShortfall,
    meanObjectiveCompletion: total > 0 ? Math.max(0, Math.min(1, 1 - meanObjectiveShortfall / total)) : 1,
    meanAttemptsPerWin: wins > 0 ? runs / wins : null,
  }
}

export function runCalibration(level: Level, options: SimulationOptions = {}): CalibrationReport {
  const calibrationRuns = validateRuns(options.calibrationRuns ?? 20, 'Calibration runs')
  const evaluationRuns = validateRuns(options.evaluationRuns ?? 20, 'Evaluation runs')
  return {
    calibration: runSplit(level, 'calibration', calibrationRuns),
    evaluation: runSplit(level, 'evaluation', evaluationRuns),
  }
}
