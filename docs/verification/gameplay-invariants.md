# Deterministic gameplay invariant verification

Status: development/test tooling only. Nothing under `src/verification/` is imported by production code, and no production domain implementation was modified for this framework.

## Purpose

`src/verification/` provides permanent, deterministic, phase-aware verification of authoritative gameplay:

- Pure structural, transition and settled-board invariant checkers (`invariants.ts`).
- A stepwise session driver (`session.ts`) that resolves every command through the same public domain entry points used in production (`createResolution`, `enqueueCommand`, `advanceResolution`, `gameplayRules`, `submitBooster`, `spendBooster`) while observing every logical tick.
- Failure artifacts with revision/engine/level fingerprints, initial state/RNG, ordered commands, failing tick/phase/invariant, failure board state and bounded event history (`artifact.ts`).
- Reproduction and delta-debug command minimization (`replay.ts`, `tools/reproduce-failure.mjs`).
- Visible-state policies: uniform random legal swaps, greedy evaluation and special-combination-seeking evaluation (`strategies.ts`).
- A seeded campaign stress runner over all 200 levels, multiple seeds, all three policies and baseline/shadow/age-gate matching modes (`campaign.ts`, `tools/stress-campaign.mjs`).
- Focused permanent regression tests (`tests/domain/gameplay-invariants*.test.ts`).

## Invariant catalog

Every invariant ID is stable and appears in failure artifacts.

| Invariant ID | Scope / phase | What is verified |
| --- | --- | --- |
| `board-dimensions-topology` | level definition + every observed state | Level schema validity (including topology/blockers/weights), 8x8 board and layer lengths, level id match, experimental metadata shape. |
| `unique-occupant-identities` | every observed state | Positive unique occupant IDs below `nextId`; no duplicate IDs on the board. |
| `occupant-cell-compatibility` | every observed state | Occupants only on playable cells; valid colors/specials; mutually exclusive special/licorice/temporary kinds. |
| `blocker-occupancy-consistency` | every observed state | Layer ranges and bounds; blockers/jelly only on playable terrain; no occupant on chocolate/frosted cells; chocolate/overlay exclusivity. |
| `movement-reservations` | every tick boundary | Moving/settling IDs exist on the board; every moving occupant has exactly one pending arrival at its reserved destination; destination is playable and holds that occupant; no moving occupant lacks a reservation. |
| `simultaneous-destination-conflicts` | every tick boundary | Two live moving occupants never reserve the same destination. |
| `stale-arrival-cancellation` | tick transitions (`arrival` cancellation) | A due arrival whose occupant is not moving is ignored: it must not add settling/moving membership or stay pending; targeted fixture test covers removed and non-moving occupants. |
| `moving-settling-membership` | every tick boundary | moving/settling disjoint; settling occupants are live, not moving and have no pending arrival; invalid IDs rejected. |
| `identity-preservation` | tick transitions (conversion/removal/appearance) | Disappearing occupants have a `remove` presentation event; `creation`/`conversion` events reference pre-existing occupant IDs; appearance changes require a creation/conversion event; conversion event special/color matches resulting occupant; retired IDs never reappear; spawned IDs were not previously seen. |
| `identity-allocation` | tick transitions | `nextId` never decreases; new IDs come from spawn/creation events; new IDs are >= previous `nextId`; `nextId` advance matches spawn event count; double-spawn rejected. |
| `temporary-wrapped-orphans` | every tick boundary + settled boards | Valid temporary shape/provenance (source exists, not self); a pending stability tick at current/next tick while any temporary wrapped exists; active command causes; no temporary wrapped on settled boards. |
| `deferred-match-ownership` | every tick boundary | Deferred record IDs/next IDs; member and gate-member IDs are live; owner IDs and cause arrays are valid, non-empty, sorted and reference active (not completed) command causes; pending owners require a scheduled match pass; deferred records require a scheduled wakeup; cell-causes keys/causes valid. |
| `bounded-event-processing` | every tick boundary + driver budgets | Queue shape (tick/phase/sequence ordering, monotonically valid sequence, pending bound), at most one pending match wakeup, presentation tick window, `advanceResolution` exceptions, tick/event driver budgets, no regressed queue tick, moving without arrival event. |
| `unresolved-matches-on-settled-board` | settled boards only | No match group on a fully settled board (empty moving/settling/queue/deferred/sugar crush). Not applied to in-flight/intermediate states. |
| `legal-command-on-settled-board` | settled playable playing boards only | Independent adjacent-swap enumeration must find at least one legal command. Not applied while work is pending or after terminal status. |
| `objective-score-validity` | every observed state | Moves/remaining/score/shuffles nonnegative safe integers; remaining within `targetCount`; terminal result consistency (level id, score, stars, movesRemaining, won/lost objective state). |
| `score-objective-progression` | tick transitions | Score non-decreasing; remaining/jelly/frosting/overlay never increase; moves change only by -1 per tick or +3 with an accepted extraMoves booster event; shuffles non-decreasing; sugar-crush moves accounting matches `movesBeforeBonus - movesAwarded`. |
| `swap-move-cost` | command turn | Accepted ordinary swap costs exactly one move (or reports `before.moves - 1` as winning `result.movesRemaining` after sugar crush); rejected swap changes no gameplay resource/RNG. |
| `rejected-action-preservation` | command turn | Rejected swap (except allowed failed-attempt `lastSwap` metadata) and rejected booster keep board/layers/score/objectives/moves/RNG/nextId/result/status and resolution side effects unchanged; inventory unchanged. |
| `booster-inventory-consumption` | command turn | Accepted booster requires positive inventory and consumes exactly one unit of that booster only; inventory never negative. |
| `booster-effect` | command turn | extraMoves changes only moves (+3); shuffle preserves occupant identities/appearance/locked or special pieces/layers/RNG stream, visibly changes the board, leaves no initial match and leaves a legal command; hammer removes unprotected targets or preserves overlay-protected targets and does not cost a move; booster presentation event exists. |
| `terminal-state-consistency` | settled/terminal | Playing has no result; non-playing has a result; won requires complete objectives and threshold stars; lost has zero moves and incomplete objectives; terminal states retain no pending work; sugar-crush phase/status consistency; settled playing board is not objective-complete or out of moves. |
| `engine-failure` | any state | Authoritative `status === 'failed'` (including bounded engine event/tick exhaustion and failed opening boards) is treated as a verification failure. |
| `deterministic-replay` | replay harness | Per-command trace digests and final state/inventory must match between identical seeded sessions; divergence records this invariant. |
| `domain-exception` | driver boundary | Unexpected exceptions thrown by domain calls are captured with the exception message; transport reservation and timestamp errors map to their specific invariants. |

### Phase gating and legitimate transient states

- Structural, blocker, identity-format, score/counter range and queue checks run at every observed tick boundary.
- Transition-only checks (score/objective/moves progression, identity allocation/removal, stale-arrival cancellation) run between consecutive tick states.
- Terminal-only checks (`unresolved-matches-on-settled-board`, `legal-command-on-settled-board`, "no temporary wrapped on settled board", "settled playing board is not complete/out of moves") run only when `moving`, `settling`, pending queue, deferred match context and sugar crush are all empty.
- During resolution, a populated match group or a dead-looking board with pending events is a legitimate transient state and is not flagged.
- Sugar-crush bonus phases, temporary wrapped countdown ticks, transport/arrival windows and deferred age-gate records are all modeled explicitly.

### Session limits

Defaults (in `session.ts`):

- `maxTicksPerTurn = 4096` — aligns with the domain `drainResolution` tick budget.
- `maxEventsPerTurn = 262144` — generous runaway guard for scheduled queue events; the long sugar-crush cascade described below schedules ~19k events in one turn while remaining inside the domain tick budget.
- `maxPendingEvents = 1024` — queue size guard.

All limits are stored in failure artifacts and reused by reproduction so a limit-triggered failure reproduces exactly. Limits are also configurable via CLI (`--max-ticks-per-turn`, `--max-events-per-turn`, `--max-pending-events`) for focused boundary tests.

### Experimental matching modes

`VerifiedSession` normalizes the requested `matchEligibility` config and passes it explicitly to every command's `createResolution` so `baseline`, `shadow` and `age-gate` semantics persist for the whole attempt. Failure artifacts store the effective mode/threshold and initial experimental metadata; reproduction reuses them. Production shadow diagnostics now use an explicit `ShadowDiagnosticSession` threaded across turns (`ResolutionOptions.shadowSession` / `shadowDiagnosticSession(state)`) without writing diagnostic state onto authoritative `Game`; this framework deliberately drives the public resolution entry points and does not use production shadow metadata persistence.

## Stress runner

```sh
# Quick focused run (default: all levels, baseline mode, all 3 policies, 1 seed, probes + replay checks)
node tools/stress-campaign.mjs --levels all

# Full capability sweep: 200 levels, 3 seeds, all policies, baseline + shadow + age-gate
node tools/stress-campaign.mjs --levels all --runs 3 --split calibration \
  --modes baseline,shadow,age-gate --strategies random,greedy,special \
  --out /tmp/candy-verification-stress

# Experimental modes only, focused levels
node tools/stress-campaign.mjs --levels 1-20 --modes experimental --strategies random,greedy --no-replay-check

# Reproduce a bounded-event failure quickly
node tools/stress-campaign.mjs --levels level-1 --modes baseline --strategies random \
  --max-ticks-per-turn 1 --max-failures 1 --out /tmp/candy-boundary
```

Options:

- `--levels all | 1-200 | level-5 | 1,5,140`
- `--runs N` (number of seeded runs per level/mode/policy), `--seed-start N`, `--split calibration|evaluation` (`seed = (level.seed + (split === 'evaluation' ? 1_000_000 : 0) + seedStart + run) >>> 0`, matching the difficulty split offset).
- `--strategies random,greedy,special`
- `--modes baseline,shadow,age-gate,experimental,all`; `--threshold N` (default 2 for shadow/age-gate)
- `--inventory hammer=1,shuffle=1,extraMoves=1|none`
- `--no-probes` disables deterministic booster/rejection probes; `--no-replay-check` disables per-attempt deterministic replay comparison.
- `--max-commands N`, `--max-failures N` (default 20), `--fail-fast`
- `--max-ticks-per-turn N`, `--max-events-per-turn N`, `--max-pending-events N`
- `--out DIR` (default `/tmp/candy-verification-stress`)

Attempt seeds and policy RNG seeds are explicit and recorded. Policies read visible state only (board, level, layers, objectives); no future RNG stream or hidden state is used. Legal swap enumeration uses `validateCommand` as the authority; a conservative local match prefilter is only used when the board is settled match-free, and a brute-force parity test guards the enumeration.

Default booster probes per attempt (when `--no-probes` is not set): rejected non-adjacent swap, rejected invalid hammer target, accepted hammer on the first removable occupant, shuffle attempt, extraMoves, and a no-inventory rejection using the now-empty booster. Every probe is a recorded command and is replayed/reproduced identically; probes are not special-cased in invariant checks.

Output: `summary.json` plus one compact `failure-<index>-<level>-<mode>-<strategy>-seed-<seed>-<invariant>.json` per failure. The process exits non-zero when any invariant fails.

## Failure artifact and reproduction

Artifact fields (validated with Zod in `artifact.ts`):

- `version`, `gitRevision`, `engineFingerprint` (SHA-256 of `src/domain/*.ts` plus `src/levels/schema.ts` sorted by path, computed by the tools).
- `levelId`, `levelFingerprint` (stable FNV-1a over canonical key-sorted level JSON).
- `initialSeed`, `initialRngState` (`game.seed` + full MT19937 `itemRng` words/index), `initialGameSnapshot` (`GameStateSchema`), `initialStatus`, `initialResult`, optional `initialExperimental` (`matchEligibility`/`lifecycle`/`boardAllIdle`), `initialInventory`.
- Effective `matchEligibility` mode/threshold and session `limits`.
- Optional `policy`, `policySeed`.
- Ordered `commands` (all issued commands including rejected probes up to the failure), `failingCommandIndex`.
- `failingTick`, `failingPhase`, `failedInvariant`, `failedMessage`.
- `boardState`: full game snapshot plus status/result and summarized resolution state (moving/settling IDs, pending queue entries, deferred records/owners, pending owners, chocolate command causality, sugar crush, board-idle cache, mode).
- `eventHistory`: bounded ring (128 entries) of command outcome entries and tick entries with due events, state summary and last presentation events emitted that tick.

Reproduce and optionally minimize:

```sh
node tools/reproduce-failure.mjs <failure-artifact.json>
node tools/reproduce-failure.mjs <failure-artifact.json> --json
node tools/reproduce-failure.mjs <failure-artifact.json> --minimize --write /tmp/minimized-failure.json
node tools/reproduce-failure.mjs <failure-artifact.json> --skip-level-check
```

The tool verifies the level fingerprint (unless skipped), reports current/artifact engine fingerprint and git revision differences, replays the commands against the captured initial state/config/limits and reports exact tick/phase match. `--minimize` runs delta debugging over the command prefix while preserving the failed invariant (bounded by `--max-attempts`, default 1200) and rewrites the artifact with the minimized sequence.

## Package scripts

Integrated in `package.json`:

```json
"verify:stress": "node tools/stress-campaign.mjs",
"verify:stress:full": "node tools/stress-campaign.mjs --levels all --runs 3 --modes all --strategies random,greedy,special",
"verify:reproduce": "node tools/reproduce-failure.mjs"
```

The invariant tests are included in `pnpm test`:
`tests/domain/gameplay-invariants.test.ts` and `tests/domain/gameplay-invariants-framework.test.ts`.

## Verification evidence (wave one, local)

- Focused Vitest: 2 files, 36 tests passed (`tests/domain/gameplay-invariants*.test.ts`).
- Focused ESLint on `src/verification/**`, both tools and both test files: 0 warnings/errors.
- Focused TypeScript: no errors in new files (full-project `tsc` still reports unrelated in-flight presentation/acceptance edits owned by sibling agents).
- Stress run: all 200 campaign levels, 1 calibration seed, baseline mode, 3 policies = 600 attempts, 0 invariant failures (levels 1–50 and 51–200, engine fingerprint changing during concurrent domain edits).
- Stress run: levels 1–20 and 21–60, shadow/age-gate threshold 2, 3 policies = 360 attempts, 0 invariant failures.
- CLI boundary-limit run (`--max-ticks-per-turn 1 --max-failures 1 --modes all`) emitted a reproducible artifact; reproduce matched exact invariant/tick/phase and minimization reduced 3 → 1 commands.
- Replay-check runs on levels 1–10 baseline (30 attempts) passed deterministic replay comparison.
- Reproduce/minimize exercised on a recorded `bounded-event-processing` artifact (11 → 8 commands, exact tick/phase reproduction) and on boundary-limit artifacts produced by the test suite.

## Final integrated verification (2027-01-01, commit `3052e1f`)

- Engine fingerprint: `954b36a054ba1b6cc053c68a4e61aa8cf4a1d854f05bdbf6c367379cb14d0815`.
- `pnpm test`: **34 files / 346 tests passed**, including both invariant framework test files (36 tests).
- Baseline stress sweep: `node tools/stress-campaign.mjs --levels all --runs 1 --modes baseline --strategies random,greedy,special --out /tmp/candy-stress-final` — **600 attempts, 303 wins, 297 losses, 0 incomplete, 0 invariant failures** across all 200 levels (probes and per-attempt replay checks enabled). Exit 0.
- Experimental sweep: `node tools/stress-campaign.mjs --levels 1-20 --runs 1 --modes experimental --strategies random,greedy,special --no-replay-check --out /tmp/candy-stress-experimental-final` — **120 attempts (shadow + age-gate threshold 2), 80 wins, 40 losses, 0 failures**. Exit 0.
- Boundary artifact reproduction: `node tools/stress-campaign.mjs --levels level-1 --modes baseline --strategies random --max-ticks-per-turn 1 --max-failures 1 --out /tmp/candy-boundary-final` emitted `failure-001-level-1-baseline-random-seed-101-bounded-event-processing.json`; `node tools/reproduce-failure.mjs <artifact> --minimize --write ...` reported exact `bounded-event-processing at tick 0 (transport)` match (command index 2) and minimized 3 → 1 commands (7 attempts), with matching level and engine fingerprints and git revision `3052e1f`.
- The fresh 100/100 all-level campaign assessment (40,000 attempts) reported zero engine failures; see [difficulty assessment](../research/difficulty-assessment.md#fresh-200-level-campaign-assessment-after-the-correctness-pass-2027-01-01).

## Findings / risks observed (not domain edits)

1. **Long sugar-crush cascade amplification (plausible performance risk, invariant-bounded).** Level 1, seed 101, greedy play (including hammer/shuffle/extraMoves probes): a single final turn resolves through sugar crush to a win after **1067 ticks, 19,213 scheduled queue events, 12,428 presentation events**, score **81,020**, `movesRemaining: 5`. It is within the domain `drainResolution` 4096-tick budget, so it is not an invariant failure, but the presentation/event volume is very large for one turn and close enough to domain bounds to merit a follow-up performance consideration. The verification event guard was raised from 16,384 to 262,144 after confirming this turn completes successfully; the 16,384 guard produced a reproducible `bounded-event-processing` artifact used to validate reproduction/minimization (minimized command sequence preserved the failure). Reproduce the boundary observation with:
   `node tools/stress-campaign.mjs --levels level-1 --modes baseline --strategies greedy --runs 1 --max-events-per-turn 16384 --max-failures 1 --out /tmp/candy-long-current`
   then `node tools/reproduce-failure.mjs /tmp/candy-long-current/failure-*.json`; rerunning with the raised guard (or default limits) lets the turn finish as a win at tick 1067.
2. **Experimental mode persistence (resolved by integration).** `VerifiedSession` explicitly persists the selected experimental mode config per command. Production `createResolution(game)` no longer leaks shadow metadata onto the authoritative game; callers wanting multi-turn shadow comparison thread the explicit `ShadowDiagnosticSession` (`ResolutionOptions.shadowSession` / `shadowDiagnosticSession(state)`). Artifacts still record effective mode/threshold so reproduction is unambiguous.
3. **Shuffle acceptance defect (resolved under W1-A) is covered by `booster-effect`:** an accepted shuffle with no visible change is flagged; special-only and insufficient-eligible boards are rejected as `unsafe-shuffle` and session rejection preservation passes.
4. No other invariant violations were observed across the final sweeps. Remaining uncertainty: full 200-level experimental-mode and experimental replay-check sweeps were not run (final experimental coverage is levels 1–20, 120 attempts; baseline covers all 200 levels with replay checks), and presentation/browser lifecycle verification is handled by the separate presentation acceptance suite rather than this domain framework.
