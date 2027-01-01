import { gameFromState } from '../campaign/game-state'
import type { BoosterInventory } from '../domain/boosters'
import type { Game } from '../domain/core'
import type { MatchEligibilityConfig } from '../domain/match-eligibility'
import type { ReplayMove } from '../domain/replay'
import type { AttemptResult } from '../domain/scoring'
import type { Level } from '../levels/schema'
import { buildFailureArtifact, type FailureArtifact } from './artifact'
import { type SessionLimits, type SessionOptions,VerifiedSession } from './session'
import type { InvariantId } from './types'

export type ScriptRunConfig = Readonly<{
  level: Level
  seed?: number
  matchEligibility?: MatchEligibilityConfig
  inventory?: BoosterInventory
  initialGame?: Game
  gitRevision?: string
  engineFingerprint?: string
  policy?: string
  policySeed?: number
  limits?: Partial<SessionLimits>
}>

function sessionOptionsFromConfig(config: ScriptRunConfig): SessionOptions {
  return {
    level: config.level,
    seed: config.seed,
    matchEligibility: config.matchEligibility,
    inventory: config.inventory,
    initialGame: config.initialGame,
    gitRevision: config.gitRevision,
    engineFingerprint: config.engineFingerprint,
    policy: config.policy,
    policySeed: config.policySeed,
    maxTicksPerTurn: config.limits?.maxTicksPerTurn,
    maxEventsPerTurn: config.limits?.maxEventsPerTurn,
    maxPendingEvents: config.limits?.maxPendingEvents,
  }
}

/** Replay a command sequence from a fresh session, optionally comparing per-command digests. */
export function runScript(config: ScriptRunConfig, commands: readonly ReplayMove[], expectedTrace?: readonly string[]): VerifiedSession {
  const session = new VerifiedSession(sessionOptionsFromConfig(config))
  for (const [index, command] of commands.entries()) {
    if (session.failureDetail() !== null) break
    session.applyCommand(command)
    if (session.failureDetail() === null && expectedTrace) {
      const actual = session.trace[index]
      if (actual !== expectedTrace[index]) {
        session.recordFailure('deterministic-replay', `replay sequence diverged at command index ${index}`, {
          commandIndex: index,
          phase: 'command',
        })
        break
      }
    }
  }
  return session
}

/** Reconstruct the exact initial game snapshot captured in a failure artifact. */
export function gameFromArtifact(artifact: FailureArtifact, level: Level): Game {
  if (artifact.levelId !== level.id) {
    throw new Error(`Artifact level id ${artifact.levelId} does not match loaded level ${level.id}`)
  }
  const snapshot = artifact.initialGameSnapshot
  const restored = gameFromState({
    ...snapshot,
    itemRng: snapshot.itemRng ?? artifact.initialRngState.itemRng,
  }, level)
  return {
    ...restored,
    status: artifact.initialStatus,
    result: artifact.initialResult as unknown as AttemptResult | null,
    ...(artifact.initialExperimental?.matchEligibility !== undefined ? { matchEligibility: artifact.initialExperimental.matchEligibility } : {}),
    ...(artifact.initialExperimental?.lifecycle !== undefined ? { lifecycle: artifact.initialExperimental.lifecycle } : {}),
    ...(artifact.initialExperimental?.boardAllIdle !== undefined ? { boardAllIdle: artifact.initialExperimental.boardAllIdle } : {}),
  }
}

function sessionFromArtifact(artifact: FailureArtifact, level: Level): VerifiedSession {
  return new VerifiedSession({
    level,
    initialGame: gameFromArtifact(artifact, level),
    matchEligibility: artifact.matchEligibility,
    inventory: artifact.initialInventory,
    gitRevision: artifact.gitRevision,
    engineFingerprint: artifact.engineFingerprint,
    policy: artifact.policy,
    policySeed: artifact.policySeed,
    maxTicksPerTurn: artifact.limits.maxTicksPerTurn,
    maxEventsPerTurn: artifact.limits.maxEventsPerTurn,
    maxPendingEvents: artifact.limits.maxPendingEvents,
  })
}

export function runArtifactCommands(artifact: FailureArtifact, level: Level, commands: readonly ReplayMove[]): VerifiedSession {
  const session = sessionFromArtifact(artifact, level)
  session.applyCommands(commands)
  return session
}

export type ReproductionResult = Readonly<{
  reproduced: boolean
  matchesArtifact: boolean
  failure: VerifiedSession['failure']
  expected: Readonly<{ invariant: InvariantId; tick: number; phase: string }>
  session: VerifiedSession
}>

/** Reproduce a recorded failure artifact against a level definition. */
export function reproduceFailure(artifact: FailureArtifact, level: Level): ReproductionResult {
  const session = runArtifactCommands(artifact, level, artifact.commands)
  const failure = session.failure
  const reproduced = failure?.invariant === artifact.failedInvariant
  const matchesArtifact = reproduced
    && failure.tick === artifact.failingTick
    && failure.phase === artifact.failingPhase
  return {
    reproduced,
    matchesArtifact,
    failure,
    expected: {
      invariant: artifact.failedInvariant,
      tick: artifact.failingTick,
      phase: artifact.failingPhase,
    },
    session,
  }
}

export type MinimizeOptions = Readonly<{ maxAttempts?: number }>

export type MinimizeResult = Readonly<{
  artifact: FailureArtifact
  reproduced: boolean
  attempts: number
  originalCommands: number
  minimizedCommands: number
  removed: number
}>

/** Delta-debug a failing command sequence while preserving the failed invariant. */
export function minimizeFailure(artifact: FailureArtifact, level: Level, options: MinimizeOptions = {}): MinimizeResult {
  const maxAttempts = options.maxAttempts ?? 1200
  const originalSession = runArtifactCommands(artifact, level, artifact.commands)
  if (!originalSession.failure) {
    return {
      artifact,
      reproduced: false,
      attempts: 1,
      originalCommands: artifact.commands.length,
      minimizedCommands: artifact.commands.length,
      removed: 0,
    }
  }
  const target = originalSession.failure.invariant
  const initialEnd = Math.max(0, Math.min(artifact.commands.length, originalSession.failure.commandIndex + 1))
  let current = artifact.commands.slice(0, initialEnd)
  let currentSession = originalSession
  let attempts = 1

  const accepts = (candidate: readonly ReplayMove[]): VerifiedSession | null => {
    if (attempts >= maxAttempts) return null
    attempts++
    const session = runArtifactCommands(artifact, level, candidate)
    return session.failure?.invariant === target ? session : null
  }

  if (current.length > 0) {
    let granularity = 2
    for (;;) {
      if (attempts >= maxAttempts || current.length === 0) break
      const chunks = Math.min(granularity, current.length)
      const chunkSize = Math.ceil(current.length / chunks)
      let reduced = false
      for (let start = current.length - chunkSize; start >= 0; start -= chunkSize) {
        if (attempts >= maxAttempts) break
        const boundedStart = Math.max(0, start)
        const end = Math.min(current.length, boundedStart + chunkSize)
        const candidate = [...current.slice(0, boundedStart), ...current.slice(end)]
        const session = accepts(candidate)
        if (session) {
          current = candidate
          currentSession = session
          granularity = Math.max(1, Math.min(granularity, current.length))
          reduced = true
          break
        }
      }
      if (reduced) continue
      if (granularity >= current.length) break
      granularity = Math.min(current.length, granularity * 2)
    }
  }

  const minimizedArtifact = buildFailureArtifact(currentSession)
  return {
    artifact: minimizedArtifact,
    reproduced: true,
    attempts,
    originalCommands: artifact.commands.length,
    minimizedCommands: minimizedArtifact.commands.length,
    removed: artifact.commands.length - minimizedArtifact.commands.length,
  }
}
