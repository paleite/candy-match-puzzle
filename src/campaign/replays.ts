import { z } from 'zod'

import type { Game } from '../domain/core'
import type { ReplayMove } from '../domain/replay'
import type { AttemptResult } from '../domain/scoring'
import { levels } from '../levels/campaign'
import { type Level, LevelSchema } from '../levels/schema'
import { GameStateSchema, snapshotFromGame } from './game-state'

const replaysKey = 'candy-match-puzzle:replays:v1'
export const MAX_STORED_REPLAYS = 200
/**
 * Increment when a gameplay semantics change makes recorded commands or
 * occupant IDs incompatible with older replays. Revision 2 marks the
 * in-place match-creation identity semantics introduced in e7ffb22.
 */
export const REPLAY_ENGINE_REVISION = 2

const OccupantReferenceSchema = z.object({
  index: z.number().int().min(0).max(63),
  id: z.number().int().positive(),
}).strict()
const SwapCommandSchema = z.object({
  first: OccupantReferenceSchema,
  second: OccupantReferenceSchema,
}).strict()
const BoosterCommandSchema = z.discriminatedUnion('booster', [
  z.object({ booster: z.literal('hammer'), target: OccupantReferenceSchema }).strict(),
  z.object({ booster: z.literal('shuffle') }).strict(),
  z.object({ booster: z.literal('extraMoves') }).strict(),
])
export const ReplayMoveSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('swap'), command: SwapCommandSchema }).strict(),
  z.object({ kind: z.literal('booster'), command: BoosterCommandSchema }).strict(),
])

export const ActiveReplaySchema = z.object({
  initial: GameStateSchema,
  moves: z.array(ReplayMoveSchema),
}).strict()

const ReplayResultSchema = z.object({
  score: z.number().int().nonnegative(),
  stars: z.number().int().min(1).max(3),
  movesRemaining: z.number().int().min(0).max(1000),
}).strict()

export const WinningReplaySchema = z.object({
  version: z.literal(1),
  levelId: z.string().min(1),
  wonAt: z.string().min(1),
  initialGame: GameStateSchema,
  engineRevision: z.number().int().positive().optional(),
  moves: z.array(ReplayMoveSchema),
  result: ReplayResultSchema,
}).strict()

export type WinningReplay = z.infer<typeof WinningReplaySchema>

const ReplayStoreSchema = z.object({
  version: z.literal(1),
  replays: z.array(WinningReplaySchema),
}).strict()

export const ReplayExportSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().min(1),
  engineRevision: z.number().int().positive().optional(),
  levels: z.record(z.string(), LevelSchema),
  replays: z.array(WinningReplaySchema),
}).strict()

export type ReplayLoad = Readonly<{ replays: readonly WinningReplay[]; storageFailed: boolean }>

export function loadWinningReplays(): ReplayLoad {
  try {
    const raw = localStorage.getItem(replaysKey)
    if (raw === null) return { replays: [], storageFailed: false }
    const parsed = ReplayStoreSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return { replays: [], storageFailed: true }
    return { replays: parsed.data.replays.slice(-MAX_STORED_REPLAYS), storageFailed: false }
  } catch {
    return { replays: [], storageFailed: true }
  }
}

export function saveWinningReplays(replays: readonly WinningReplay[]): boolean {
  try {
    const stored = ReplayStoreSchema.parse({ version: 1, replays: replays.slice(-MAX_STORED_REPLAYS) })
    localStorage.setItem(replaysKey, JSON.stringify(stored))
    return true
  } catch {
    return false
  }
}

export function appendWinningReplay(replays: readonly WinningReplay[], replay: WinningReplay): WinningReplay[] {
  return [...replays, replay].slice(-MAX_STORED_REPLAYS)
}

export function createWinningReplay(
  levelId: string,
  initialGame: Game,
  moves: readonly ReplayMove[],
  result: AttemptResult,
  now: Date = new Date(),
): WinningReplay {
  return WinningReplaySchema.parse({
    version: 1,
    levelId,
    wonAt: now.toISOString(),
    initialGame: snapshotFromGame(initialGame),
    engineRevision: REPLAY_ENGINE_REVISION,
    moves: [...moves],
    result: {
      score: result.score,
      stars: result.stars,
      movesRemaining: result.movesRemaining,
    },
  })
}

export function replayExportFilename(exportedAt: Date = new Date()): string {
  const stamp = exportedAt.toISOString().replace(/[:.]/g, '-')
  return `candy-match-replays-${stamp}.json`
}

export function buildReplayExport(replays: readonly WinningReplay[], exportedAt: Date = new Date()): string {
  const levelIds = new Set(replays.map(replay => replay.levelId))
  const includedLevels: Record<string, Level> = {}
  for (const level of levels) {
    if (levelIds.has(level.id)) includedLevels[level.id] = level
  }
  const payload = ReplayExportSchema.parse({
    version: 1,
    exportedAt: exportedAt.toISOString(),
    engineRevision: REPLAY_ENGINE_REVISION,
    levels: includedLevels,
    replays: [...replays],
  })
  return JSON.stringify(payload)
}
