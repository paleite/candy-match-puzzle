import { z } from 'zod'

import { GameStateSchema } from '../campaign/game-state'
import { ReplayMoveSchema } from '../campaign/replays'
import { levelFingerprint } from './fingerprint'
import type { VerifiedSession } from './session'
import { INVARIANT_IDS } from './types'

const uint32 = z.number().int().min(0).max(4294967295)
const nonnegativeInt = z.number().int().nonnegative()
const positiveInt = z.number().int().positive()
const cellIndex = nonnegativeInt

const StatusSchema = z.enum(['playing', 'won', 'lost', 'failed'])
const MatchEligibilityConfigSchema = z.object({
  mode: z.enum(['baseline', 'shadow', 'age-gate']),
  threshold: positiveInt,
}).strict()
const BoosterInventorySchema = z.object({
  hammer: nonnegativeInt,
  shuffle: nonnegativeInt,
  extraMoves: nonnegativeInt,
}).strict()
const MtRandomStateSchema = z.object({
  seed: uint32,
  index: z.number().int().min(0).max(624),
  words: z.array(uint32).length(624),
}).strict()
const InitialRngStateSchema = z.object({
  seed: uint32,
  itemRng: MtRandomStateSchema,
}).strict()
const ExperimentalStateSchema = z.object({
  matchEligibility: MatchEligibilityConfigSchema.optional(),
  lifecycle: z.record(z.string(), z.union([nonnegativeInt, z.null()])).optional(),
  boardAllIdle: z.boolean().optional(),
}).strict()
const AttemptResultSchema = z.object({
  levelId: z.string().min(1),
  score: nonnegativeInt,
  stars: z.number().int().min(0).max(3),
  movesRemaining: nonnegativeInt,
}).strict()
const PendingEventSummarySchema = z.object({
  tick: nonnegativeInt,
  phase: z.string(),
  sequence: nonnegativeInt,
  kind: z.enum(['input', 'arrival', 'match', 'transport', 'terminal', 'stability']),
  occupantId: positiveInt.optional(),
  destination: cellIndex.optional(),
  causes: z.array(nonnegativeInt).optional(),
  swapCells: z.tuple([cellIndex, cellIndex]).optional(),
  commandKind: z.literal('swap').optional(),
}).strict()
const OwnerSummarySchema = z.object({
  id: positiveInt,
  causes: z.array(nonnegativeInt),
}).strict()
const DeferredSummarySchema = z.object({
  id: positiveInt,
  memberIds: z.array(positiveInt),
  gateMemberIds: z.array(positiveInt).optional(),
  owners: z.array(OwnerSummarySchema),
}).strict()
const SugarCrushSummarySchema = z.object({
  phase: z.enum(['intro', 'moves', 'specials', 'post']),
  movesBeforeBonus: nonnegativeInt,
  conversionsLeft: nonnegativeInt,
  movesAwarded: nonnegativeInt,
}).strict()
const ResolutionSummarySchema = z.object({
  tick: nonnegativeInt,
  phase: z.string(),
  moving: z.array(positiveInt),
  settling: z.array(positiveInt),
  pending: z.array(PendingEventSummarySchema),
  deferred: z.array(DeferredSummarySchema),
  pendingOwners: z.array(OwnerSummarySchema),
  chocolateCommands: z.array(z.union([z.boolean(), z.null()])),
  sugarCrush: SugarCrushSummarySchema.nullable(),
  boardAllIdle: z.boolean().optional(),
  matchEligibility: MatchEligibilityConfigSchema.optional(),
}).strict()
const PresentationEventSummarySchema = z.object({
  id: z.string(),
  tick: nonnegativeInt,
  kind: z.string(),
  occupantId: positiveInt.optional(),
  cell: cellIndex.optional(),
  anchor: cellIndex.optional(),
  from: cellIndex.optional(),
  to: cellIndex.optional(),
  special: z.string().optional(),
  color: z.string().optional(),
  booster: z.string().optional(),
  phase: z.string().optional(),
  accepted: z.boolean().optional(),
  target: cellIndex.optional(),
  removedCount: nonnegativeInt.optional(),
}).strict()
const TickStateSummarySchema = z.object({
  moves: nonnegativeInt,
  score: nonnegativeInt,
  remaining: nonnegativeInt,
  status: StatusSchema,
  moving: nonnegativeInt,
  settling: nonnegativeInt,
  pending: nonnegativeInt,
  deferred: nonnegativeInt,
}).strict()
const HistoryEntrySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('command'),
    tick: nonnegativeInt,
    index: nonnegativeInt,
    kind: z.enum(['swap', 'booster']),
    outcome: z.enum(['pending', 'accepted', 'rejected', 'failed']),
  }).strict(),
  z.object({
    type: z.literal('tick'),
    tick: nonnegativeInt,
    due: z.array(PendingEventSummarySchema),
    presentationCount: nonnegativeInt,
    presentation: z.array(PresentationEventSummarySchema),
    state: TickStateSummarySchema,
  }).strict(),
])
const FailureBoardStateSchema = z.object({
  snapshot: GameStateSchema,
  status: StatusSchema,
  result: AttemptResultSchema.nullable(),
  resolution: ResolutionSummarySchema,
}).strict()
const LimitsSchema = z.object({
  maxTicksPerTurn: positiveInt,
  maxEventsPerTurn: positiveInt,
  maxPendingEvents: positiveInt,
}).strict()

type PendingSummary = z.infer<typeof PendingEventSummarySchema>
type PresentationSummary = z.infer<typeof PresentationEventSummarySchema>
type CellReference = Readonly<{ path: (string | number)[]; value: number }>

function pendingCellReferences(pending: PendingSummary, basePath: readonly (string | number)[]): CellReference[] {
  const references: CellReference[] = []
  if (pending.destination !== undefined) references.push({ path: [...basePath, 'destination'], value: pending.destination })
  if (pending.swapCells) {
    for (const [offset, value] of pending.swapCells.entries()) {
      references.push({ path: [...basePath, 'swapCells', offset], value })
    }
  }
  return references
}

function presentationCellReferences(event: PresentationSummary, basePath: readonly (string | number)[]): CellReference[] {
  const fields = ['cell', 'anchor', 'from', 'to', 'target'] as const
  const references: CellReference[] = []
  for (const field of fields) {
    const value = event[field]
    if (value !== undefined) references.push({ path: [...basePath, field], value })
  }
  return references
}

export const FailureArtifactSchema = z.object({
  version: z.literal(1),
  gitRevision: z.string(),
  engineFingerprint: z.string(),
  levelId: z.string().min(1),
  levelFingerprint: z.string().min(1),
  initialSeed: uint32,
  initialRngState: InitialRngStateSchema,
  initialGameSnapshot: GameStateSchema,
  initialStatus: StatusSchema,
  initialResult: AttemptResultSchema.nullable(),
  initialExperimental: ExperimentalStateSchema.optional(),
  initialInventory: BoosterInventorySchema,
  matchEligibility: MatchEligibilityConfigSchema,
  limits: LimitsSchema,
  policy: z.string().optional(),
  policySeed: z.number().int().optional(),
  commands: z.array(ReplayMoveSchema),
  failingCommandIndex: z.number().int().min(-1),
  failingTick: nonnegativeInt,
  failingPhase: z.string().min(1),
  failedInvariant: z.enum(INVARIANT_IDS),
  failedMessage: z.string().min(1),
  boardState: FailureBoardStateSchema,
  eventHistory: z.array(HistoryEntrySchema),
}).strict().superRefine((artifact, context) => {
  const cells = artifact.boardState.snapshot.board.length
  const references: CellReference[] = []
  artifact.boardState.resolution.pending.forEach((pending, index) => {
    references.push(...pendingCellReferences(pending, ['boardState', 'resolution', 'pending', index]))
  })
  artifact.eventHistory.forEach((entry, entryIndex) => {
    if (entry.type !== 'tick') return
    entry.due.forEach((pending, index) => {
      references.push(...pendingCellReferences(pending, ['eventHistory', entryIndex, 'due', index]))
    })
    entry.presentation.forEach((event, index) => {
      references.push(...presentationCellReferences(event, ['eventHistory', entryIndex, 'presentation', index]))
    })
  })
  for (const reference of references) {
    if (reference.value < cells) continue
    context.addIssue({
      code: 'custom',
      path: reference.path,
      message: `Cell index ${reference.value} is outside board of ${cells} cells`,
    })
  }
})

export type FailureArtifact = z.infer<typeof FailureArtifactSchema>

/** Build a validated, compact, reproducible failure artifact from a failed session. */
export function buildFailureArtifact(session: VerifiedSession): FailureArtifact {
  const failure = session.failure
  if (!failure) throw new Error('Cannot build failure artifact: session has no recorded failure')
  const commandEnd = Math.max(0, Math.min(session.commands.length, failure.commandIndex + 1))
  const initial = session.initial
  return FailureArtifactSchema.parse({
    version: 1,
    gitRevision: session.gitRevision,
    engineFingerprint: session.engineFingerprint,
    levelId: session.level.id,
    levelFingerprint: levelFingerprint(session.level),
    initialSeed: session.initialSeed,
    initialRngState: {
      seed: session.initialRngState.seed,
      itemRng: {
        seed: session.initialRngState.itemRng.seed,
        index: session.initialRngState.itemRng.index,
        words: [...session.initialRngState.itemRng.words],
      },
    },
    initialGameSnapshot: initial.snapshot,
    initialStatus: initial.status,
    initialResult: initial.result,
    ...(initial.experimental ? { initialExperimental: initial.experimental } : {}),
    initialInventory: { ...session.initialInventory },
    matchEligibility: { ...session.matchEligibility },
    limits: { ...session.limits },
    ...(session.policy !== undefined ? { policy: session.policy } : {}),
    ...(session.policySeed !== undefined ? { policySeed: session.policySeed } : {}),
    commands: session.commands.slice(0, commandEnd),
    failingCommandIndex: failure.commandIndex,
    failingTick: failure.tick,
    failingPhase: failure.phase,
    failedInvariant: failure.invariant,
    failedMessage: failure.message,
    boardState: failure.boardState,
    eventHistory: [...failure.eventHistory],
  })
}
