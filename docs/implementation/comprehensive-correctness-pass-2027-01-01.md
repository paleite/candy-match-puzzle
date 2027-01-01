# Comprehensive gameplay correctness, reliability and regression-prevention pass (2027-01-01)

Reference preparation revision: `744d5a9`. Repository HEAD at start: `744d5a9`. Integrated increments, verification results and commit SHAs are recorded below.

## Scope and ownership

Wave-one investigations and their exclusive writable paths:

- **A — Shuffle correctness:** `src/domain/shuffle.ts`, `gameplay-rules.ts`, related boosters/tests.
- **B — Legal moves and directional evaluators:** `src/domain/legal-commands.ts`, `hint.ts`, `simulation/simulator.ts`, `solver/beam.ts`, `solver/rollout.ts`, related tests.
- **C — Invariant framework and stress runner:** `src/verification/**`, `tools/stress-campaign.mjs`, `tools/reproduce-failure.mjs`, verification tests/docs; no production imports.
- **D — Presentation reconstruction and lifecycle:** `src/presentation/plan.ts`, `player.ts`, `pixi-renderer.ts`, presentation tests and browser acceptance harness.
- **E — Concurrent matching, shadow and ownership:** `resolution.ts`, `match-resolution.ts`, `match-context.ts`, `command-resolution.ts`, `temporary-wrapped.ts`, concurrent/causal tests.
- **F — Read-only lifecycle/identity audit:** audit report with findings F1–F8.

The parent owns shared contracts, integration, replay/attempt compatibility, difficulty/rollout tooling, final verification, commits and this document. Workers did not commit or push. Levels were not retuned from assessment results; `docs/research/level-difficulty-baseline.json` is unchanged.

## Finding status key

- **Confirmed and fixed** — reproduced, corrected, verified and committed.
- **Confirmed and still open** — reproduced or evidenced, not yet corrected.
- **Reproduced historical regression already fixed** — previously observed, now has a regression check.
- **Plausible risk requiring further evidence** — supported by code/static evidence but not demonstrated in play.
- **Intentional behavior** — documented decision or provisional rule.
- **Unverified original-game behavior** — King/modern-client behavior without runtime verification.

## Findings

| ID | Area | Severity | Status | Finding and reproduction | Root cause | Affected files | Decision / fix | Verification | Remaining uncertainty | Commit |
|---|---|---|---|---|---|---|---|---|---|---|
| W1-A | Shuffle | High | Confirmed and fixed | Special-only/zero-visible-change shuffle could be accepted and spend inventory despite unchanged appearance; <2 eligible candies could still take an accepted path. Reproduced in `tests/domain/shuffle.test.ts` (special-only boards, temp-only boards, single eligible, unchanged shuffle). | No visible-appearance-change predicate or minimum eligible-count guard: shuffle could accept a no-op permutation, and manual booster rejection semantics (`unsafe-shuffle`, unchanged state/inventory) were not explicit. | `src/domain/shuffle.ts`, `src/domain/gameplay-rules.ts`, tests | Compare visible fields (color, special, licorice, temporary) via `hasVisibleChange`; return null/`unsafe-shuffle` for <2 eligible or exhausted visible-change attempts; preserve deterministic bounded RNG, unchanged state/inventory on rejection; document auto-recovery; share legal-command check. | `tests/domain/shuffle.test.ts` 13 tests; focused cross tests 40 passed; final `pnpm test` green. | Project shuffle rules remain provisional; no human play claim. | `3052e1f` |
| W1-B | Legal moves / directionality | High | Confirmed and fixed | Greedy simulator enumerated only one swap direction; beam/rollout/hint/shuffle each had separate validation; Striped+Striped anchor differed by swap direction; scoring could bias toward one special side; engine failures were not classified. Reproduced in `tests/domain/legal-commands.test.ts`, `directionality.test.ts`, `legal-commands-engine-failures.test.ts`. | Duplicated directional validation and scoring; canonical-only pair iteration in simulator; no engine-failure field in `SimulationReport`/rollout. | `src/domain/legal-commands.ts` (new), `hint.ts`, `gameplay-rules.ts`, `simulation/simulator.ts`, `solver/beam.ts`, `solver/rollout.ts`, tests | Shared `legalCommands`/`hasLegalCommand`/`findLegalCommand`/`compareCommands` enumerating canonical and reverse directions; deterministic tie-break; visible-state scoring using actual combination footprints/damage/objectives (no seed/itemRng); one visible-only cached view per `chooseMove`; `SimulationReport.engineFailures`; `greedyReference`/`rolloutAttempt` return `engineFailed` without throwing. | 6 focused files / 68 tests passed; byte-identical scoring outputs pre/post view optimization; 15-level greedy median 1090.5→1076.6 ms under load; `assess-budget` and full suite green. | Greedy/rollout remain visible-state heuristics, not optimal solvers or parity claims. | `3052e1f` |
| W1-C | Invariant framework | High | Confirmed and fixed | No permanent deterministic invariant/stress verification or failure artifact reproduction/minimization; long sugar-crush cascade event volume was unmeasured. Reproduced with long Level 1 seed 101 cascade and boundary-limit artifact. | Verification relied on targeted fixtures without a cross-system tick observer, artifact schema or campaign stress runner. | `src/verification/**` (new), `tools/stress-campaign.mjs`, `tools/reproduce-failure.mjs`, `docs/verification/gameplay-invariants.md`, tests | Added 25 invariant IDs, phase-aware session driver over production entry points, deterministic artifact schema/fingerprints, delta-debug reproduction, visible policies, 200-level stress matrix; raised verification event guard to 262,144 after confirming bounded completion; added package scripts. | 2 framework test files / 36 tests passed; focused eslint/tsc clean; final baseline stress sweep all 200 levels × 3 policies (600 attempts) 0 failures (303 wins / 297 losses), 0 incomplete, probes + replay checks enabled; experimental sweep levels 1–20 × shadow/age-gate × 3 policies (120 attempts) 0 failures; boundary artifact reproduced exact tick/phase and minimized 3→1 commands; artifact reproduction/minimization verified. | Production event/presentation volume risk for long Cascades remains documented (Level 1 seed 101: 1067 ticks / ~19k queue events / ~12k presentation events / score 81,020). No production imports from framework. | `3052e1f` |
| W1-D | Presentation reconstruction | High | Confirmed and fixed | Plan-only tests could not detect Pixi display-object leaks; stationary in-place creation could reveal before its triggering damage; player completion/cancellation did not fully clear tasks/handles; renderer wrappers/effects could leak. Reproduced with presentation reconstruction probes and real-browser harness. | Generic cause dependencies did not identify the triggering damage event; player/renderer lifecycle lacked complete reset/cleanup and inspectable handles. | `src/presentation/plan.ts`, `player.ts`, `pixi-renderer.ts`, `acceptance/presentation/oracle.ts`, `browser-harness.ts`, `renderer.acceptance.ts`, `README.md`, `tests/domain/presentation-reconstruction.test.ts` | Added specific `creationTrigger` dependency (anchor cell + reused occupant ID + cell delay); player completion resets paused/active, final-applies once, cancels/clears tasks/handles; renderer tracks `busyOccupants`/`activeHandles` in `inspect()` and reconciles handles/effects/pop/creation wrappers on completion/cancellation; browser harness covers 13 scenarios. | `presentation-reconstruction.test.ts` 13 tests; presentation-focused 6 files / 33 tests; acceptance 8 files / 97 tests; final real-browser harness 13 scenarios passed; F1 probe `4->12` creation e40 start 0.620 = trigger e24 start 0.620; `3->11` falling reveal 0 and stationary wrapped reveal 0.32 preserved. | Real-browser harness mounts the Pixi stage rather than a full React app mount; native/modern visual timing remains unverified calibration. | `3052e1f` |
| W1-E | Concurrent matching | High | Confirmed and fixed | Shadow config disappeared on the next resolution and shadow cached `boardAllIdle` leaked onto authoritative `Game`; coalesced match requests lost causes/swap exemptions; deferred records survived in-place reconfiguration; Color Bomb exclusion scraped presentation events; overlay-absorbed temporary wrapped second blast left an orphaned proxy. Reproduced in shadow/concurrent/lifecycle tests. | `createResolution` stripped shadow metadata; `mergeMatchRequests` retained one swap pair; no domain metadata for created/reconfigured IDs; deferred pruning was damage-only; temp wrapped lifecycle assumed overlay removal removed the proxy. | `src/domain/resolution.ts`, `match-resolution.ts`, `match-context.ts`, `command-resolution.ts`, `temporary-wrapped.ts`, tests | Explicit `ShadowDiagnosticSession`/`ResolutionOptions.shadowSession`/`shadowDiagnosticSession(state)` with shadow-local cache and never writing experimental fields onto authoritative `Game`; merge every cause and canonicalize/dedupe scoped swap exemptions; `MatchResolutionMetadata` (`createdOccupantIds`, `reconfiguredLifecycleIds`) drives Color Bomb exclusion and `pruneDeferredByOccupantIds`; force-retire overlay-absorbed temporary wrapped with removal/scoring/HUD presentation and moving/settling cancellation. | `shadow-session.test.ts` 5, `concurrent-match-requests.test.ts` 7, `concurrent-match-lifecycle.test.ts` 17+overlay/countdown, `match-lifecycle-binding.test.ts` 6; focused 10 files / 149 tests; final suite green; `stress` experimental subset 120-attempt shadow+age-gate sweep 0 failures. | F6 latent lifecycle epoch remains a future risk; runtime concurrent settings/provenance still unresolved static-only. | `3052e1f` |
| W1-F | Occupant lifecycle / identity audit | High | Audit complete; F1–F5 fixed, F6–F8 residual | Read-only audit of in-place identity reuse, deferred ownership, replay/saved-attempt and activation assumptions across domain/presentation/campaign. Findings F1–F8; historical `fallsAfterCreation` regression revalidated. | Mixed identity reuse, deferred context and presentation/campaign boundaries lacked explicit contract tests. | Audit report; fixes in W1-D/E/parent; `tests/domain/gameplay-invariants*.test.ts`, replay tests | F1 fixed by `creationTrigger`; F2 fixed by replay engine revision/assessment; F3–F5 fixed by W1-E; F6 documented latent risk; F7 no-resurrection enforced by verification invariants; F8 baseline attempts intentionally omit experimental metadata. | Audit report `agent://LifecycleAudit`; revalidated L1 seed 1 `3->11` falling striped reveal 0 and `4->12` wrapped reveal 0.32 with prior movement history; final invariant/replay tests green. | F6 lifecycle epoch not added; F7 identity maps rely on verification contract; F8 experimental attempt restore remains baseline-only. | `3052e1f` (audit + fixes) |

### Lifecycle audit findings F1–F8

| Finding | Severity | Status | Evidence / decision | Verification |
|---|---|---|---|---|
| F1 Presentation creation could start before triggering damage | High | Confirmed and fixed (W1-D) | Dependence on the specific damage event whose cells contain anchor and removed IDs contain reused occupant ID, offset by cell delay. | `presentation-reconstruction.test.ts` F1 positive and negative controls; browser harness creation trigger check. |
| F2 Replay compatibility across engine/level/budget changes was invalid | High | Confirmed and fixed (parent) | Engine revision `2` on replays/exports/attempts, legacy unversioned compatibility, `checkHumanReplay` statuses, accepted-move accounting and historical level validation. | `tests/domain/replay-compatibility.test.ts` 6 tests; `assess-budget` Level 1 paste-17 smoke. |
| F3 Deferred match records survived in-place reconfiguration | High | Confirmed and fixed (W1-E) | `MatchResolutionMetadata` created/reconfigured IDs and `pruneDeferredByOccupantIds`. | `match-lifecycle-binding.test.ts`, `concurrent-match-lifecycle.test.ts`. |
| F4 Overlay-absorbed temporary wrapped remained orphaned | High | Confirmed and fixed (W1-E) | Force retire temporary wrapped identity with removal/scoring/HUD presentation and movement cancellation. | `concurrent-match-lifecycle.test.ts` overlay/countdown tests; invariant temporary-wrapped-orphans. |
| F5 Color Bomb exclusion scraped presentation events | High | Confirmed and fixed (W1-E) | Domain metadata `createdOccupantIds` passed/returned from `resolveMatches`; command resolution uses metadata. | `match-lifecycle-binding.test.ts` multiple ready plans; `color-bomb-precedence.test.ts`; invariants identity-preservation. |
| F6 Latent lifecycle epoch for future activation dedup | Low / future | Plausible risk requiring further evidence | Same-wave activation dedup is currently guarded by stable occupant IDs; if concurrent scheduling later allows a reconfigured in-place occupant to reuse a pre-conversion activation key in one wave, an explicit lifecycle epoch would be needed. No current reproduction. | Documented limitation; existing activation dedup tests green. |
| F7 Identity maps/no-resurrection contract | Medium | Intentional verification contract | Retired IDs must not reappear; conversions reuse IDs only with creation/conversion events; new appearance must carry reasons. Production relies on these invariants rather than adding redundant defensive checks. | `gameplay-invariants.test.ts` identity-preservation/allocation negative controls; stress replay checks. |
| F8 Saved attempts omit experimental metadata | Low | Intentional baseline behavior | `saveAttempt` persists authoritative baseline `GameState`; experimental `matchEligibility`/`lifecycle`/`boardAllIdle` are intentionally not persisted into baseline attempts. Shadow diagnostics use explicit sessions; attempts with mismatched engineRevision are rejected. | `tests/domain/flash-reference.test.ts` provenance/save restore; `replay-compatibility.test.ts` revision rejection/restore. |

## Wave-one agent reports

- **Agent A (shuffle, `ds-high`):** `src/domain/shuffle.ts` now requires a visible appearance change (`color`, `special`, `licorice`, `temporary`; not just occupant IDs), returns null for fewer than two eligible candies, preserves bounded deterministic RNG/exhaustion, and rejects manual shuffle with `unsafe-shuffle` without changing state or inventory. Automatic deadlock-recovery semantics are documented in `src/domain/gameplay-rules.ts`. Added `tests/domain/shuffle.test.ts` (13 tests); focused cross tests 40 passed.
- **Agent B (legal moves/directionality, `ds-max`):** Added `src/domain/legal-commands.ts` (`legalCommands`, `hasLegalCommand`, `findLegalCommand`, `compareCommands`) enumerating canonical and reverse directions; `hint.ts`, `gameplay-rules.ts`, `shuffle.ts`, simulator, beam and rollout consume it. Simulator uses deterministic tie-break and visible combination/damage/objective scoring without seed/itemRng visibility; caches one visible-only view per `chooseMove`; adds `engineFailures`; `greedyReference`/`rolloutAttempt` expose `engineFailed`. Added `tests/domain/legal-commands.test.ts`, `directionality.test.ts`, `legal-commands-engine-failures.test.ts`; 6 focused files/68 tests passed; scoring outputs byte-identical pre/post optimization.
- **Agent C (invariant framework, `ds-max`):** Added `src/verification/` (`types`, `fingerprint`, `legal-swaps`, `invariants`, `session`, `artifact`, `replay`, `strategies`, `campaign`), `tools/stress-campaign.mjs`, `tools/reproduce-failure.mjs`, `docs/verification/gameplay-invariants.md`, and two test files (36 tests). No production imports. Baseline all-200-level 3-policy sweep found 0 failures (600 attempts) during work; invariant event guard raised after bounded long-cascade confirmation; suggested scripts added to `package.json` by parent.
- **Agent D (presentation reconstruction/lifecycle, `ds-max`):** `plan.ts` gained `creationTrigger` (specific damage event, anchor cell, reused occupant ID, cell delay); `player.ts` completion resets paused/active, applies final state once, cancels/clears tasks and handles, removes fired tasks and enforces one completion; `pixi-renderer.ts` exposes `busyOccupants`/`activeHandles`, releases handles, cleans effects/pop/creation wrappers and reconciles cancellations. Updated acceptance oracle/browser harness/renderer tests; added `tests/domain/presentation-reconstruction.test.ts` (13 tests); acceptance 8 files/97 tests and real browser harness 13 scenarios passed.
- **Agent E (concurrent matching/shadow/ownership, `ds-max` + follow-up):** Added `ShadowDiagnosticSession` and `shadowDiagnosticSession`; shadow no longer writes `matchEligibility`/`lifecycle`/`boardAllIdle` onto returned `Game`; cache refresh is shadow-local; request merging preserves every cause and canonicalized/deduped swap exemptions; cause-scoped exemptions; `MatchResolutionMetadata` and deferred pruning; temporary wrapped overlay absorption force-retirement. Added shadow-session (5), concurrent-match-requests (7), concurrent-match-lifecycle (17+overlay/countdown) and match-lifecycle-binding (6) tests; focused 10 files/149 tests passed.
- **Agent F (read-only lifecycle audit, `ds-max`):** Produced full audit report (`agent://LifecycleAudit`) with F1–F8; F1/F3/F4/F5 subsequently fixed by D/E, F2 fixed by parent replay/attempt compatibility, F6/F7/F8 documented residual/intentional behavior. Revalidated historical `fallsAfterCreation` timing regression.

## Wave-two cross-system verification

All 20 required permanent deterministic regression scenarios are covered by committed tests. New focused scenarios were added in `tests/domain/cross-system-regressions.test.ts` (simultaneous Fish+Striped creation, blast through moving occupant) and `tests/domain/replay-compatibility.test.ts` (tracked saved attempt restoration).

| # | Scenario | Permanent test coverage | Result |
|---|---|---|---|
| 1 | Five-match containing existing wrapped | `command-resolution.test.ts` five-match `it.each` (`w`, `h`, `f`) | Pass |
| 2 | Simultaneous Fish and Striped creation | `cross-system-regressions.test.ts` simultaneous square + four-line creation (distinct IDs, no `nextId` allocation) | Pass |
| 3 | Color Bomb + Wrapped | `combinations.test.ts` all special pairs both directions | Pass |
| 4 | Color Bomb + Striped | `combinations.test.ts`, `directionality.test.ts` | Pass |
| 5 | Color Bomb + Fish | `combinations.test.ts`, `color-bomb-precedence.test.ts` | Pass |
| 6 | Fish + Striped both orientations | `combinations.test.ts`, `directionality.test.ts`, `fish-striped-match-precedence.test.ts` | Pass |
| 7 | Fish + Wrapped | `combinations.test.ts` | Pass |
| 8 | Wrapped + Wrapped | `combinations.test.ts`, `directionality.test.ts` | Pass |
| 9 | Wrapped + Striped | `combinations.test.ts`, `directionality.test.ts` | Pass |
| 10 | Striped + Striped both directions | `combinations.test.ts`, `directionality.test.ts`, `legal-commands.test.ts`, `command-resolution.test.ts` | Pass |
| 11 | Two independent staggered matches | `cascade-settlement.test.ts`, `causal-resolution.test.ts` R08–R14, `match-lifecycle-binding.test.ts` | Pass |
| 12 | Falling four becoming five | `cascade-settlement.test.ts` fifth-incoming Color Bomb; `causal-resolution.test.ts` R01–R05 | Pass |
| 13 | Blast through a moving candy | `cross-system-regressions.test.ts` Color Bomb blast cancels moving arrival; `causal-resolution.test.ts` R15; `command-resolution.test.ts` moving-filtered snapshot; invariant stale-arrival checks | Pass |
| 14 | Chocolate spreading during cascade | `chocolate-causality.test.ts` | Pass |
| 15 | Shuffle insufficient eligible | `shuffle.test.ts` zero/one eligible, temp-only, special-only rejection/bounds | Pass |
| 16 | Destruction/replacement of deferred anchor | `match-lifecycle-binding.test.ts`, `causal-resolution.test.ts` R15–R17, `concurrent-match-lifecycle.test.ts` | Pass |
| 17 | Creation followed by immediate activation | `wrapped-timing.test.ts`, `flash-reference.test.ts` created-stripe activation, `protection.test.ts`, `presentation-reconstruction.test.ts` | Pass |
| 18 | Pause/cancel/restart animation | `presentation-sequencing.test.ts`, `presentation-reconstruction.test.ts`, browser harness `pause-resume`, `cancel-replace`, `restart-rapid-navigation`, `zero-timing` | Pass |
| 19 | Saved-game restoration during tracked attempt | `flash-reference.test.ts` snapshot/provenance restore; `replay-compatibility.test.ts` restored tracked human attempt resumes to same win | Pass |
| 20 | Two identical seeded runs | `turn-recording.test.ts` deterministic traces, `flash-reference.test.ts` identical seeded runs, `presentation-reconstruction.test.ts`, invariant replay checks | Pass |

Cross-system checks:
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (34 files / 346 tests), acceptance `vitest` (8 files / 97 tests) and `pnpm build` passed after integration; final verification is recorded below.
- `git diff --check` clean.

## Wave-three difficulty and replay reliability

### Reliability fixes and tooling evidence

- **Engine failure classification:** `SimulationReport.engineFailures` counts bounded `failed` terminal statuses separately from ordinary losses; `greedyReference`/`rolloutAttempt` expose `engineFailed`; `tools/difficulty-report.mjs` reports zero-failure requirement per split and lists failing seeds; `tools/assess-budget.mjs`, `tools/rollout.mjs`, `tools/solve.mjs`, `tools/rollout-campaign.mjs` carry/print engine-failure counts. `tests/domain/legal-commands-engine-failures.test.ts` covers failed game safety, ordinary loss ≠ engine failure, `greedyReference`/`rolloutAttempt` return shape and `SimulationReport` calibration/evaluation counts.
- **Replay/attempt compatibility:** `REPLAY_ENGINE_REVISION = 2`; legacy unversioned replays/exports parse; `checkHumanReplay` validates historical level/result/move accounting then candidate budget; active attempt restore rejects explicit mismatched revisions; `replay-compatibility.test.ts` 6 tests passed. `pnpm assess:budget -- --level 1 --budgets 6,7,8 --replays /tmp/paste-17.json --greedy --runs 1` exited 0 with all three budgets `fits` and `humanSummary` booster-free total 1, fits 1, all mismatch/engine categories 0; greedy won 1/1 at each budget with zero engine failures.
- **Rollout campaign reliability:** `tools/rollout-campaign.mjs` now hashes the tool plus `src/domain`, `src/solver`, `src/simulation`, `src/levels` sources; per-level fingerprints include `mode`; checkpoints validate source + level fingerprints and attempt arrays and slice reduced `runs`; workers receive the fingerprint; main loads current campaign IDs, excludes obsolete checkpoint files from reports, verifies source stability at completion, and writes report/CSV atomically. Smoke-tested in a temporary 2-level copy: `runs=1` completed with both policies and 0 engine failures; a checkpoint with duplicate attempts sliced to `runs=1`; an obsolete `level-999.json` was ignored; no source repo files were modified for the smoke. `node --check` passed for `difficulty-report.mjs`, `rollout-campaign.mjs`, `assess-budget.mjs`, `rollout.mjs`, `solve.mjs`, `stress-campaign.mjs`, `reproduce-failure.mjs`.
- **Difficulty report smoke/atomic output:** `pnpm difficulty -- --runs 1 --out /tmp/diff-smoke.json` exited 1 as expected for a short all-level screening; JSON was written atomically (no `.tmp` left), with 200 levels, `structuralPass: 200`, `engineFailureFree: 200`, `aboveFloor: 86`, `notTooEasy: 46`, and `passed: false`.
- **Fresh campaign assessment:** A fresh 100 calibration + 100 evaluation runs per level assessment of all 200 levels (40,000 attempts total, 6 workers) completed with exit 1 because acceptance criteria are not met, not because of harness failure. A matching 100/100 assessment of the pre-fix reference snapshot (`744d5a9`, exported to a temporary directory without touching the repository) was also run for like-for-like comparison.

| Metric (200 levels, 100/100) | Before fixes (`744d5a9`) | After fixes | Change |
|---|---:|---:|---:|
| Mean calibration win rate | 51.58% | 58.68% | +7.10 pp |
| Mean evaluation win rate | 50.99% | 59.15% | +8.16 pp |
| Structural pass | 200/200 | 200/200 | 0 |
| Engine failure free | not recorded by old tooling | 200/200 (0 failures across 40,000 attempts) | all clean |
| Above 20% floor (both splits) | 192/200 | 195/200 | +3 |
| Not too easy (≤90%, both splits) | 194/200 | 177/200 | −17 |
| Overall acceptance `passed` | false | false | unchanged (pre-existing failures) |

  - **After-fix failures:** 5 levels miss the 20% floor in at least one split — Level 146 (13%/20%), Level 160 (18%/27%), Level 166 (14%/23%), Level 186 (15%/7%), Level 190 (18%/14%). 23 levels exceed 90% in at least one split: Levels 2, 5, 6, 7, 9, 15, 18, 20, 21, 22, 24, 29, 30, 35, 36, 38, 39, 41, 43, 45, 51, 57, 59 (Level 39: 95%/92%). Before fixes there were 8 below-floor levels and 6 above-90 levels (union 14 failing levels); after fixes the union is 28 failing levels. Newly passing floor levels: 135, 170, 179. Newly too-easy levels: 2, 6, 7, 15, 18, 20, 22, 24, 29, 30, 36, 38, 43, 45, 51, 57, 59.
  - **Material changes:** 80 levels moved by at least 10 evaluation percentage points and 14 by at least 20 (all upward in the top changes): Level 169 43→67, 122 43→66, 185 31→54, 74 36→59, 102 46→68, 108 32→54, 132 45→67, 150 28→50, 145 41→62, 195 44→65, 134 39→60, 182 20→41, 118 48→68, 68 32→52. Largest decreases were modest: Level 90 47→37, Level 85/129 68→61 / 62→55, and Level 56 90→85. Level 1 moved 75%/71% → 81%/72%; Level 10 31%/25% → 24%/23%; Level 140 38%/49% → 53%/54%.
  - **Evaluation group means after fixes:** 1–10 79.4%, 11–20 71.6%, 21–30 79.3%, 31–40 79.5%, 41–50 75.9%, 51–60 86.3%, 61–70 55.8%, 71–80 64.1%, 81–90 52.3%, 91–100 57.8%, 101–110 52.4%, 111–120 52.6%, 121–130 51.4%, 131–140 50.0%, 141–150 43.0%, 151–160 47.6%, 161–170 45.9%, 171–180 44.8%, 181–190 43.4%, 191–200 49.9%. The progression report flags 23 adjacent evaluation pairs differing by at least 30 pp (largest: 9→10 −71, 10→11 +53, 17→18 +63, 18→19 −61, 19→20 +57, 24→25 −49, 145→146 −42, 151→152 +40, 185→186 −47, 190→191 +39).
  - **Decision:** no level tuning was applied in this pass; `docs/research/level-difficulty-baseline.json` remains unchanged and stale as intended. The increased ease and newly >90% early levels are recorded for a separate tuning decision. Raw reports: `/tmp/candy-difficulty-before.json` and `/tmp/candy-difficulty-after.json` (plus `.out` logs).
- **Level 140 strategic assessment:** Level 140 is `jelly-order`, current moves `40`, seed `240`, 5 colors, 55 playable cells, objective total 98 (26 target + 64 jelly layers + 8 frosting layers), current-engine 100/100 greedy wins 53% calibration / 54% evaluation with zero engine failures.
  - **Seed 1000284 reproduction (`--start 44 --runs 1`, evaluation):** pre-fix reference `744d5a9` gave greedy 10 moves left and rollout 33 moves left (the historical seven-move rollout win); post-fix gives greedy 7 moves left (won) and rollout 34 moves left (won, 6 moves used), both zero engine failures. The historical win is preserved; the improved greedy/rollout move choices reflect the legal-command/directionality fixes. Output is deterministic and reproducible via `pnpm assess:budget -- --level 140 --start 44 --runs 1`.
  - **Paired budget sweep (`pnpm assess:budget -- --level 140 --budgets 25,28,30,32,40 --runs 5`, evaluation seeds 1000240–1000244, 4-sample depth-2 rollout):**

| Budget | Greedy wins/5 | Rollout wins/5 | Win-rate gap (rollout−greedy) | Greedy median moves left (wins) | Rollout median moves left (wins) | Rollout max left | Rollout wins >half budget left | Engine failures |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 25 | 1 | 1 | 0 pp | 0 | 10 | 10 | 0 | 0 |
| 28 | 1 | 2 | +20 pp | 3 | 9 | 13 | 0 | 0 |
| 30 | 1 | 3 | +40 pp | 5 | 7 | 15 | 0 | 0 |
| 32 | 2 | 3 | +20 pp | 4 | 9 | 17 | 1 (33% of wins / 20% of seeds) | 0 |
| 40 | 4 | 3 | −20 pp | 5.5 | 17 | 25 | 1 (33% of wins / 20% of seeds) | 0 |

  - **Greedy-only 100-seed budget sweep (`pnpm assess:budget -- --level 140 --budgets 25,28,30,32,40 --greedy --runs 100`, evaluation seeds 1000240–1000339):**

| Budget | Greedy wins/100 | Win rate | Median left on wins | Mean left on wins | Max left | Wins >half budget left | Engine failures |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 25 | 10 | 10% | 3.5 | 4.00 | 12 | 0 (0% wins / 0% seeds) | 0 |
| 28 | 17 | 17% | 3 | 4.53 | 15 | 1 (5.9% wins / 1% seeds) | 0 |
| 30 | 19 | 19% | 5 | 5.84 | 17 | 1 (5.3% wins / 1% seeds) | 0 |
| 32 | 25 | 25% | 5 | 6.16 | 19 | 1 (4.0% wins / 1% seeds) | 0 |
| 40 | 54 | 54% | 7 | 8.52 | 27 | 4 (7.4% wins / 4% seeds) | 0 |

  - **Interpretation:** greedy win rate increases monotonically with budget on 100 seeds; the paired 5-seed rollout sample shows higher rollout win rates at 28–32 (+20 to +40 pp) but lower at 40 (−20 pp) and much larger leftover moves on rollout wins (median 17 vs 5.5 at budget 40), consistent with seed-specific strategic paths rather than a uniformly dominant policy. Seed 1000241 is a rollout-only win at budgets 25–40 while seed 1000244 is a greedy-only win at budget 40; seed 1000284 remains a strong rollout path. No engine failures occurred in any run. Level tuning remains separate; no moves/budget change was applied. Raw reports: `/tmp/level140-start44.json`, `/tmp/level140-before-start44.json`, `/tmp/level140-greedy-100.json`, `/tmp/level140-rollout-5.json`, `/tmp/level140-budgets-1.json`.

## Final verification and commits

All checks below were run after the last code edit (commit `3052e1f`; this document and the assessment/evidence documentation are the only subsequent edits):

- `pnpm typecheck` — pass.
- `pnpm lint` — pass (`eslint . --max-warnings 0`).
- `pnpm test` — **34 files / 346 tests passed**.
- `pnpm exec vitest run --config acceptance/presentation/vitest.config.ts --reporter=dot` — **8 files / 97 tests passed** (includes real Chromium Pixi harness with 13 scenarios).
- `pnpm build` — pass (Vite build completed; only the pre-existing >500 kB chunk warning).
- `git diff --check` — pass.
- `node --check` on all modified/new tools — pass.
- Invariant baseline stress: **200 levels, 600 attempts, 0 failures** (`303` wins, `297` losses, probes and replay checks enabled).
- Invariant experimental stress: **levels 1–20, shadow + age-gate, 120 attempts, 0 failures**.
- Boundary artifact reproduction/minimization: exact `bounded-event-processing` tick 0 transport match, engine/level fingerprints and git revision matched; 3 → 1 commands minimized.
- `pnpm difficulty -- --runs 1 --out /tmp/diff-smoke.json` — expected exit 1 for short screening; atomic JSON written; summaries show `structuralPass: 200`, `engineFailureFree: 200`, `aboveFloor: 86`, `notTooEasy: 46`.
- Fresh 100/100 campaign assessment — **40,000 attempts, 0 engine failures, 200/200 engine-failure-free**; exit 1 expected because 28 levels fail pre-existing criteria (23 too easy, 5 below floor); baseline manifest unchanged.
- Replay assessment (`--replays /tmp/paste-17.json`, Level 1 budgets 6/7/8) — exit 0, all `fits`, zero engine failures, booster-free summary clean; historical failed-attempt/move-count/revision tests green.
- Rollout campaign smoke in temporary 2-level copy — `runs=1` paired run success, reduced-run slicing and obsolete checkpoint exclusion verified; no repository files changed.
- Level 140: `--start 44 --runs 1` reproduced identically on a second run; paired 5-seed sweep and 100-seed greedy sweep completed with zero engine failures; no level/budget changes.
- `docs/research/level-difficulty-baseline.json` unchanged relative to the reference revision (`git diff 744d5a9 -- docs/research/level-difficulty-baseline.json` empty); no level definitions changed.

## Commits and push

- `3052e1f` — **Fix gameplay correctness, replay compatibility and verification**. Integrated wave-one A–E implementation, invariant framework, presentation reconstruction/browser coverage, replay engine revision/assessment, engine-failure classification, tooling reliability, tests and architecture/rule/verification docs. Pushed to `origin/main`.
- Assessment/evidence documentation commit (this file, fresh campaign assessment section in `docs/research/difficulty-assessment.md`, and final invariant evidence in `docs/verification/gameplay-invariants.md`) is the subsequent commit on `main`; its SHA is the final `HEAD` reported at handoff.

### Remaining risks and limitations

- F6 (latent lifecycle epoch) remains a documented future risk if concurrent scheduling changes same-wave activation behavior.
- F7 identity/no-resurrection is enforced by the verification framework rather than extra production checks; F8 experimental metadata is not persisted into baseline saved attempts by design.
- Runtime modern-APK concurrent settings, gate threshold, native visible timing and unrepresentable wall/removal edge cases remain unverified static-only limits; no parity claim is made.
- Long cascade presentation volume (Level 1 seed 101) is bounded but may warrant performance follow-up; verification event guard is raised only in the tool.
- Real-browser acceptance mounts the Pixi stage directly rather than a full React application mount; device/browser-specific timing remains outside automated verification.
- Level 140 rollout evidence is seed-specific; no level tuning was applied from new assessment results.
