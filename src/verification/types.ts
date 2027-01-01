import type { GameStateSnapshot } from '../campaign/game-state'
import type { BoosterInventory } from '../domain/boosters'
import type { Game } from '../domain/core'
import type { StoredIdleSamples } from '../domain/lifecycle'
import type { MatchEligibilityConfig } from '../domain/match-eligibility'
import type { ReplayMove } from '../domain/replay'
import type { AttemptResult } from '../domain/scoring'

/** Stable identifiers for every gameplay invariant checked by the verification framework. */
export const INVARIANT_IDS = [
  'board-dimensions-topology',
  'unique-occupant-identities',
  'occupant-cell-compatibility',
  'blocker-occupancy-consistency',
  'movement-reservations',
  'simultaneous-destination-conflicts',
  'stale-arrival-cancellation',
  'moving-settling-membership',
  'identity-preservation',
  'identity-allocation',
  'temporary-wrapped-orphans',
  'deferred-match-ownership',
  'bounded-event-processing',
  'unresolved-matches-on-settled-board',
  'legal-command-on-settled-board',
  'objective-score-validity',
  'score-objective-progression',
  'swap-move-cost',
  'rejected-action-preservation',
  'booster-inventory-consumption',
  'booster-effect',
  'terminal-state-consistency',
  'deterministic-replay',
  'engine-failure',
  'domain-exception',
] as const

export type InvariantId = typeof INVARIANT_IDS[number]

export type InvariantViolation = Readonly<{
  invariant: InvariantId
  message: string
}>

export const POLICY_NAMES = ['random', 'greedy', 'special'] as const
export type PolicyName = typeof POLICY_NAMES[number]

export const MATCH_MODE_NAMES = ['baseline', 'shadow', 'age-gate'] as const
export type MatchModeName = typeof MATCH_MODE_NAMES[number]

export type ExperimentalState = Readonly<{
  matchEligibility?: MatchEligibilityConfig
  lifecycle?: StoredIdleSamples
  boardAllIdle?: boolean
}>

export type InitialStateSnapshot = Readonly<{
  snapshot: GameStateSnapshot
  status: Game['status']
  result: AttemptResult | null
  experimental?: ExperimentalState
}>

export type PendingEventSummary = Readonly<{
  tick: number
  phase: string
  sequence: number
  kind: 'input' | 'arrival' | 'match' | 'transport' | 'terminal' | 'stability'
  occupantId?: number
  destination?: number
  causes?: readonly number[]
  swapCells?: readonly [number, number]
  commandKind?: 'swap'
}>

export type OwnerSummary = Readonly<{
  id: number
  causes: readonly number[]
}>

export type DeferredSummary = Readonly<{
  id: number
  memberIds: readonly number[]
  gateMemberIds?: readonly number[]
  owners: readonly OwnerSummary[]
}>

export type SugarCrushSummary = Readonly<{
  phase: 'intro' | 'moves' | 'specials' | 'post'
  movesBeforeBonus: number
  conversionsLeft: number
  movesAwarded: number
}>

export type ResolutionSummary = Readonly<{
  tick: number
  phase: string
  moving: readonly number[]
  settling: readonly number[]
  pending: readonly PendingEventSummary[]
  deferred: readonly DeferredSummary[]
  pendingOwners: readonly OwnerSummary[]
  chocolateCommands: readonly (boolean | null)[]
  sugarCrush: SugarCrushSummary | null
  boardAllIdle?: boolean
  matchEligibility?: MatchEligibilityConfig
}>

export type FailureBoardState = Readonly<{
  snapshot: GameStateSnapshot
  status: Game['status']
  result: AttemptResult | null
  resolution: ResolutionSummary
}>

export type PresentationEventSummary = Readonly<{
  id: string
  tick: number
  kind: string
  occupantId?: number
  cell?: number
  anchor?: number
  from?: number
  to?: number
  special?: string
  color?: string
  booster?: string
  phase?: string
  accepted?: boolean
  target?: number
  removedCount?: number
}>

export type TickStateSummary = Readonly<{
  moves: number
  score: number
  remaining: number
  status: Game['status']
  moving: number
  settling: number
  pending: number
  deferred: number
}>

export type HistoryEntry =
  | Readonly<{
    type: 'command'
    tick: number
    index: number
    kind: 'swap' | 'booster'
    outcome: 'pending' | 'accepted' | 'rejected' | 'failed'
  }>
  | Readonly<{
    type: 'tick'
    tick: number
    due: readonly PendingEventSummary[]
    presentationCount: number
    presentation: readonly PresentationEventSummary[]
    state: TickStateSummary
  }>

export type FailureDetail = Readonly<{
  invariant: InvariantId
  message: string
  tick: number
  phase: string
  commandIndex: number
  boardState: FailureBoardState
  eventHistory: readonly HistoryEntry[]
}>

export type CommandOutcome = Readonly<{
  accepted: boolean
  reason?: string
  game: Game
  inventory: BoosterInventory
  digest: string
}>

/** Full ordered command issued in an attempt (including rejected probes). */
export type VerificationCommand = ReplayMove
