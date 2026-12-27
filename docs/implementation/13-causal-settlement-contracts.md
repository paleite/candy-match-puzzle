# Implementation Plan: Causal settlement and ownership contracts

## Goal

Make match settlement, transport dependency detection, deferred match ownership and causal completion explicit domain contracts. The implementation must prevent the audited classes of defects without adding scenario-specific timing heuristics.

## Audited baseline

- Repository: `/Users/patrickeriksson/dev/candy-match-puzzle`
- Audited revision: `7f6a242bac723093ae7efbeed83f71d45bfe25a5`
- Current `main`: `7f6a242` (no commits since the audited revision at the start of this pass)
- Baseline validation: `pnpm test` passed 11 files and 124 tests. `pnpm typecheck`, `pnpm lint` and `pnpm build` passed.

## Current state

- `src/domain/transport.ts` defines `transportSuccessors()` and `futureTransportCells()` for speculative movement, and `planTransport()` for actual execution. The two mechanisms do not share allocation rules.
- `src/domain/match-resolution.ts` evaluates one pending arrival at a time in `pendingArrivalTick()`. It cannot represent joint dependencies, intermediate-position false positives or competing allocations.
- `src/domain/resolution.ts` stores one global `pendingMatch?: MatchRequest`. Object spreading merges requests and permits overwriting independent preferred anchors and causes.
- `src/domain/match-resolution.ts` `retryRequest()` merges all deferred causes into one retry payload. A completed command can remain pending because an unrelated deferred formation remains.
- `src/domain/gameplay-rules.ts` `completeCommands()` derives pending causes from event payloads and `pendingMatch`.
- Match eligibility is distributed between `specials.ts` `eligibleGroups()`, `interaction.ts` `validateCommand()`, `command-resolution.ts` `acceptCommand()`, `match-resolution.ts` `resolveMatches()`, and `resolution.ts` input handling. `settling` is not consistently included in in-flight exclusion.
- `resolveMatches()` classifies ready groups from one snapshot, then executes damage against changing state. A canceled anchor can still receive a planned special.
- Match events can carry stale anchor context. Retry events can duplicate or retain obsolete context.

## Target design

### 1. Authoritative transport projection

`src/domain/transport.ts` owns both execution and projection.

- Keep `canReceiveCandy()`, `planTransport()` and `applyTransport()` as the only definitions of transport allocation and application.
- Delete `transportSuccessors()` and `futureTransportCells()`.
- Add `projectTransport()` that repeatedly invokes `planTransport()` and `applyTransport()` over a projected board, using `movingIds` and pending arrival ticks. The projection excludes future random dispenser spawns and future special effects.
- `projectTransport()` returns the projected settled board and final positions. It never mutates the authoritative game, RNG or queue.

### 2. Causal settlement dependency

`resolveMatches()` computes the committed transport projection once per invocation. A detected pattern is deferred only when the projected settled board changes that pattern's membership or classification.

A pattern is ready when the projected board contains exactly one match group at the projected positions of the pattern's original occupant IDs, with the same special classification. Otherwise the pattern is deferred. This handles joint dependencies because all committed movers are projected together. It excludes intermediate-pass-through false positives because only final projected positions are compared.

### 3. Owned match context

Create `src/domain/match-context.ts` with these types and helpers:

```ts
export type MatchOwner = Readonly<{
  id: number
  preferredOccupantIds: readonly number[]
  causes: Causes
}>

export type DeferredMatch = Readonly<{
  id: number
  memberIds: readonly number[]
  owners: readonly MatchOwner[]
}>

export type MatchContext = Readonly<{
  nextOwnerId: number
  nextDeferredId: number
  pendingOwners: readonly MatchOwner[]
  deferred: ReadonlyMap<number, DeferredMatch>
}>
```

- A `MatchOwner` is the smallest ownership unit. A command or direct match request creates one owner.
- A `DeferredMatch` owns the formation's stable member occupant IDs and references independent owner claims.
- When patterns merge, claims merge by owner ID. When a formation splits, each new deferred record receives only claims whose preferred occupant belongs to that split.
- When a deferred member is destroyed, `recordDamage()` removes the affected deferred record and releases its context.
- Resolution consumes `pendingOwners` and stores only claims attached to unresolved formations.

### 4. Event payloads are wakeups only

- Change match events to `{ kind: 'match' }`. Match events carry no anchors or causes.
- Add `scheduleMatchWakeup(state, tick)` in `src/domain/resolution.ts`. It keeps at most one pending match wakeup at the earliest required tick. Later obsolete match wakeups are removed when an earlier wakeup replaces them.
- Stale wakeup events cannot restore context because context lives in authoritative `Resolution.matchContext`.

### 5. Unified eligibility

Create `src/domain/eligibility.ts`:

```ts
export function inFlightIds(
  moving: ReadonlySet<number>,
  settling: ReadonlySet<number>,
): ReadonlySet<number>

export function isSelectableOccupant(
  game: Game,
  index: number,
  id: number,
  inFlight: ReadonlySet<number>,
): boolean
```

- Swap validation and selection exclude `moving ∪ settling`, overlay, armed and stale identities.
- Match detection excludes `moving ∪ settling` occupants and keeps armed, licorice and bomb cells out of color matching.
- Transport sources exclude the current `moving` set and overlay. Arrived occupants in `settling` can be allocated in the same transport phase, which matches multi-cell fall semantics.
- Wrapped delayed effects wait while the armed occupant is in flight.
- Fish targeting continues to target logical board cells, including occupied destinations of moving occupants. A direct blast at that destination removes the occupant and cancels the pending arrival.
- Ready match execution uses the same settled eligibility snapshot.

### 6. Ready match commitment

`resolveMatches()` plans ready groups from one settled snapshot:

- Create immutable plans containing pattern cells, causes, creation anchor, original anchor occupant ID, new special ID and color.
- Reserve creation anchors before executing any ready group.
- Execute ready groups in deterministic group order against the current state.
- Before a group executes, cancel its planned creation if its original anchor occupant is no longer present or no longer has the planned identity.
- Apply match damage to the planned cells. The effect pipeline consumes each surviving occupant at most once.
- Place surviving creations only at empty anchor cells after all ready damage. Existing special activation still occurs in the effect pipeline and remains wave-deduplicated.
- Attribute damage, scoring and chocolate removal to each group's original causes.

### 7. Causal completion

`completeCommands()` keeps a command pending only while one of these holds:

- A pending effect carries the command cause.
- A pending arrival destination still carries the command cause.
- A pending match owner carries the command cause.
- A deferred match contains a member cell whose current cell cause includes the command cause.

Unrelated moving candies, completed commands, destroyed formations and stale wakeups do not keep a command pending.

## File map

| Action | Path | Symbols | Purpose |
| --- | --- | --- | --- |
| Create | `src/domain/eligibility.ts` | `inFlightIds`, `isSelectableOccupant` | Shared in-flight and swap eligibility contract |
| Create | `src/domain/match-context.ts` | `MatchOwner`, `DeferredMatch`, `MatchContext`, `emptyMatchContext`, `addPendingOwner`, `pruneDeferredAfterDamage`, `pendingContextCauses` | Owned deferred match context |
| Modify | `src/domain/transport.ts` | delete `transportSuccessors`, `futureTransportCells`; add `projectTransport` | One authoritative transport implementation |
| Modify | `src/domain/match-resolution.ts` | `resolveMatches` | Projection dependency check, owned context partition, ready plan commitment |
| Modify | `src/domain/command-resolution.ts` | `acceptCommand` | Shared in-flight eligibility and pending owner creation |
| Modify | `src/domain/interaction.ts` | `validateCommand` | Shared selectable occupant contract |
| Modify | `src/domain/causality.ts` | `recordDamage` | Prune invalid deferred records on damage |
| Modify | `src/domain/delayed-effects.ts` | `resolveWrappedEffect` | In-flight guard and removed-ID filtering |
| Modify | `src/domain/gameplay-rules.ts` | `completeCommands` | Context-based pending causes |
| Modify | `src/domain/resolution.ts` | `Resolution`, `createResolution`, `advanceResolution`, `scheduleMatchWakeup` | Owned context state and single match wakeup |
| Modify | `src/machine/game-machine.ts` | `selectable` | Reject settling occupants with shared eligibility |
| Create | `tests/domain/causal-resolution.test.ts` | R01-R20 fixtures | Regression matrix |
| Modify | `tests/domain/cascade-settlement.test.ts` | deferred context assertion | Match wakeup carries no context |
| Modify | `docs/specification/rule-ledger.md` | ledger rows | Match, scheduling and blocker contracts |
| Modify | `docs/architecture.md` | architectural contracts and module ownership | New boundaries and invariants |
| Modify | `docs/implementation/11-mechanical-fidelity-regression-audit.md` | audit record | Pointer to this plan and outcome |
| Create | `docs/research/mechanical-evidence.md` entry if new evidence is found | evidence | Reference classifications |

## Implementation steps

### 1. Add eligibility and match-context modules

**Files**

- `Create: src/domain/eligibility.ts`
- `Create: src/domain/match-context.ts`

**Changes**

- Add `inFlightIds()` and `isSelectableOccupant()`.
- Add `MatchOwner`, `DeferredMatch`, `MatchContext`, `emptyMatchContext()`, `addPendingOwner()`, `pruneDeferredAfterDamage()` and `pendingContextCauses()`.
- Keep `match-context.ts` free of imports from `resolution.ts` to avoid cycles. Import `Causes` as a type from `causality.ts`.

**Code shape**

```ts
export function inFlightIds(moving: ReadonlySet<number>, settling: ReadonlySet<number>): ReadonlySet<number> {
  if (!settling.size) return moving
  return new Set([...moving, ...settling])
}

export function pruneDeferredAfterDamage(context: MatchContext, board: Board): MatchContext {
  const present = new Set<number>()
  for (const occupant of board) if (occupant) present.add(occupant.id)
  const deferred = new Map<number, DeferredMatch>()
  let changed = false
  for (const [id, record] of context.deferred) {
    if (record.memberIds.every(memberId => present.has(memberId))) deferred.set(id, record)
    else changed = true
  }
  return changed ? { ...context, deferred } : context
}
```

**Validation**

- `pnpm typecheck`.
- Unit coverage through `tests/domain/causal-resolution.test.ts`.

### 2. Replace transport prediction with authoritative projection

**Files**

- `Modify: src/domain/transport.ts`

**Changes**

- Delete `transportSuccessors()` and `futureTransportCells()`.
- Add `projectTransport(game, movingIds, arrivals, startTick)`.
- Group pending arrivals by occupant ID, using the earliest tick.
- At each projected arrival tick, remove due occupants from the projected moving set.
- Call `planTransport({ ...game, board }, projectedMoving)`.
- Call `applyTransport(board, transfers)`.
- Add each transferred occupant to the projected moving set with an arrival at `tick + 1`.
- Stop when no projected moving occupants remain.
- Throw `Error('Transport projection budget exhausted')` after 4096 iterations.

**Code shape**

```ts
export type TransportProjection = Readonly<{ board: Board }>

export function projectTransport(
  game: Game,
  movingIds: ReadonlySet<number>,
  arrivals: readonly Readonly<{ occupantId: number; tick: number }>[],
  startTick: number,
): TransportProjection
```

**Validation**

- Existing `tests/domain/transport.test.ts`.
- New R04-R07 cases in `tests/domain/causal-resolution.test.ts`.

### 3. Replace global deferred context in resolution

**Files**

- `Modify: src/domain/resolution.ts`

**Changes**

- Replace `pendingMatch?: MatchRequest` with `matchContext: MatchContext`.
- Change match event payload to `{ kind: 'match' }`.
- Add `scheduleMatchWakeup(state, tick)`.
- At input handling, validate with `inFlightIds(state.moving, state.settling)`.
- At arrival handling, keep the existing `moving` to `settling` transition and transport scheduling.
- At transport handling, schedule one match wakeup at the transport tick when arrivals occurred.
- Use `state.matchContext.deferred.size > 0` in terminal and completion guards.

**Code shape**

```ts
export function scheduleMatchWakeup(state: Resolution, tick: number): Resolution {
  const matches = state.queue.pending.filter(event => event.payload.kind === 'match')
  if (matches.some(event => event.tick <= tick)) return state
  const remaining = matches.length ? state.queue.pending.filter(event => event.payload.kind !== 'match') : state.queue.pending
  const queue = schedule({ ...state.queue, pending: remaining }, tick, 'match', { kind: 'match' })
  return { ...state, queue }
}
```

**Validation**

- Existing cascade, command-resolution and chocolate-causality tests.
- New context ownership cases R08, R09, R13, R14, R16.

### 4. Rewrite `resolveMatches()` around projection and owned contexts

**Files**

- `Modify: src/domain/match-resolution.ts`

**Changes**

- Build `settledBoard` by excluding `inFlightIds(state.moving, state.settling)`.
- Return unchanged while `state.settling.size > 0` because transport has not decided the arrived occupants yet.
- Detect patterns with `groups(settledBoard, 8)`.
- Compute one `projectTransport()` projection when `state.moving.size > 0`.
- For each pattern, call `patternChangedByProjection(projected.board, pattern, settledBoard)`.
- Partition patterns into ready and deferred groups.
- Gather each pattern's owners from old deferred records intersecting its member IDs and from `state.matchContext.pendingOwners`.
- Filter each owner claim to preferred occupant IDs in the pattern. Keep a claim when it has a matching preferred ID or a cause matching the pattern's cell causes.
- Build ready plans with immutable creation anchors and anchor occupant IDs.
- Execute ready plans in deterministic pattern order with the anchor-presence guard.
- Build the next deferred map from surviving deferred patterns and retained volatile old records.
- Clear `pendingOwners`.
- Schedule a match wakeup when deferred records remain.
- Schedule transport only when ready patterns executed.

**Code shape**

```ts
type ReadyCreation = Readonly<{ id: number; anchor: number; occupantId: number; color: Color; special: Special }>
type ReadyPlan = Readonly<{ pattern: MatchGroup; causes: Causes; creation?: ReadyCreation }>
```

**Validation**

- Existing 124 tests after updating the stale retry-payload assertion.
- R01-R03, R08-R10, R13, R17-R19.

### 5. Update command, interaction, damage, delayed effects and completion

**Files**

- `Modify: src/domain/command-resolution.ts`
- `Modify: src/domain/interaction.ts`
- `Modify: src/domain/causality.ts`
- `Modify: src/domain/delayed-effects.ts`
- `Modify: src/domain/gameplay-rules.ts`
- `Modify: src/machine/game-machine.ts`

**Changes**

- `validateCommand()` takes an in-flight ID set and uses `isSelectableOccupant()` and `eligibleGroups()`.
- `acceptCommand()` uses `inFlightIds()` and adds a pending owner through `addPendingOwner()` before scheduling a match wakeup when effects are present.
- `acceptCommand()` no-effect branch passes the request to `resolveMatches()` directly.
- `recordDamage()` calls `pruneDeferredAfterDamage()` with the post-damage board.
- `resolveWrappedEffect()` uses `inFlightIds()` for its guard and filters both moving and settling sets by removed IDs.
- `completeCommands()` collects pending causes from pending effects, moving arrival destinations and `pendingContextCauses()`.
- `selectable()` in `src/machine/game-machine.ts` uses `isSelectableOccupant()` with `inFlightIds()`.

**Validation**

- `tests/domain/interaction-validation.test.ts`
- `tests/domain/command-resolution.test.ts`
- `tests/domain/protection.test.ts`
- `tests/domain/chocolate-causality.test.ts`
- R10-R12, R15.

### 6. Add regression matrix R01-R20

**Files**

- `Create: tests/domain/causal-resolution.test.ts`
- `Modify: tests/domain/cascade-settlement.test.ts`

**Changes**

- Use only existing domain exports and `tests/domain/fixtures.ts`.
- Specify initial board, occupant IDs, topology, moving/settling state, pending events, preferred anchors, causal ownership, seed and expected transitions in each fixture helper.
- Classify each suite with `[reference-conformance]`, `[architectural-invariant]` or `[characterization]`.

**Validation**

- `pnpm test` passes all files.

### 7. Update documentation

**Files**

- `Modify: docs/specification/rule-ledger.md`
- `Modify: docs/architecture.md`
- `Modify: docs/implementation/11-mechanical-fidelity-regression-audit.md`
- `Modify: docs/research/mechanical-evidence.md`

**Changes**

- Record projection and causal dependency contracts under scheduling and gravity rules.
- Record owned match context and single-wakeup lifecycle.
- Record ready-match commitment semantics and anchor cancellation.
- Record in-flight eligibility table.
- Record unresolved reference questions without asserting parity.

**Validation**

- Docs match the implemented symbols and tests.

## Edge cases and failure behavior

- An unrelated mover adjacent in bounding box but not reachable by `planTransport()` does not defer a ready match.
- A mover passing through a matching position but not settling there does not defer a ready match.
- Two movers that jointly complete a cross, square or connected group defer the existing pattern together.
- Two movers competing for one destination follow `planTransport()` allocation.
- An old deferred record whose member is destroyed is removed by `recordDamage()`.
- A stale match wakeup with no surviving deferred context is a no-op.
- Two independent deferred formations keep separate owner claims and anchors.
- A pattern split distributes owner claims by member occupant ID.
- A ready group whose anchor occupant was consumed by an earlier ready group does not create a special.
- A match event never carries anchor or cause context.
- Resolution budget exhaustion continues to finalize the attempt as failed.

## Acceptance criteria

- `transportSuccessors()` and `futureTransportCells()` no longer exist.
- `projectTransport()` uses `planTransport()` and `applyTransport()` directly.
- Joint incoming arrivals can defer a pattern without subset enumeration.
- Independent deferred operations keep separate preferred anchor ownership.
- A destroyed or resolved formation releases its context.
- Match wakeup events carry no context.
- At most one pending match wakeup exists.
- Ready match creation is canceled when its original anchor occupant was consumed.
- Swap validation, match detection, special effects and delayed Wrapped effects use shared in-flight eligibility.
- `completeCommands()` follows pending causal ownership instead of global board activity.
- R01-R20 have executable tests using the actual domain pipeline.
- `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm build` pass.

## Architectural alternatives and decision record

| Alternative | Decision | Reason |
| --- | --- | --- |
| Duplicate successor traversal | Rejected | It diverges from competing allocations, reservations, priorities and dynamic fallback. |
| Enumerate subsets of arrivals | Rejected | Combinatorial and still disconnected from actual transport allocation. |
| Global animation/settlement barrier | Rejected | Delays unrelated board activity and couples logical time to presentation. |
| Exact committed-transport projection using `planTransport()` | Selected | One transport implementation, bounded cost, deterministic, captures joint and competing effects. It excludes speculative refills and effects. |
| Global pending request object | Rejected | Overwrites independent ownership and retains unrelated causes. |
| Per-owner claims attached to deferred formations | Selected | Explicit ownership, merging and splitting, cancellation on destruction, no global arrays. |
| Context-bearing match events | Rejected | Older events can restore stale anchors and causes. |
| Context-free match wakeups | Selected | Authoritative state owns all context. |
| Snapshot ready plans with anchor guard | Selected | Atomic classification, deterministic order, prevents invalid anchor creation and duplicate consumption. |

## Confirmed defects and outcomes

| ID | Current behavior | Expected behavior | Source | Root cause | Reproduction | Correction | Verification | Remaining uncertainty |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| D1 | One pending arrival evaluated at a time | Joint committed arrivals change formation classification together | `src/domain/match-resolution.ts` `pendingArrivalTick` before this change | Per-arrival heuristic could not represent joint effects | R01, R02, R03 | Project all committed movers once through `projectTransport` and compare projected group membership and classification | R01-R03 pass | Exact Candy Crush concurrent settlement timing is not controlled-observed |
| D2 | Prediction used `transportSuccessors`/`futureTransportCells` on a static snapshot | Dependency analysis uses the same transport allocation as execution | `src/domain/transport.ts` | Two implementations of transport semantics diverged under competition, reservations, priority and vacant destinations | R04-R07 | Deleted successor helpers and derived projection only from `planTransport`/`applyTransport` | R04-R07 and existing transport tests pass | Future random refills and future special effects are intentionally excluded from projection |
| D3 | Single `pendingMatch` overwrote independent preferred anchors and causes | Independent deferred operations retain own anchors and causes | `src/domain/resolution.ts`, `src/domain/match-resolution.ts` | Global request object had no operation ownership | R08, R09, R12 | Added owned `MatchContext` with `MatchOwner` claims and stable deferred member IDs | R08, R09, R12 pass | None architectural. Reference cascade anchor bias remains provisional |
| D4 | Retry merged all request causes and could retain unrelated pending work | Completion follows only surviving causal work | `src/domain/match-resolution.ts`, `src/domain/gameplay-rules.ts` | Global cause merging had no ownership or invalidation | R10, R11 | Pending causes derive from pending effects, moving arrival destinations, pending owners and deferred member cells; damage prunes destroyed formations | R10, R11, chocolate tests pass | Exact chocolate spread timing remains provisional |
| D5 | Stale retry events carried context | Obsolete wakeups cannot restore context | `src/domain/resolution.ts` | Match event payload carried anchors and causes | R14, R16 | Match events are context-free; `scheduleMatchWakeup` keeps one earliest wakeup | R14, R16 pass | None architectural |
| D6 | Ready groups classified from one snapshot executed against changing board; canceled anchor could still receive special | Committed classification plus explicit anchor cancellation and single consumption | `src/domain/match-resolution.ts` | Snapshot classification and state-driven execution were mixed without commitment rules | R17 | Ready plans reserve anchors and original anchor occupant IDs; canceled plans do not create; surviving creations placed only at empty anchors | R17-R20 pass | Exact simultaneous ready-group ordering in Candy Crush is not controlled-observed |
| D7 | Eligibility distributed across moving/settling checks; settling not rejected for swaps | One in-flight contract across validation, detection, effects and selection | `src/domain/interaction.ts`, `src/domain/specials.ts`, `src/domain/command-resolution.ts`, `src/domain/delayed-effects.ts`, `src/machine/game-machine.ts` | Repeated ad hoc set checks treated related occupancy states inconsistently | Existing moving snapshot test, R15 and new predicate use | Added `inFlightIds` and `isSelectableOccupant` and routed consumers through them | Full suite passes | Logical blasts can still hit moving destinations; reference behavior for special activation during transit is unobserved |

## Implementation outcome (2026-12-27)

- Added `src/domain/eligibility.ts` and `src/domain/match-context.ts`.
- Replaced `transportSuccessors()` and `futureTransportCells()` with `projectTransport()` using `planTransport()` and `applyTransport()`.
- Replaced `Resolution.pendingMatch` with owned `Resolution.matchContext`, context-free match wakeups and single-wakeup coalescing.
- Made ready match planning/commitment explicit with anchor cancellation.
- Routed command completion through pending causal ownership and pruned destroyed deferred formations in `recordDamage()`.
- Added R01-R20 in `tests/domain/causal-resolution.test.ts` using the actual domain pipeline.
- Validation: `pnpm test` passed 12 files and 144 tests. `pnpm typecheck`, `pnpm lint` and `pnpm build` passed.

## Open reference questions

- Exact Candy Crush evaluation timing when an existing pattern is visible while another column is still falling.
- Stripe orientation for player and cascade matches.
- Cascade special creation anchor selection.
- Modern Fish combination behavior and target priorities.
- Exact multilayer blocker interaction frequency.
- Platform-dependent Color Bomb converted-special activation.

These remain provisional and do not change the architectural invariants above.
