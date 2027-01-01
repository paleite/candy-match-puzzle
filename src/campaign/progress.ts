import { z } from 'zod'

import { type BoosterId, type BoosterInventory, emptyBoosterInventory } from '../domain/boosters'
import type { Game } from '../domain/core'
import type { ReplayMove } from '../domain/replay'
import type { AttemptResult } from '../domain/scoring'
import { levels } from '../levels/campaign'
import type { Level } from '../levels/schema'
import { gameFromState, GameStateSchema, snapshotFromGame } from './game-state'
import { ActiveReplaySchema, REPLAY_ENGINE_REVISION } from './replays'

const v2Key = 'candy-match-puzzle:progress:v2'
const v1Key = 'candy-match-puzzle:progress:v1'
const attemptKey = 'candy-match-puzzle:attempt:v1'

const BoosterCountSchema = z.number().int().nonnegative()
const BoosterInventorySchema = z.object({
  hammer: BoosterCountSchema,
  shuffle: BoosterCountSchema,
  extraMoves: BoosterCountSchema,
}).strict()

const LevelProgressSchema = z.object({
  completed: z.literal(true),
  bestScore: z.number().int().nonnegative(),
  bestStars: z.number().int().min(0).max(3),
}).strict()

const ProgressSchema = z.object({
  version: z.literal(2),
  levels: z.record(z.string(), LevelProgressSchema),
  rewardPoints: z.number().int().nonnegative(),
  boosters: BoosterInventorySchema,
  rewardedCompletions: z.array(z.string()),
  rewardedStars: z.record(z.string(), z.number().int().min(0).max(3)),
}).strict()

export type Progress = z.infer<typeof ProgressSchema>

const ProgressV1Schema = z.object({
  version: z.literal(1),
  completed: z.array(z.string()),
  rewardPoints: z.number().int().nonnegative(),
}).strict()

export type ProgressLoad = Readonly<{ progress: Progress; storageFailed: boolean; migrated: boolean }>

type Reward = Readonly<{ rewardPoints: number; boosters: BoosterInventory }>

const FIRST_COMPLETION_REWARD: Reward = { rewardPoints: 1, boosters: { hammer: 1, shuffle: 0, extraMoves: 0 } }
const STAR_REWARDS: Readonly<Record<1 | 2 | 3, Reward>> = {
  1: { rewardPoints: 0, boosters: { hammer: 0, shuffle: 1, extraMoves: 0 } },
  2: { rewardPoints: 0, boosters: { hammer: 0, shuffle: 0, extraMoves: 1 } },
  3: { rewardPoints: 0, boosters: { hammer: 1, shuffle: 0, extraMoves: 0 } },
}

function initialProgress(): Progress {
  return { version: 2, levels: {}, rewardPoints: 0, boosters: { ...emptyBoosterInventory }, rewardedCompletions: [], rewardedStars: {} }
}

function addInventory(current: BoosterInventory, reward: BoosterInventory): BoosterInventory {
  return {
    hammer: current.hammer + reward.hammer,
    shuffle: current.shuffle + reward.shuffle,
    extraMoves: current.extraMoves + reward.extraMoves,
  }
}

function addReward(progress: Progress, reward: Reward): Progress {
  return { ...progress, rewardPoints: progress.rewardPoints + reward.rewardPoints, boosters: addInventory(progress.boosters, reward.boosters) }
}

export function migrateV1(progress: z.infer<typeof ProgressV1Schema>): Progress {
  const completed = [...new Set(progress.completed)]
  const levelProgress: Progress['levels'] = {}
  const rewardedStars: Progress['rewardedStars'] = {}
  for (const id of completed) {
    levelProgress[id] = { completed: true, bestScore: 0, bestStars: 0 }
    rewardedStars[id] = 0
  }
  return {
    version: 2,
    levels: levelProgress,
    rewardPoints: progress.rewardPoints,
    boosters: { ...emptyBoosterInventory },
    rewardedCompletions: completed,
    rewardedStars,
  }
}

export function loadProgress(): ProgressLoad {
  try {
    const rawV2 = localStorage.getItem(v2Key)
    if (rawV2 !== null) {
      const parsedV2 = ProgressSchema.safeParse(JSON.parse(rawV2))
      if (parsedV2.success) return { progress: parsedV2.data, storageFailed: false, migrated: false }
      return { progress: initialProgress(), storageFailed: true, migrated: false }
    }
    const rawV1 = localStorage.getItem(v1Key)
    if (rawV1 !== null) {
      const parsedV1 = ProgressV1Schema.safeParse(JSON.parse(rawV1))
      if (parsedV1.success) return { progress: migrateV1(parsedV1.data), storageFailed: false, migrated: true }
      return { progress: initialProgress(), storageFailed: true, migrated: false }
    }
  } catch {
    return { progress: initialProgress(), storageFailed: true, migrated: false }
  }
  return { progress: initialProgress(), storageFailed: false, migrated: false }
}

export function recordAttempt(progress: Progress, result: AttemptResult): Progress {
  if (result.stars <= 0 || !Number.isInteger(result.score) || result.score < 0) return progress
  const previous = progress.levels[result.levelId]
  const bestScore = Math.max(previous?.bestScore ?? 0, result.score)
  const bestStars = Math.max(previous?.bestStars ?? 0, result.stars)
  let next: Progress = {
    ...progress,
    levels: { ...progress.levels, [result.levelId]: { completed: true, bestScore, bestStars } },
  }
  if (!next.rewardedCompletions.includes(result.levelId)) {
    next = { ...addReward(next, FIRST_COMPLETION_REWARD), rewardedCompletions: [...next.rewardedCompletions, result.levelId] }
  }
  const rewardedStars = next.rewardedStars[result.levelId] ?? 0
  for (const tier of [1, 2, 3] as const) {
    if (tier > rewardedStars && tier <= bestStars) next = addReward(next, STAR_REWARDS[tier])
  }
  if (bestStars > rewardedStars) {
    next = { ...next, rewardedStars: { ...next.rewardedStars, [result.levelId]: bestStars } }
  }
  return next
}

export function consumeBooster(progress: Progress, booster: BoosterId): Progress {
  if (progress.boosters[booster] <= 0) return progress
  switch (booster) {
    case 'hammer': return { ...progress, boosters: { ...progress.boosters, hammer: progress.boosters.hammer - 1 } }
    case 'shuffle': return { ...progress, boosters: { ...progress.boosters, shuffle: progress.boosters.shuffle - 1 } }
    case 'extraMoves': return { ...progress, boosters: { ...progress.boosters, extraMoves: progress.boosters.extraMoves - 1 } }
  }
}

export function saveProgress(progress: Progress): boolean {
  try {
    localStorage.setItem(v2Key, JSON.stringify(progress))
    return true
  } catch {
    return false
  }
}

const AttemptSchema = GameStateSchema.extend({
  version: z.literal(1),
  levelId: z.string().min(1),
  engineRevision: z.number().int().positive().optional(),
  replay: ActiveReplaySchema.optional(),
}).strict()

export type AttemptReplay = Readonly<{ initial: Game; moves: readonly ReplayMove[] }>

export function loadAttempt(): Readonly<{ game: Game; level: Level; replay: AttemptReplay | null }> | null {
  try {
    const raw = localStorage.getItem(attemptKey)
    if (raw === null) return null
    const parsed = AttemptSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) {
      localStorage.removeItem(attemptKey)
      return null
    }
    const level = levels.find(candidate => candidate.id === parsed.data.levelId)
    if (!level) {
      localStorage.removeItem(attemptKey)
      return null
    }
    const attempt = parsed.data
    if (attempt.engineRevision !== undefined && attempt.engineRevision !== REPLAY_ENGINE_REVISION) {
      localStorage.removeItem(attemptKey)
      return null
    }
    if (attempt.remaining > level.targetCount) {
      localStorage.removeItem(attemptKey)
      return null
    }
    return {
      level,
      game: gameFromState(attempt, level),
      replay: attempt.replay
        ? { initial: gameFromState(attempt.replay.initial, level), moves: attempt.replay.moves }
        : null,
    }
  } catch {
    return null
  }
}

export function saveAttempt(game: Game, replay?: AttemptReplay): boolean {
  if (game.status !== 'playing' || game.result !== null) return false
  try {
    localStorage.setItem(attemptKey, JSON.stringify(AttemptSchema.parse({
      version: 1,
      levelId: game.level.id,
      engineRevision: REPLAY_ENGINE_REVISION,
      ...snapshotFromGame(game),
      ...(replay ? { replay: { initial: snapshotFromGame(replay.initial), moves: replay.moves } } : {}),
    })))
    return true
  } catch {
    return false
  }
}

export function clearAttempt(): boolean {
  try {
    localStorage.removeItem(attemptKey)
    return true
  } catch {
    return false
  }
}
