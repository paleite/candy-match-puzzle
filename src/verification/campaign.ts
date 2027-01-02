import {
  type BoosterCommand,
  type BoosterInventory,
  EXTRA_MOVES,
} from '../domain/boosters'
import { type Game } from '../domain/core'
import { isTemporaryWrapped } from '../domain/eligibility'
import { geometryOfTopology } from '../domain/geometry'
import type { MatchEligibilityConfig } from '../domain/match-eligibility'
import { nextRandom } from '../domain/random'
import type { ReplayMove } from '../domain/replay'
import type { Level } from '../levels/schema'
import { buildFailureArtifact, type FailureArtifact } from './artifact'
import { fnv1a64, levelFingerprint } from './fingerprint'
import { runScript } from './replay'
import { type SessionLimits,VerifiedSession } from './session'
import { choosePolicyCommand } from './strategies'
import { POLICY_NAMES, type PolicyName } from './types'

export const EVALUATION_SEED_OFFSET = 1_000_000

export const DEFAULT_STRESS_INVENTORY: BoosterInventory = Object.freeze({
  hammer: 1,
  shuffle: 1,
  extraMoves: 1,
})

export type StressMode = MatchEligibilityConfig

export const DEFAULT_STRESS_MODES: readonly StressMode[] = Object.freeze([
  { mode: 'baseline', threshold: 1 },
  { mode: 'shadow', threshold: 2 },
  { mode: 'age-gate', threshold: 2 },
])

export type StressOptions = Readonly<{
  levels: readonly Level[]
  runs?: number
  seedStart?: number
  split?: 'calibration' | 'evaluation'
  strategies?: readonly PolicyName[]
  modes?: readonly StressMode[]
  inventory?: BoosterInventory
  probeBoosters?: boolean
  maxCommands?: number
  maxFailures?: number
  failFast?: boolean
  verifyReplay?: boolean
  limits?: Partial<SessionLimits>
  gitRevision?: string
  engineFingerprint?: string
}>

export type StressFailure = Readonly<{
  filename: string
  artifact: FailureArtifact
}>

export type StressLevelSummary = Readonly<{
  levelId: string
  levelFingerprint: string
  attempts: number
  wins: number
  losses: number
  incomplete: number
  failures: number
}>

export type StressSummary = Readonly<{
  gitRevision: string
  engineFingerprint: string
  runs: number
  seedStart: number
  split: 'calibration' | 'evaluation'
  strategies: readonly PolicyName[]
  modes: readonly StressMode[]
  attempts: number
  wins: number
  losses: number
  failed: number
  incomplete: number
  failures: number
  stoppedEarly: boolean
  levels: readonly StressLevelSummary[]
  failureIndex: readonly Readonly<{
    filename: string
    levelId: string
    mode: string
    strategy: string
    seed: number
    invariant: string
    tick: number
    phase: string
  }>[]
}>

export type StressCampaignResult = Readonly<{
  summary: StressSummary
  artifacts: readonly StressFailure[]
}>

function validateNonnegative(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${label} must be a nonnegative safe integer`)
  return value
}

function validatePositive(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`${label} must be a positive safe integer`)
  return value
}

function sanitizeFilename(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-')
}

export function stressSeed(levelSeed: number, split: 'calibration' | 'evaluation', seedStart: number, run: number): number {
  return (levelSeed + (split === 'evaluation' ? EVALUATION_SEED_OFFSET : 0) + seedStart + run) >>> 0
}

function policySeedFor(seed: number, strategy: PolicyName, mode: string): number {
  return Number.parseInt(fnv1a64(`${seed}:${strategy}:${mode}`).slice(-8), 16) >>> 0
}

function rejectedSwapProbe(game: Game): ReplayMove | undefined {
  const columns = geometryOfTopology(game.level.topology).columns
  const occupied = game.board.flatMap((occupant, index) => occupant ? [{ index, id: occupant.id }] : [])
  for (let first = 0; first < occupied.length; first++) {
    for (let second = first + 1; second < occupied.length; second++) {
      const left = occupied[first]!
      const right = occupied[second]!
      const distance = Math.abs(left.index % columns - right.index % columns)
        + Math.abs(Math.floor(left.index / columns) - Math.floor(right.index / columns))
      if (distance === 1) continue
      return {
        kind: 'swap',
        command: {
          first: { index: left.index, id: left.id },
          second: { index: right.index, id: right.id },
        },
      }
    }
  }
  return undefined
}

function invalidHammerProbe(game: Game): ReplayMove {
  const occupant = game.board[0]
  const id = (occupant?.id ?? 0) + 1
  return { kind: 'booster', command: { booster: 'hammer', target: { index: 0, id } } }
}

function validHammerTarget(game: Game): BoosterCommand | undefined {
  const index = game.board.findIndex(occupant => !!occupant && !isTemporaryWrapped(occupant))
  if (index < 0) return undefined
  const occupant = game.board[index]
  if (!occupant) return undefined
  return { booster: 'hammer', target: { index, id: occupant.id } }
}

function runBoosterProbes(session: VerifiedSession): void {
  const canPlay = (): boolean => session.failureDetail() === null && session.game.status === 'playing'
  const apply = (move: ReplayMove): boolean => {
    if (!canPlay()) return false
    session.applyCommand(move)
    return canPlay()
  }
  const rejected = rejectedSwapProbe(session.game)
  if (rejected) apply(rejected)
  if (!canPlay()) return
  apply(invalidHammerProbe(session.game))
  if (!canPlay()) return
  if (session.inventory.hammer > 0) {
    const target = validHammerTarget(session.game)
    if (target) apply({ kind: 'booster', command: target })
  }
  if (!canPlay()) return
  if (session.inventory.shuffle > 0) apply({ kind: 'booster', command: { booster: 'shuffle' } })
  if (!canPlay()) return
  if (session.inventory.extraMoves > 0) apply({ kind: 'booster', command: { booster: 'extraMoves' } })
  if (!canPlay()) return
  for (const booster of ['hammer', 'shuffle', 'extraMoves'] as const) {
    if (session.inventory[booster] > 0) continue
    let command: BoosterCommand | undefined
    if (booster === 'hammer') command = validHammerTarget(session.game)
    else if (booster === 'shuffle') command = { booster: 'shuffle' }
    else command = { booster: 'extraMoves' }
    if (command) {
      apply({ kind: 'booster', command })
      break
    }
  }
}

function modeLabel(mode: StressMode): string {
  return mode.mode === 'baseline' ? 'baseline' : `${mode.mode}-t${mode.threshold}`
}

export function runStressCampaign(options: StressOptions): StressCampaignResult {
  const runs = validatePositive(options.runs ?? 1, 'runs')
  const seedStart = validateNonnegative(options.seedStart ?? 0, 'seedStart')
  const split = options.split ?? 'calibration'
  const strategies = options.strategies ?? POLICY_NAMES
  const modes = options.modes ?? DEFAULT_STRESS_MODES
  const inventory = options.inventory ?? DEFAULT_STRESS_INVENTORY
  const probeBoosters = options.probeBoosters ?? true
  const verifyReplay = options.verifyReplay ?? true
  const failFast = options.failFast ?? false
  const maxFailures = validatePositive(options.maxFailures ?? 50, 'maxFailures')
  const gitRevision = options.gitRevision ?? 'unknown'
  const engineFingerprint = options.engineFingerprint ?? 'unknown'
  const levels = options.levels
  if (levels.length === 0) throw new RangeError('levels must not be empty')
  for (const strategy of strategies) {
    if (!POLICY_NAMES.includes(strategy)) throw new RangeError(`Unknown strategy: ${String(strategy)}`)
  }

  const artifacts: StressFailure[] = []
  const levelStats = new Map<string, { attempts: number; wins: number; losses: number; incomplete: number; failures: number }>()
  for (const level of levels) {
    levelStats.set(level.id, { attempts: 0, wins: 0, losses: 0, incomplete: 0, failures: 0 })
  }
  let attempts = 0
  let wins = 0
  let losses = 0
  let failed = 0
  let incomplete = 0
  let stoppedEarly = false

  const recordFailureArtifact = (artifact: FailureArtifact, levelId: string, strategy: string, mode: string, seed: number): boolean => {
    const filename = `failure-${String(artifacts.length + 1).padStart(3, '0')}-${sanitizeFilename(levelId)}-${sanitizeFilename(mode)}-${strategy}-seed-${seed}-${artifact.failedInvariant}.json`
    artifacts.push({ filename, artifact })
    const stats = levelStats.get(levelId)
    if (stats) stats.failures++
    if (artifact.failedInvariant === 'engine-failure') failed++
    const stop = failFast || artifacts.length >= maxFailures
    if (stop) stoppedEarly = true
    return stop
  }

  outer: for (const level of levels) {
    const stats = levelStats.get(level.id)!
    for (const mode of modes) {
      for (const strategy of strategies) {
        for (let run = 0; run < runs; run++) {
          const seed = stressSeed(level.seed, split, seedStart, run)
          const policySeed = policySeedFor(seed, strategy, modeLabel(mode))
          const session = new VerifiedSession({
            level,
            seed,
            matchEligibility: mode,
            inventory,
            gitRevision,
            engineFingerprint,
            policy: strategy,
            policySeed,
            maxTicksPerTurn: options.limits?.maxTicksPerTurn,
            maxEventsPerTurn: options.limits?.maxEventsPerTurn,
            maxPendingEvents: options.limits?.maxPendingEvents,
          })
          attempts++
          stats.attempts++
          const maxCommands = Math.max(1, options.maxCommands ?? level.moves + EXTRA_MOVES + 16)
          if (probeBoosters) runBoosterProbes(session)
          let policySeedState = policySeed
          let policyCommands = 0
          while (session.failureDetail() === null && session.game.status === 'playing' && policyCommands < maxCommands) {
            const [value, nextSeed] = nextRandom(policySeedState)
            policySeedState = nextSeed
            const command = choosePolicyCommand(session.game, strategy, value)
            if (!command) break
            session.applyCommand({ kind: 'swap', command })
            policyCommands++
          }
          if (session.failureDetail() !== null) {
            const artifact = buildFailureArtifact(session)
            if (recordFailureArtifact(artifact, level.id, strategy, modeLabel(mode), seed)) break outer
            continue
          }
          if (session.game.status === 'playing') {
            incomplete++
            stats.incomplete++
            const violations = session.settledViolations()
            if (violations.length) {
              session.recordFailure(violations[0]!.invariant, violations[0]!.message, { phase: 'settled' })
              const artifact = buildFailureArtifact(session)
              if (recordFailureArtifact(artifact, level.id, strategy, modeLabel(mode), seed)) break outer
            }
            continue
          }
          if (verifyReplay) {
            const replay = runScript({
              level,
              seed,
              matchEligibility: mode,
              inventory,
              gitRevision,
              engineFingerprint,
              policy: strategy,
              policySeed,
              limits: session.limits,
            }, session.commands, session.trace)
            let replayFailure = replay.failureDetail()
            if (!replayFailure && replay.digest() !== session.digest()) {
              replay.recordFailure('deterministic-replay', 'replay final state digest differs from original attempt', { phase: 'command' })
              replayFailure = replay.failureDetail()
            }
            if (replayFailure) {
              const artifact = buildFailureArtifact(replay)
              if (recordFailureArtifact(artifact, level.id, strategy, modeLabel(mode), seed)) break outer
              continue
            }
          }
          if (session.game.status === 'won') {
            wins++
            stats.wins++
          } else if (session.game.status === 'lost') {
            losses++
            stats.losses++
          } else {
            failed++
          }
        }
      }
    }
  }

  const summary: StressSummary = {
    gitRevision,
    engineFingerprint,
    runs,
    seedStart,
    split,
    strategies: [...strategies],
    modes: modes.map(mode => ({ ...mode })),
    attempts,
    wins,
    losses,
    failed,
    incomplete,
    failures: artifacts.length,
    stoppedEarly,
    levels: levels.map(level => ({
      levelId: level.id,
      levelFingerprint: levelFingerprint(level),
      ...levelStats.get(level.id)!,
    })),
    failureIndex: artifacts.map(({ filename, artifact }) => ({
      filename,
      levelId: artifact.levelId,
      mode: artifact.matchEligibility.mode === 'baseline' ? 'baseline' : `${artifact.matchEligibility.mode}-t${artifact.matchEligibility.threshold}`,
      strategy: artifact.policy ?? 'unknown',
      seed: artifact.initialSeed,
      invariant: artifact.failedInvariant,
      tick: artifact.failingTick,
      phase: artifact.failingPhase,
    })),
  }
  return { summary, artifacts }
}
