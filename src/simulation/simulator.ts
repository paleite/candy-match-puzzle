import { planColorBombActivation } from '../domain/color-bomb'
import { planCombination } from '../domain/combinations'
import { type Board, type BoardOccupant, createGame, type Game, isCandy, move } from '../domain/core'
import { areaCells, stripeCells } from '../domain/effects'
import { canBeRemovedByEffect } from '../domain/eligibility'
import { geometryOfTopology } from '../domain/geometry'
import { type SwapCommand } from '../domain/interaction'
import { compareCommands, legalCommands } from '../domain/legal-commands'
import { attemptResult, objectiveShortfall, objectiveState, objectiveTotal } from '../domain/scoring'
import { fishCandidates, matchDamageEffect } from '../domain/special-effects'
import { groups, type MatchGroup, type Special } from '../domain/specials'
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
  /** Runs whose authoritative game ended with status failed (opening, shuffle, or resolution-budget exhaustion). */
  engineFailures: number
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

type RunOutcome = Readonly<{ won: boolean; engineFailed: boolean; movesUsed: number; score: number; stars: number; shuffles: number; objectiveShortfall: number }>

/** Visible state only. Seed, item RNG, next ID, attempt result, and shuffle count are not readable. */
type VisibleGame = Omit<Game, 'seed' | 'itemRng' | 'nextId' | 'result' | 'shuffles'>

const SPECIAL_SCORES: Readonly<Record<Special, number>> = {
  horizontal: 8,
  vertical: 8,
  wrapped: 12,
  bomb: 16,
  fish: 10,
}

const TARGET_COLOR_SCORE = 5
const SPECIAL_CREATION_SCORE = 10
const LAYER_SCORES = { jelly: 2, frosting: 2, overlay: 1, chocolate: 4 } as const

type DamageCell = { occupant: BoardOccupant | null; jelly: number; frosting: number; overlay: number; chocolate: boolean }

type DamageTracker = {
  direct: (index: number, suppressedActivation?: ReadonlySet<number>) => number
  adjacent: (index: number) => number
  convert: (index: number, special: Special) => void
  occupantAt: (index: number) => BoardOccupant | null
}

/** Immediate visible damage accounting: layers removed, occupants lost and specials activated. */
function createDamageTracker(game: VisibleGame, board: Board): DamageTracker {
  const cells = new Map<number, DamageCell>()
  const activated = new Set<number>()
  let remaining = Math.max(0, game.remaining)
  const cellAt = (index: number): DamageCell => {
    const existing = cells.get(index)
    if (existing) return existing
    const created: DamageCell = {
      occupant: board[index] ?? null,
      jelly: game.jelly[index] ?? 0,
      frosting: game.frosting[index] ?? 0,
      overlay: game.overlay[index] ?? 0,
      chocolate: game.chocolate[index] === true,
    }
    cells.set(index, created)
    return created
  }
  // Mirrors executeEffects activation eligibility: unlocked, unactivated, unsuppressed specials.
  const activate = (cell: DamageCell, suppressed?: ReadonlySet<number>): number => {
    const occupant = cell.occupant
    if (!isCandy(occupant) || !occupant.special || cell.overlay > 0 || activated.has(occupant.id) || (suppressed?.has(occupant.id) ?? false)) return 0
    activated.add(occupant.id)
    return SPECIAL_SCORES[occupant.special]
  }
  return {
    direct(index, suppressed) {
      const cell = cellAt(index)
      let score = 1 + activate(cell, suppressed)
      if (cell.overlay > 0) {
        cell.overlay -= 1
        score += LAYER_SCORES.overlay
      } else if (cell.occupant && canBeRemovedByEffect(cell.occupant)) {
        const occupant = cell.occupant
        cell.occupant = null
        if (isCandy(occupant) && !occupant.licorice && occupant.special !== 'bomb' && occupant.color === game.level.targetColor && remaining > 0) {
          remaining -= 1
          score += TARGET_COLOR_SCORE
        }
      }
      if (cell.frosting > 0) {
        cell.frosting -= 1
        score += LAYER_SCORES.frosting
      }
      if (cell.chocolate) {
        cell.chocolate = false
        score += LAYER_SCORES.chocolate
      }
      if (cell.jelly > 0) {
        cell.jelly -= 1
        score += LAYER_SCORES.jelly
      }
      return score
    },
    adjacent(index) {
      const cell = cellAt(index)
      let score = 0
      const occupant = cell.occupant
      if (isCandy(occupant) && occupant.licorice) {
        cell.occupant = null
        if (cell.jelly > 0) {
          cell.jelly -= 1
          score += LAYER_SCORES.jelly
        }
      }
      if (cell.frosting > 0) {
        cell.frosting -= 1
        score += LAYER_SCORES.frosting
      }
      if (cell.chocolate) {
        cell.chocolate = false
        score += LAYER_SCORES.chocolate
      }
      return score
    },
    convert(index, special) {
      const cell = cellAt(index)
      const occupant = cell.occupant
      if (!isCandy(occupant)) return
      cell.occupant = { id: occupant.id, color: occupant.color, special }
    },
    occupantAt(index) {
      return cellAt(index).occupant
    },
  }
}

/** Read-only first-hit value of one cell, used for deterministic Fish target averages. */
function cellPotential(view: Game, board: Board, index: number): number {
  const occupant = board[index]
  const overlay = view.overlay[index] ?? 0
  let value = 1
  if (overlay > 0) value += LAYER_SCORES.overlay
  else if (occupant && isCandy(occupant) && canBeRemovedByEffect(occupant)) {
    if (occupant.special) value += SPECIAL_SCORES[occupant.special]
    if (!occupant.licorice && occupant.special !== 'bomb' && occupant.color === view.level.targetColor && view.remaining > 0) value += TARGET_COLOR_SCORE
  }
  if ((view.frosting[index] ?? 0) > 0) value += LAYER_SCORES.frosting
  if (view.chocolate[index] === true) value += LAYER_SCORES.chocolate
  if ((view.jelly[index] ?? 0) > 0) value += LAYER_SCORES.jelly
  return value
}

function fishImpactCells(view: Game, board: Board, target: number, impact: Special | undefined): readonly number[] {
  const geometry = geometryOfTopology(view.level.topology)
  if (impact === 'horizontal' || impact === 'vertical') {
    return stripeCells(board, geometry.columns, target, impact, geometry.rows).filter(index => view.level.topology.playable[index])
  }
  if (impact === 'wrapped') return areaCells(geometry.rows, geometry.columns, target, 2).filter(index => view.level.topology.playable[index])
  return [target]
}

/** Deterministic expectation over the visible Fish candidate tier; consumes no RNG. */
function fishTargetValue(view: Game, board: Board, excluded: ReadonlySet<number>, impact?: Special): number {
  const candidates = fishCandidates(view, excluded)
  if (!candidates.length) return 0
  let total = 0
  for (const target of candidates) {
    let targetValue = 0
    for (const cell of fishImpactCells(view, board, target, impact)) targetValue += cellPotential(view, board, cell)
    total += targetValue
  }
  return total / candidates.length
}

function scoreMatchGroups(
  view: Game,
  tracker: DamageTracker,
  matchGroups: readonly MatchGroup[],
  suppressed?: ReadonlySet<number>,
): number {
  let score = 0
  for (const group of matchGroups) {
    if (group.special) score += SPECIAL_CREATION_SCORE
    const effect = matchDamageEffect(view, group.cells)
    for (const index of effect.cells) score += tracker.direct(index, suppressed)
    for (const index of effect.adjacent ?? []) score += tracker.adjacent(index)
  }
  return score
}

/**
 * Special-special combinations resolve before ordinary matches and anchor
 * destination-dependent footprints (stripes, wrapped blast, wrapped+stripe)
 * at the second command cell. Score the exact planned geometry, conversions,
 * pending wrapped blast and Fish expectations from visible state only.
 */
function scoreCombination(view: Game, command: SwapCommand, tracker: DamageTracker): number {
  const board = view.board
  const left = board[command.first.index]
  const right = board[command.second.index]
  if (!isCandy(left) || !isCandy(right) || !left.special || !right.special) return Number.NEGATIVE_INFINITY
  let score = SPECIAL_SCORES[left.special] + SPECIAL_SCORES[right.special]
  const plan = planCombination(view, command.first.index, command.second.index)
  const suppressed = new Set([left.id, right.id])
  const conversionCells = new Set<number>()
  const conversionIndices: number[] = []
  for (const conversion of plan.conversions) {
    const index = board.findIndex(occupant => occupant?.id === conversion.occupantId)
    if (index >= 0) conversionCells.add(index)
    conversionIndices.push(index)
  }
  for (const footprint of plan.footprints) {
    for (const index of footprint) {
      if (conversionCells.has(index)) continue
      score += tracker.direct(index, suppressed)
    }
  }
  for (const [offset, conversion] of plan.conversions.entries()) {
    const index = conversionIndices[offset]!
    if (index < 0) continue
    tracker.convert(index, conversion.special)
    score += tracker.direct(index)
  }
  for (const _request of plan.temporaryWrapped) score += SPECIAL_SCORES.wrapped
  if (plan.fish.length) {
    const excluded = new Set([command.first.index, command.second.index])
    const impact = plan.fish.find(entry => entry !== undefined)
    score += fishTargetValue(view, board, excluded, impact) * plan.fish.length
  }
  return score
}

function scoreCommand(game: VisibleGame, command: SwapCommand, view: Game): number {
  const { first, second } = command
  const left = game.board[first.index]
  const right = game.board[second.index]
  if (!isCandy(left) || !isCandy(right)) return Number.NEGATIVE_INFINITY
  const board = [...game.board]
  board[first.index] = right
  board[second.index] = left
  view.board = board
  const tracker = createDamageTracker(view, board)
  if (left.special && right.special) return scoreCombination(view, command, tracker)
  const geometry = geometryOfTopology(game.level.topology)
  const matchGroups = groups(board, geometry.columns, geometry.rows)
  const special = left.special ?? right.special
  const specialIndex = left.special ? second.index : first.index
  const bomb = special === 'bomb' ? (left.special === 'bomb' ? left : right) : undefined
  const suppressedMatch = bomb ? new Set([bomb.id]) : undefined
  let score = scoreMatchGroups(view, tracker, matchGroups, suppressedMatch)
  if (special) {
    const partner = left.special ? right : left
    if (special === 'bomb') {
      // Color Bomb activation is deferred after match resolution but always runs.
      score += SPECIAL_SCORES.bomb
      const plan = planColorBombActivation(view, specialIndex, partner.color)
      const targetIds = new Set(plan.targetIds)
      const suppress = new Set([plan.occupantId])
      if (tracker.occupantAt(specialIndex)?.id === plan.occupantId) score += tracker.direct(specialIndex, suppress)
      for (const [index, occupant] of board.entries()) {
        if (!occupant || !targetIds.has(occupant.id)) continue
        if (tracker.occupantAt(index)?.id !== occupant.id) continue
        score += tracker.direct(index, suppress)
      }
    } else if (special === 'fish') {
      // Fish activates even without a match; a match activation already scored its cell.
      if (!matchGroups.some(group => group.cells.includes(specialIndex))) score += tracker.direct(specialIndex)
      const excluded = new Set<number>([specialIndex, ...matchGroups.flatMap(group => group.cells)])
      score += fishTargetValue(view, board, excluded)
    }
  }
  return score
}

/** Reads visible game state only. VisibleGame has no seed, item RNG, next ID, or future board. */
export function chooseMove(game: VisibleGame): SwapCommand | undefined {
  let best: SwapCommand | undefined
  let bestScore = Number.NEGATIVE_INFINITY
  let previous: SwapCommand | undefined
  let previousScore = 0
  // One structural visible-state view per search. Copy only visible fields so
  // planners cannot reach seed, itemRng, nextId, result or shuffles.
  const view = {
    board: game.board,
    level: game.level,
    jelly: game.jelly,
    frosting: game.frosting,
    chocolate: game.chocolate,
    overlay: game.overlay,
    features: game.features,
    lastSwap: game.lastSwap,
    moves: game.moves,
    remaining: game.remaining,
    score: game.score,
    status: game.status,
    matchEligibility: game.matchEligibility,
    lifecycle: game.lifecycle,
    boardAllIdle: game.boardAllIdle,
  } as unknown as Game
  for (const command of legalCommands(game)) {
    const left = game.board[command.first.index]
    const right = game.board[command.second.index]
    // Every non-combination swap's visible outcome is direction-symmetric;
    // legalCommands emits each pair's reverse immediately after its canonical
    // command, so reuse the score for that reverse instead of recomputing it.
    const directional = isCandy(left) && isCandy(right) && !!(left.special && right.special)
    const reverseOfPrevious = previous !== undefined
      && previous.first.index === command.second.index && previous.first.id === command.second.id
      && previous.second.index === command.first.index && previous.second.id === command.first.id
    const score = reverseOfPrevious && !directional ? previousScore : scoreCommand(game, command, view)
    previous = command
    previousScore = score
    if (!best || score > bestScore || (score === bestScore && compareCommands(command, best) < 0)) {
      best = command
      bestScore = score
    }
  }
  return best
}

export function seedForRun(levelSeed: number, split: SimulationSplit, run: number): number {
  if (!Number.isSafeInteger(run) || run < 0) throw new RangeError('Run index must be a nonnegative integer')
  const offset = split === 'evaluation' ? EVALUATION_SEED_OFFSET : CALIBRATION_SEED_OFFSET
  return (levelSeed + offset + run) >>> 0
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
    engineFailed: game.status === 'failed',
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
  let engineFailures = 0
  let movesUsed = 0
  let score = 0
  let stars = 0
  let shuffles = 0
  let shortfall = 0
  const total = objectiveTotal(level)
  for (let run = 0; run < runs; run++) {
    const outcome = runAttempt(level, seedForRun(level.seed, split, run))
    if (outcome.won) wins++
    if (outcome.engineFailed) engineFailures++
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
    engineFailures,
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
