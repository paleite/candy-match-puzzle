# Implementation Plan: Mechanical fidelity re-evaluation

## Goal

Address the P0/P1/P2 findings from the `a9bbe14` re-evaluation while keeping the existing deterministic resolution architecture and explicit distinction between reference-conformance and characterization tests.

## Audited revision

- Base commit: `a9bbe14aa99d880a4dda3a57e42b0ba09ae7b550`
- Scope: match settlement causality, per-group match resolution, validation/execution snapshot consistency, deferred match context, special activation ordering, deferred chocolate causality, Wrapped coverage, and test classification.

## Findings and target contracts

### P0-1 Causal transport dependency replaces geometric proximity

**Defect:** `pendingArrivalCanAffect` deferred any pattern whose expanded bounding region contained a pending same-color arrival.

**Target:** `transport.ts` exposes `transportSuccessors` and `futureTransportCells`, following the same explicit edge priority, vertical-supply diagonal rule, blockers, occupancy, overlay terminal behavior and dynamic fallback as transport. `resolveMatches` checks whether placing a same-color pending mover at an actually reachable future transport position changes the pattern using `groups()`. A mover blocked by the pattern, frosting, unplayable cells or intervening occupants does not defer it; explicit diagonal/portal paths outside the old region do.

### P0-2 Ready and deferred match groups are partitioned

**Defect:** One deferred pattern returned before resolving every pattern.

**Target:** `resolveMatches` partitions detected groups into ready and deferred groups. Ready groups create specials, execute damage and schedule transport immediately. Only deferred groups remain on the board and schedule a retry match at the earliest relevant arrival tick. Tests pin ready red resolution alongside deferred blue resolution.

### P0-3 Validation and activation share one snapshot

**Defect:** `validateCommand` filtered moving occupants while `acceptCommand` called `groups()` on the unfiltered board for special activation.

**Target:** `specials.ts` exports `eligibleGroups(board, movingIds, size)`; `validateCommand` and `acceptCommand` both use it. Moving occupants cannot make a swap legal or activate an unrelated special.

### P0-4 Deferred match context survives retries

**Defect:** Deferred retry events dropped `preferredAnchors`.

**Target:** `ResolutionEvent` match payloads carry `preferredAnchors`, `preferredOccupantIds` and `causes`. Preferred anchors are resolved by stable occupant ID against the later settled board, filtered to occupants belonging to the deferred formation. `Resolution.pendingMatch` preserves that context across the arrival-phase no-op and post-transport match scheduling. Deferred causes keep the originating chocolate command open.

### P1-5 Classification precedes matched special activation

**Defect:** `acceptCommand` pre-activated a matched Striped/Wrapped special, removing matched cells before `resolveMatches` could classify a five-match and create a Color Bomb.

**Target:** When a single matched special belongs to the resulting eligible match group, `acceptCommand` skips pre-activation and lets the match wave classify, create and activate the special during match execution. Wrapped/Striped five-match tests require both the Color Bomb creation and the existing special activation. Color Bomb/Fish explicit targeting precedence remains a documented provisional boundary.

### P1-6 Deferred match chocolate causality

**Defect:** Deferred match events carried no causes, so `completeCommands` could spread chocolate before the deferred match resolved.

**Target:** Deferred retry events merge the deferred pattern cell causes and preserve them through `pendingMatch`. `completeCommands` treats pending match causes and `pendingMatch.causes` as pending command work.

### P1-7 Wrapped settlement coverage

**Target:** Retain moving/settling guard coverage and add two simultaneous armed Wrapped candies falling independently to settled anchors before their second blasts.

### P2-8 Test categories

**Target:** Test suite descriptions use `[reference-conformance]` for documented/corroborated behavior or required architectural contracts, and `[characterization]` for tests that only pin provisional project behavior. The distinction is recorded in `docs/architecture.md` and this document.

## Validation

- Targeted red tests confirmed defects before fixes for causal dependency, partition, anchor context, snapshot equality, matched special classification and deferred chocolate causality.
- `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Outcome (2026-12-27)

- Implemented transport-reachability dependency checks and per-group ready/deferred match resolution.
- Added shared `eligibleGroups` snapshot filtering for validation and command activation.
- Preserved preferred occupant IDs and causes through deferred match retries and `pendingMatch`.
- Deferred matched Striped/Wrapped/Fish activation to the match wave.
- Added characterization/reference-conformance suite labels and extended portal/diagonal dependency and multiple armed Wrapped coverage.
- Validation: `pnpm test` (11 files, 124 tests), `pnpm typecheck`, `pnpm lint`, `pnpm build` passed.
