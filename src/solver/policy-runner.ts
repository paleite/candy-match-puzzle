import { snapshotFromGame } from '../campaign/game-state'
import { createGame, type Game } from '../domain/core'
import type { SwapCommand } from '../domain/interaction'
import type { PresentationEvent } from '../domain/presentation'
import { resolveSwapTurn } from '../domain/recording'
import { type AttemptResult,attemptResult, objectiveShortfall, objectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { MAX_RUNS_PER_SPLIT, seedForRun, type SimulationSplit } from '../simulation/simulator'
import { levelFingerprint, stableDigest } from '../verification/fingerprint'
import {
  ASSESSED_POLICY_NAMES,
  type AssessedPolicyName,
  choosePolicyCommand,
  type CombinationParameters,
  normalizeCombinationParameters,
  POLICY_VERSION,
} from './policies'
import {
  type ComboKind,
  comboKindOfMove,
  countsFromRecord,
  type ObjectiveProgress,
  objectiveUnits,
  progressionUnitsFromStates,
  SPECIAL_TYPES,
  type SpecialCounts,
  visiblePolicyState,
} from './policy-scoring'

export type PolicyAttemptStatus = 'won' | 'lost' | 'engineFailure' | 'timeout' | 'inconclusive'

export type PolicyMoveRecord = Readonly<{
  kind: 'swap'
  command: SwapCommand
  axis: 'horizontal' | 'vertical'
  firstIndex: number
  secondIndex: number
  activationOrigin: number
  accepted: boolean
  comboKind?: ComboKind
}>

export type PolicyAttempt = Readonly<{
  policy: AssessedPolicyName
  run: number
  seed: number
  decisionSeed: number
  decisionSeedIndex: number
  openingDigest: string
  status: PolicyAttemptStatus
  won: boolean
  movesUsed: number
  movesLeft: number
  spareMoves: number | null
  score: number
  stars: number
  remaining: number
  objective: Readonly<{ targetRemaining: number; jellyRemaining: number; frostingRemaining: number }>
  objectiveShortfall: number
  shuffles: number
  searchCost: number
  commands: readonly PolicyMoveRecord[]
  finalDigest: string
  rngDigest: string
  creationsByType: SpecialCounts
  conversionsByType: SpecialCounts
  activationsByType: SpecialCounts
  comboActivations: number
  comboTypes: Readonly<Partial<Record<ComboKind, number>>>
  setupAttempts: number
  setupConversions: number
  comboObjectiveProgress: number
  error?: string
}>

export type PolicyOpeningReport = Readonly<{
  run: number
  seed: number
  openingDigest: string
  policies: Readonly<Partial<Record<AssessedPolicyName, Readonly<{
    attempts: number
    valid: number
    wins: number
    winRate: number | null
    decisionOutcomes: readonly (0 | 1 | null)[]
    decisionOutcomeSpread: number
    wilson95: readonly [number, number]
  }>>>>
}>

export type PolicySummary = Readonly<{
  policy: AssessedPolicyName
  attempts: number
  validAttempts: number
  wins: number
  losses: number
  engineFailures: number
  timeouts: number
  inconclusive: number
  winRate: number | null
  winRateOfAllAttempts: number
  medianSpareMovesOnWins: number | null
  meanSpareMovesOnWins: number | null
  overHalfLeftWins: number
  shareOfValidAttemptsWithOverHalfLeft: number | null
  shareOfWinsWithOverHalfLeft: number | null
  openingWinRateMean: number | null
  openingWinRateStdDev: number | null
  openingWinRateStdError: number | null
  totalSearchCost: number
  meanSearchCost: number
  creationsByType: SpecialCounts
  conversionsByType: SpecialCounts
  activationsByType: SpecialCounts
  comboActivations: number
  setupAttempts: number
  setupConversions: number
  movesSpent: number
  comboObjectiveProgress: number
  progressPerCombo: number | null
  comboTypes: Readonly<Partial<Record<ComboKind, number>>>
}>

export type PolicyPairReport = Readonly<{
  left: AssessedPolicyName
  right: AssessedPolicyName
  pairedAttempts: number
  validPairs: number
  bothWins: number
  leftOnlyWins: number
  rightOnlyWins: number
  neitherWins: number
}>

export type PolicyLevelReport = Readonly<{
  level: string
  levelFingerprint: string
  moves: number
  openings: readonly PolicyOpeningReport[]
  policies: Readonly<Partial<Record<AssessedPolicyName, PolicySummary>>>
  pairs: readonly PolicyPairReport[]
  attempts: readonly PolicyAttempt[]
}>

export type PolicyAssessmentOptions = Readonly<{
  split: SimulationSplit
  start?: number
  runs: number
  decisionSeeds?: number
  policies?: readonly AssessedPolicyName[]
  combination?: Partial<CombinationParameters>
  maxSearchCost?: number
  revision?: string
  engineFingerprint?: string
  sourceFingerprint?: string
}>

export type PolicyAssessmentReport = Readonly<{
  schemaVersion: 1
  policyVersion: number
  seedAware: false
  revision: string
  engineFingerprint: string
  sourceFingerprint?: string
  split: SimulationSplit
  start: number
  runs: number
  decisionSeeds: number
  policies: readonly AssessedPolicyName[]
  parameters: Readonly<{
    combination: CombinationParameters
    maxSearchCost: number | null
  }>
  levels: readonly PolicyLevelReport[]
}>

function validateInteger(value: number, minimum: number, maximum: number, label: string): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) throw new RangeError(`${label} must be an integer from ${minimum} to ${maximum}`)
  return value
}

function combineCounts(target: Record<string, number>, source: SpecialCounts): void {
  for (const special of SPECIAL_TYPES) target[special] = (target[special] ?? 0) + (source[special] ?? 0)
}

function combineComboTypes(target: Record<string, number>, source: Readonly<Partial<Record<ComboKind, number>>>): void {
  for (const [kind, count] of Object.entries(source)) {
    if (typeof count === 'number') target[kind] = (target[kind] ?? 0) + count
  }
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!
}

function wilson95(wins: number, total: number): readonly [number, number] {
  if (total <= 0) return [0, 1]
  const z = 1.959963984540054
  const probability = wins / total
  const denominator = 1 + (z * z) / total
  const center = (probability + (z * z) / (2 * total)) / denominator
  const margin = (z * Math.sqrt((probability * (1 - probability) + (z * z) / (4 * total)) / total)) / denominator
  return [Math.max(0, center - margin), Math.min(1, center + margin)]
}

function deriveDecisionSeed(seed: number, decisionIndex: number): number {
  return (seed ^ Math.imul(decisionIndex + 1, 0x9e3779b1)) >>> 0
}

type MutableEventCounts = {
  creations: Record<typeof SPECIAL_TYPES[number], number>
  conversions: Record<typeof SPECIAL_TYPES[number], number>
  activations: Record<typeof SPECIAL_TYPES[number], number>
}

function emptyEventCounts(): MutableEventCounts {
  return {
    creations: { horizontal: 0, vertical: 0, wrapped: 0, bomb: 0, fish: 0 },
    conversions: { horizontal: 0, vertical: 0, wrapped: 0, bomb: 0, fish: 0 },
    activations: { horizontal: 0, vertical: 0, wrapped: 0, bomb: 0, fish: 0 },
  }
}

/**
 * Count actual creations, conversions and activations by type from recorded
 * presentation events. A creation event is one in-place transformation even
 * when the created special reuses an existing occupant ID.
 */
function aggregateTurnEvents(events: readonly PresentationEvent[], counts: MutableEventCounts): void {
  for (const event of events) {
    if (event.kind === 'creation') counts.creations[event.special]++
    else if (event.kind === 'conversion') counts.conversions[event.special]++
    else if (event.kind === 'special') {
      // A wrapped activation emits a first and a delayed second blast event;
      // count the activation once (the first phase), not the follow-up blast.
      if (event.special === 'wrapped' && event.phase === 'second') continue
      counts.activations[event.special]++
    }
  }
}

export type PolicyEventSummary = Readonly<{
  creationsByType: SpecialCounts
  conversionsByType: SpecialCounts
  activationsByType: SpecialCounts
}>

/** Summarize actual creation, conversion and activation events without double-counting reused IDs. */
export function summarizePolicyEvents(events: readonly PresentationEvent[]): PolicyEventSummary {
  const counts = emptyEventCounts()
  aggregateTurnEvents(events, counts)
  return {
    creationsByType: countsFromRecord(counts.creations),
    conversionsByType: countsFromRecord(counts.conversions),
    activationsByType: countsFromRecord(counts.activations),
  }
}

function axisOf(command: SwapCommand, columns: number): 'horizontal' | 'vertical' {
  return Math.floor(command.first.index / columns) === Math.floor(command.second.index / columns) ? 'horizontal' : 'vertical'
}

function attemptRecord(
  policy: AssessedPolicyName,
  level: Level,
  run: number,
  seed: number,
  decisionSeed: number,
  decisionSeedIndex: number,
  openingDigest: string,
  game: Game,
  status: PolicyAttemptStatus,
  commands: readonly PolicyMoveRecord[],
  searchCost: number,
  eventCounts: MutableEventCounts,
  comboStats: { activations: number; types: Partial<Record<ComboKind, number>>; setupAttempts: number; setupConversions: number; progress: number },
  error?: string,
): PolicyAttempt {
  const result: AttemptResult = attemptResult(game)
  const objective = objectiveState(game)
  const movesLeft = result.movesRemaining
  const movesUsed = Math.max(0, level.moves - movesLeft)
  return {
    policy,
    run,
    seed,
    decisionSeed,
    decisionSeedIndex,
    openingDigest,
    status,
    won: status === 'won',
    movesUsed,
    movesLeft,
    spareMoves: status === 'won' ? movesLeft : null,
    score: result.score,
    stars: result.stars,
    remaining: game.remaining,
    objective: {
      targetRemaining: objective.targetRemaining,
      jellyRemaining: objective.jellyRemaining,
      frostingRemaining: objective.frostingRemaining,
    },
    objectiveShortfall: objectiveShortfall(objective),
    shuffles: game.shuffles,
    searchCost,
    commands,
    finalDigest: stableDigest({ snapshot: snapshotFromGame(game), status: game.status, result: game.result }),
    rngDigest: stableDigest({ seed: game.seed, itemRng: game.itemRng }),
    creationsByType: countsFromRecord(eventCounts.creations),
    conversionsByType: countsFromRecord(eventCounts.conversions),
    activationsByType: countsFromRecord(eventCounts.activations),
    comboActivations: comboStats.activations,
    comboTypes: { ...comboStats.types },
    setupAttempts: comboStats.setupAttempts,
    setupConversions: comboStats.setupConversions,
    comboObjectiveProgress: comboStats.progress,
    ...(error === undefined ? {} : { error }),
  }
}

function runAttempt(
  policy: AssessedPolicyName,
  level: Level,
  opening: Game,
  run: number,
  seed: number,
  decisionSeed: number,
  decisionSeedIndex: number,
  openingDigest: string,
  options: PolicyAssessmentOptions,
  combination: CombinationParameters,
): PolicyAttempt {
  let game = opening
  let randomState = decisionSeed
  let searchCost = 0
  let turn = 0
  const commands: PolicyMoveRecord[] = []
  const eventCounts = emptyEventCounts()
  const comboStats = { activations: 0, types: {} as Partial<Record<ComboKind, number>>, setupAttempts: 0, setupConversions: 0, progress: 0 }
  const pendingSetups: number[] = []
  let error: string | undefined
  let status: PolicyAttemptStatus | undefined

  if (game.status === 'failed') status = 'engineFailure'
  else if (game.status === 'won') status = 'won'
  else if (game.status === 'lost') status = 'lost'

  try {
    while (!status && game.status === 'playing' && game.moves > 0) {
      const visible = visiblePolicyState(game)
      const choice = choosePolicyCommand(policy, visible, randomState, {
        turn,
        ...(policy === 'combination' ? { combination } : {}),
      })
      searchCost += choice.searchCost
      if (options.maxSearchCost !== undefined && searchCost > options.maxSearchCost) {
        status = 'timeout'
        break
      }
      if (!choice.command) {
        status = 'inconclusive'
        break
      }
      randomState = choice.randomState
      const comboKind = comboKindOfMove(visible, choice.command)
      const before = visible
      const resolved = resolveSwapTurn(game, choice.command)
      const swapEvent = resolved.recording.events.find(event => event.kind === 'swap')
      const accepted = swapEvent?.kind === 'swap' && swapEvent.accepted
      commands.push({
        kind: 'swap',
        command: choice.command,
        axis: axisOf(choice.command, level.topology.columns),
        firstIndex: choice.command.first.index,
        secondIndex: choice.command.second.index,
        activationOrigin: choice.command.second.index,
        accepted,
        ...(comboKind === undefined ? {} : { comboKind }),
      })
      if (!accepted) {
        game = resolved.game
        status = 'inconclusive'
        break
      }
      aggregateTurnEvents(resolved.recording.events, eventCounts)
      const after = visiblePolicyState(resolved.game)
      const progress: ObjectiveProgress = progressionUnitsFromStates(before, after)
      if (comboKind) {
        comboStats.activations += 1
        comboStats.types[comboKind] = (comboStats.types[comboKind] ?? 0) + 1
        comboStats.progress += objectiveUnits(progress)
        const pendingIndex = pendingSetups.findIndex(remaining => remaining > 0)
        if (pendingIndex >= 0) {
          comboStats.setupConversions += 1
          pendingSetups.splice(pendingIndex, 1)
        }
      }
      for (let index = pendingSetups.length - 1; index >= 0; index--) {
        const remaining = pendingSetups[index]! - 1
        if (remaining <= 0) pendingSetups.splice(index, 1)
        else pendingSetups[index] = remaining
      }
      if (policy === 'combination' && choice.mode === 'setup') {
        comboStats.setupAttempts += 1
        const window = combination.setupDepth - 1
        if (window > 0) pendingSetups.push(window)
      }
      game = resolved.game
      turn += 1
      if (game.status === 'failed') status = 'engineFailure'
      else if (game.status === 'won') status = 'won'
      else if (game.status === 'lost') status = 'lost'
      else if (game.moves <= 0) status = 'inconclusive'
    }
    if (!status) {
      if (game.status === 'failed') status = 'engineFailure'
      else if (game.status === 'won') status = 'won'
      else if (game.status === 'lost') status = 'lost'
      else status = 'inconclusive'
    }
  } catch (caught) {
    status = 'engineFailure'
    error = caught instanceof Error ? caught.message : String(caught)
  }
  return attemptRecord(policy, level, run, seed, decisionSeed, decisionSeedIndex, openingDigest, game, status, commands, searchCost, eventCounts, comboStats, error)
}

function summarizePolicy(
  policy: AssessedPolicyName,
  level: Level,
  attempts: readonly PolicyAttempt[],
  openingReports: readonly PolicyOpeningReport[],
): PolicySummary {
  const valid = attempts.filter(attempt => attempt.status === 'won' || attempt.status === 'lost')
  const wins = valid.filter(attempt => attempt.won)
  const losses = valid.filter(attempt => attempt.status === 'lost')
  const engineFailures = attempts.filter(attempt => attempt.status === 'engineFailure')
  const timeouts = attempts.filter(attempt => attempt.status === 'timeout')
  const inconclusive = attempts.filter(attempt => attempt.status === 'inconclusive')
  const spareMoves = wins.map(attempt => attempt.movesLeft)
  const overHalfLeftWins = wins.filter(attempt => attempt.movesLeft > level.moves / 2).length
  const creations: Record<string, number> = {}
  const conversions: Record<string, number> = {}
  const activations: Record<string, number> = {}
  const comboTypes: Record<string, number> = {}
  for (const attempt of attempts) {
    combineCounts(creations, attempt.creationsByType)
    combineCounts(conversions, attempt.conversionsByType)
    combineCounts(activations, attempt.activationsByType)
    combineComboTypes(comboTypes, attempt.comboTypes)
  }
  const openingRates = openingReports.flatMap(opening => {
    const report = opening.policies[policy]
    return report?.winRate === null || report?.winRate === undefined ? [] : [report.winRate]
  })
  const openingMean = openingRates.length ? openingRates.reduce((total, rate) => total + rate, 0) / openingRates.length : null
  let openingStdDev: number | null = null
  let openingStdError: number | null = null
  if (openingRates.length > 1 && openingMean !== null) {
    const variance = openingRates.reduce((total, rate) => total + (rate - openingMean) ** 2, 0) / (openingRates.length - 1)
    openingStdDev = Math.sqrt(variance)
    openingStdError = openingStdDev / Math.sqrt(openingRates.length)
  } else if (openingRates.length === 1) {
    openingStdDev = 0
    openingStdError = 0
  }
  const comboActivations = attempts.reduce((total, attempt) => total + attempt.comboActivations, 0)
  const comboObjectiveProgress = attempts.reduce((total, attempt) => total + attempt.comboObjectiveProgress, 0)
  return {
    policy,
    attempts: attempts.length,
    validAttempts: valid.length,
    wins: wins.length,
    losses: losses.length,
    engineFailures: engineFailures.length,
    timeouts: timeouts.length,
    inconclusive: inconclusive.length,
    winRate: valid.length ? wins.length / valid.length : null,
    winRateOfAllAttempts: attempts.length ? wins.length / attempts.length : 0,
    medianSpareMovesOnWins: median(spareMoves),
    meanSpareMovesOnWins: spareMoves.length ? spareMoves.reduce((total, value) => total + value, 0) / spareMoves.length : null,
    overHalfLeftWins,
    shareOfValidAttemptsWithOverHalfLeft: valid.length ? overHalfLeftWins / valid.length : null,
    shareOfWinsWithOverHalfLeft: wins.length ? overHalfLeftWins / wins.length : null,
    openingWinRateMean: openingMean,
    openingWinRateStdDev: openingStdDev,
    openingWinRateStdError: openingStdError,
    totalSearchCost: attempts.reduce((total, attempt) => total + attempt.searchCost, 0),
    meanSearchCost: attempts.length ? attempts.reduce((total, attempt) => total + attempt.searchCost, 0) / attempts.length : 0,
    creationsByType: countsFromRecord(creations as Record<typeof SPECIAL_TYPES[number], number>),
    conversionsByType: countsFromRecord(conversions as Record<typeof SPECIAL_TYPES[number], number>),
    activationsByType: countsFromRecord(activations as Record<typeof SPECIAL_TYPES[number], number>),
    comboActivations,
    setupAttempts: attempts.reduce((total, attempt) => total + attempt.setupAttempts, 0),
    setupConversions: attempts.reduce((total, attempt) => total + attempt.setupConversions, 0),
    movesSpent: attempts.reduce((total, attempt) => total + attempt.movesUsed, 0),
    comboObjectiveProgress,
    progressPerCombo: comboActivations ? comboObjectiveProgress / comboActivations : null,
    comboTypes,
  }
}

function pairReport(
  left: AssessedPolicyName,
  right: AssessedPolicyName,
  attempts: readonly PolicyAttempt[],
  decisionSeeds: number,
): PolicyPairReport {
  let pairedAttempts = 0
  let validPairs = 0
  let bothWins = 0
  let leftOnlyWins = 0
  let rightOnlyWins = 0
  let neitherWins = 0
  const runs = [...new Set(attempts.map(attempt => attempt.run))].sort((first, second) => first - second)
  for (const run of runs) {
    for (let decision = 0; decision < decisionSeeds; decision++) {
      const leftAttempt = attempts.find(attempt => attempt.policy === left && attempt.run === run && attempt.decisionSeedIndex === decision)
      const rightAttempt = attempts.find(attempt => attempt.policy === right && attempt.run === run && attempt.decisionSeedIndex === decision)
      if (!leftAttempt || !rightAttempt) continue
      pairedAttempts += 1
      const leftValid = leftAttempt.status === 'won' || leftAttempt.status === 'lost'
      const rightValid = rightAttempt.status === 'won' || rightAttempt.status === 'lost'
      if (!leftValid || !rightValid) continue
      validPairs += 1
      if (leftAttempt.won && rightAttempt.won) bothWins += 1
      else if (leftAttempt.won) leftOnlyWins += 1
      else if (rightAttempt.won) rightOnlyWins += 1
      else neitherWins += 1
    }
  }
  return { left, right, pairedAttempts, validPairs, bothWins, leftOnlyWins, rightOnlyWins, neitherWins }
}

function assessLevel(level: Level, options: PolicyAssessmentOptions, split: SimulationSplit, start: number, runs: number, decisionSeeds: number, policies: readonly AssessedPolicyName[], combination: CombinationParameters): PolicyLevelReport {
  const attempts: PolicyAttempt[] = []
  const createdAt = levelFingerprint(level)
  for (let runIndex = 0; runIndex < runs; runIndex++) {
    const run = start + runIndex
    const seed = seedForRun(level.seed, split, run)
    const opening = createGame(seed, level)
    const openingDigest = stableDigest(visiblePolicyState(opening))
    for (let decisionIndex = 0; decisionIndex < decisionSeeds; decisionIndex++) {
      const decisionSeed = deriveDecisionSeed(seed, decisionIndex)
      for (const policy of policies) {
        attempts.push(runAttempt(policy, level, opening, run, seed, decisionSeed, decisionIndex, openingDigest, options, combination))
      }
    }
  }
  const openingReports: PolicyOpeningReport[] = []
  for (let runIndex = 0; runIndex < runs; runIndex++) {
    const run = start + runIndex
    const seed = seedForRun(level.seed, split, run)
    const openingAttempts = attempts.filter(attempt => attempt.run === run)
    const opening = openingAttempts[0]
    const policyReports: Partial<Record<AssessedPolicyName, PolicyOpeningReport['policies'][AssessedPolicyName]>> = {}
    for (const policy of policies) {
      const policyAttempts = openingAttempts.filter(attempt => attempt.policy === policy)
      const outcomes = policyAttempts.map(attempt => attempt.status === 'won' ? 1 as const : attempt.status === 'lost' ? 0 as const : null)
      const numeric = outcomes.filter((outcome): outcome is 0 | 1 => outcome !== null)
      const spread = numeric.length ? Math.max(...numeric) - Math.min(...numeric) : 0
      const winningAttempts = policyAttempts.filter(attempt => attempt.status === 'won').length
      const valid = numeric.length
      policyReports[policy] = {
        attempts: policyAttempts.length,
        valid,
        wins: winningAttempts,
        winRate: valid ? winningAttempts / valid : null,
        decisionOutcomes: outcomes,
        decisionOutcomeSpread: spread,
        wilson95: wilson95(winningAttempts, valid),
      }
    }
    openingReports.push({
      run,
      seed,
      openingDigest: opening?.openingDigest ?? '',
      policies: policyReports,
    })
  }
  const policySummaries: Partial<Record<AssessedPolicyName, PolicySummary>> = {}
  for (const policy of policies) {
    policySummaries[policy] = summarizePolicy(policy, level, attempts.filter(attempt => attempt.policy === policy), openingReports)
  }
  const pairs: PolicyPairReport[] = []
  for (let leftIndex = 0; leftIndex < policies.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < policies.length; rightIndex++) {
      pairs.push(pairReport(policies[leftIndex]!, policies[rightIndex]!, attempts, decisionSeeds))
    }
  }
  return {
    level: level.id,
    levelFingerprint: createdAt,
    moves: level.moves,
    openings: openingReports,
    policies: policySummaries,
    pairs,
    attempts,
  }
}

export function runPolicyAssessment(levels: readonly Level[], options: PolicyAssessmentOptions): PolicyAssessmentReport {
  if (!levels.length) throw new RangeError('At least one level is required')
  const start = options.start ?? 0
  validateInteger(start, 0, MAX_RUNS_PER_SPLIT - 1, 'start')
  const runs = validateInteger(options.runs, 1, MAX_RUNS_PER_SPLIT, 'runs')
  if (start + runs > MAX_RUNS_PER_SPLIT) throw new RangeError('Requested seeds exceed the split')
  const decisionSeeds = validateInteger(options.decisionSeeds ?? 1, 1, 100, 'decisionSeeds')
  const policies = options.policies ?? ASSESSED_POLICY_NAMES
  if (!policies.length || policies.some(policy => !ASSESSED_POLICY_NAMES.includes(policy))) throw new RangeError('Invalid policy selection')
  const combination = normalizeCombinationParameters(options.combination)
  if (options.maxSearchCost !== undefined) validateInteger(options.maxSearchCost, 1, Number.MAX_SAFE_INTEGER, 'maxSearchCost')
  const reports = levels.map(level => assessLevel(level, options, options.split, start, runs, decisionSeeds, policies, combination))
  return {
    schemaVersion: 1,
    policyVersion: POLICY_VERSION,
    seedAware: false,
    revision: options.revision ?? 'unknown',
    engineFingerprint: options.engineFingerprint ?? 'unknown',
    ...(options.sourceFingerprint === undefined ? {} : { sourceFingerprint: options.sourceFingerprint }),
    split: options.split,
    start,
    runs,
    decisionSeeds,
    policies,
    parameters: { combination, maxSearchCost: options.maxSearchCost ?? null },
    levels: reports,
  }
}
