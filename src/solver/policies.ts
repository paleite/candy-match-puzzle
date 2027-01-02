import { type Game } from '../domain/core'
import { type SwapCommand } from '../domain/interaction'
import { compareCommands, legalCommands } from '../domain/legal-commands'
import { nextRandom } from '../domain/random'
import { resolveSwapTurn } from '../domain/recording'
import {
  type CombinationEvaluation,
  comboKindOfMove,
  evaluateVisibleCommand,
  progressionUnitsFromStates,
  specialPairPotential,
  syntheticScenario,
  totalProgressUnits,
  type VisibleEvaluation,
  type VisiblePolicyGame,
  visiblePolicyState,
} from './policy-scoring'

export const ASSESSED_POLICY_NAMES = ['random', 'special', 'combination'] as const
export type AssessedPolicyName = typeof ASSESSED_POLICY_NAMES[number]

export const POLICY_VERSION = 1

export type CombinationParameters = Readonly<{
  samples: number
  setupDepth: number
  beamWidth: number
}>

export const DEFAULT_COMBINATION_PARAMETERS: CombinationParameters = {
  samples: 2,
  setupDepth: 2,
  beamWidth: 4,
}

export type PolicyChoice = Readonly<{
  command: SwapCommand | undefined
  randomState: number
  searchCost: number
  mode: 'ordinary' | 'immediate-combo' | 'setup'
}>

export type PolicyDecisionOptions = Readonly<{
  turn: number
  combination?: Partial<CombinationParameters>
}>

function validateCount(value: number, minimum: number, maximum: number, label: string): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) throw new RangeError(`${label} must be an integer from ${minimum} to ${maximum}`)
  return value
}

export function normalizeCombinationParameters(input: Partial<CombinationParameters> = {}): CombinationParameters {
  return {
    samples: validateCount(input.samples ?? DEFAULT_COMBINATION_PARAMETERS.samples, 1, 8, 'samples'),
    setupDepth: validateCount(input.setupDepth ?? DEFAULT_COMBINATION_PARAMETERS.setupDepth, 2, 3, 'setupDepth'),
    beamWidth: validateCount(input.beamWidth ?? DEFAULT_COMBINATION_PARAMETERS.beamWidth, 1, 8, 'beamWidth'),
  }
}

function noCommand(randomState: number, searchCost = 0): PolicyChoice {
  return { command: undefined, randomState, searchCost, mode: 'ordinary' }
}

export function chooseRandomPolicy(state: VisiblePolicyGame, randomState: number): PolicyChoice {
  const commands = [...legalCommands(state)]
  if (!commands.length) return noCommand(randomState)
  const [value, nextState] = nextRandom(randomState)
  const index = Math.min(commands.length - 1, Math.max(0, Math.floor(value * commands.length)))
  return { command: commands[index], randomState: nextState, searchCost: commands.length, mode: 'ordinary' }
}

function chooseBestByScore(
  state: VisiblePolicyGame,
  commands: readonly SwapCommand[],
  score: (evaluation: VisibleEvaluation) => number,
): { command: SwapCommand; evaluation: VisibleEvaluation } {
  let bestCommand = commands[0]!
  let bestEvaluation = evaluateVisibleCommand(state, bestCommand)
  let bestScore = score(bestEvaluation)
  for (const command of commands.slice(1)) {
    const evaluation = evaluateVisibleCommand(state, command)
    const candidateScore = score(evaluation)
    if (candidateScore > bestScore || (candidateScore === bestScore && compareCommands(command, bestCommand) < 0)) {
      bestCommand = command
      bestEvaluation = evaluation
      bestScore = candidateScore
    }
  }
  return { command: bestCommand, evaluation: bestEvaluation }
}

export function chooseSpecialPolicy(state: VisiblePolicyGame, randomState: number): PolicyChoice {
  const commands = [...legalCommands(state)]
  if (!commands.length) return noCommand(randomState)
  const { command, evaluation } = chooseBestByScore(state, commands, candidate => candidate.specialScore)
  const combo = evaluation.combo !== undefined || comboKindOfMove(state, command) !== undefined
  return {
    command,
    randomState,
    searchCost: commands.length,
    mode: combo ? 'immediate-combo' : 'ordinary',
  }
}

function swappedVisible(state: VisiblePolicyGame, command: SwapCommand): VisiblePolicyGame | undefined {
  const board = [...state.board]
  const left = board[command.first.index]
  const right = board[command.second.index]
  if (!left || !right) return undefined
  board[command.first.index] = right
  board[command.second.index] = left
  return { ...state, board }
}

type SearchCounter = { cost: number }

function movesProgressValue(progress: Parameters<typeof totalProgressUnits>[0]): number {
  return totalProgressUnits(progress) * 100
}

function comboScore(combo: CombinationEvaluation): number {
  return combo.score
}

function futureComboSearch(
  game: Game,
  movesLeft: number,
  parameters: CombinationParameters,
  counter: SearchCounter,
): { value: number; comboValue: number; progressValue: number; movesToCombo: number } {
  const state = game.status === 'playing' ? visiblePolicyState(game) : undefined
  if (!state) return { value: 0, comboValue: 0, progressValue: 0, movesToCombo: 0 }
  const commands = [...legalCommands(state)]
  counter.cost += commands.length
  if (!commands.length) return { value: 0, comboValue: 0, progressValue: 0, movesToCombo: 0 }
  const evaluated = commands.map(command => ({ command, evaluation: evaluateVisibleCommand(state, command) }))
  counter.cost += commands.length
  const combos = evaluated.filter(entry => entry.evaluation.combo !== undefined)
  if (combos.length) {
    let best = combos[0]!
    for (const entry of combos.slice(1)) {
      const bestScore = comboScore(best.evaluation.combo!)
      const entryScore = comboScore(entry.evaluation.combo!)
      if (entryScore > bestScore || (entryScore === bestScore && compareCommands(entry.command, best.command) < 0)) best = entry
    }
    const combo = best.evaluation.combo!
    const progressValue = movesProgressValue(combo.progress)
    return { value: combo.score + progressValue, comboValue: combo.score, progressValue, movesToCombo: 1 }
  }
  if (movesLeft <= 1) return { value: 0, comboValue: 0, progressValue: 0, movesToCombo: 0 }

  const ranked = evaluated.map(entry => {
    const swapped = swappedVisible(state, entry.command)
    const potential = swapped ? specialPairPotential(swapped) : 0
    return { ...entry, rank: entry.evaluation.combinationScore + potential }
  }).sort((left, right) => right.rank - left.rank || compareCommands(left.command, right.command))
  let best: { value: number; comboValue: number; progressValue: number; movesToCombo: number } = { value: 0, comboValue: 0, progressValue: 0, movesToCombo: 0 }
  for (const entry of ranked.slice(0, parameters.beamWidth)) {
    const resolved = resolveSwapTurn(game, entry.command)
    counter.cost += 1
    if (resolved.game.status === 'failed') continue
    const after = visiblePolicyState(resolved.game)
    const progress = progressionUnitsFromStates(state, after)
    const progressValue = movesProgressValue(progress)
    if (resolved.game.status === 'won') {
      const value = 1_000_000 + progressValue
      if (value > best.value) best = { value, comboValue: 1_000_000, progressValue, movesToCombo: 1 }
      continue
    }
    const future = futureComboSearch(resolved.game, movesLeft - 1, parameters, counter)
    if (!future.comboValue) {
      if (progressValue > best.value) best = { value: progressValue, comboValue: 0, progressValue, movesToCombo: 0 }
      continue
    }
    const value = future.comboValue + future.progressValue + progressValue
    if (value > best.value) best = { value, comboValue: future.comboValue, progressValue: future.progressValue + progressValue, movesToCombo: future.movesToCombo + 1 }
  }
  return best
}

function scenarioSeeds(randomState: number, turn: number, count: number): { seeds: readonly number[]; nextRandomState: number } {
  const [value, nextState] = nextRandom(randomState)
  const base = Math.floor(value * 0x100000000) >>> 0
  const seeds = Array.from({ length: count }, (_, index) =>
    (base + Math.imul(index + 1, 0x9e3779b1) + Math.imul(turn + 1, 0x85ebca6b)) >>> 0)
  return { seeds, nextRandomState: nextState }
}

const SETUP_MOVE_PENALTY = 220
const NON_COMBO_CREATION_BONUS = 300

function creationTotal(evaluation: VisibleEvaluation): number {
  return (evaluation.creations.horizontal ?? 0) * 0.8
    + (evaluation.creations.vertical ?? 0) * 0.8
    + (evaluation.creations.wrapped ?? 0) * 1.5
    + (evaluation.creations.bomb ?? 0) * 2
    + (evaluation.creations.fish ?? 0) * 1.2
}

function evaluateCandidate(
  state: VisiblePolicyGame,
  command: SwapCommand,
  evaluation: VisibleEvaluation,
  scenarios: readonly Game[],
  parameters: CombinationParameters,
  counter: SearchCounter,
): { value: number; foundCombo: boolean } {
  let total = 0
  let valid = 0
  let foundCombo = false
  for (const scenario of scenarios) {
    let resolved
    try {
      resolved = resolveSwapTurn(scenario, command)
    } catch {
      continue
    }
    counter.cost += 1
    if (resolved.game.status === 'failed') continue
    valid += 1
    const after = visiblePolicyState(resolved.game)
    const progress = progressionUnitsFromStates(state, after)
    const progressValue = movesProgressValue(progress)
    const creationValue = creationTotal(evaluation) * NON_COMBO_CREATION_BONUS
    if (resolved.game.status === 'won') {
      total += 1_000_000 + progressValue + creationValue
      continue
    }
    const future = futureComboSearch(resolved.game, parameters.setupDepth - 1, parameters, counter)
    if (future.comboValue > 0) {
      foundCombo = true
      total += future.comboValue + future.progressValue + progressValue + creationValue - SETUP_MOVE_PENALTY * future.movesToCombo
    } else {
      total += progressValue + creationValue
    }
  }
  if (!valid) return { value: Number.NEGATIVE_INFINITY, foundCombo: false }
  return { value: total / valid, foundCombo }
}

export function chooseCombinationPolicy(
  state: VisiblePolicyGame,
  randomState: number,
  options: PolicyDecisionOptions,
): PolicyChoice {
  const commands = [...legalCommands(state)]
  if (!commands.length) return noCommand(randomState)
  const parameters = normalizeCombinationParameters(options.combination)
  const { seeds, nextRandomState } = scenarioSeeds(randomState, options.turn, parameters.samples)
  const evaluated = commands.map(command => ({ command, evaluation: evaluateVisibleCommand(state, command) }))
  const combos = evaluated.filter(entry => entry.evaluation.combo !== undefined)
  const counter: SearchCounter = { cost: evaluated.length + commands.length }
  if (combos.length) {
    let best = combos[0]!
    for (const entry of combos.slice(1)) {
      const bestScore = comboScore(best.evaluation.combo!)
      const entryScore = comboScore(entry.evaluation.combo!)
      if (entryScore > bestScore || (entryScore === bestScore && compareCommands(entry.command, best.command) < 0)) best = entry
    }
    return {
      command: best.command,
      randomState: nextRandomState,
      searchCost: counter.cost,
      mode: 'immediate-combo',
    }
  }

  const scenarios = seeds.map(seed => syntheticScenario(state, seed))
  const ranked = evaluated.map(entry => {
    const swapped = swappedVisible(state, entry.command)
    const potential = swapped ? specialPairPotential(swapped) : 0
    return { ...entry, rank: entry.evaluation.combinationScore + potential }
  }).sort((left, right) => right.rank - left.rank || compareCommands(left.command, right.command))
  let best: { command: SwapCommand; value: number; foundCombo: boolean } | undefined
  for (const entry of ranked.slice(0, parameters.beamWidth)) {
    const result = evaluateCandidate(state, entry.command, entry.evaluation, scenarios, parameters, counter)
    if (result.value === Number.NEGATIVE_INFINITY) continue
    if (!best || result.value > best.value || (result.value === best.value && compareCommands(entry.command, best.command) < 0)) {
      best = { command: entry.command, value: result.value, foundCombo: result.foundCombo }
    }
  }
  if (!best) return noCommand(randomState, counter.cost)
  return {
    command: best.command,
    randomState: nextRandomState,
    searchCost: counter.cost,
    mode: best.foundCombo ? 'setup' : 'ordinary',
  }
}

/** Visible-only policy entry point. Hidden RNG/seed/allocation fields are absent from `state`. */
export function choosePolicyCommand(
  policy: AssessedPolicyName,
  state: VisiblePolicyGame,
  randomState: number,
  options: PolicyDecisionOptions,
): PolicyChoice {
  if (policy === 'random') return chooseRandomPolicy(state, randomState)
  if (policy === 'special') return chooseSpecialPolicy(state, randomState)
  return chooseCombinationPolicy(state, randomState, options)
}
