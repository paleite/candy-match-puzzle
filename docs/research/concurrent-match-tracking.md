# Concurrent match eligibility — implementation tracking

Status: **23/23 plan items complete** (implementation, static audits, verification and documentation). Baseline remains the production, replay, simulation and solver default. No runtime APK capture was available; this is a conditional experimental model, not a parity claim.

Related documents: [handoff and evidence](concurrent-match-handoff.md), [modern APK gravity/fall trace](modern-apk-gravity-and-fall.md), [mechanical evidence](mechanical-evidence.md), [rule ledger](../specification/rule-ledger.md), [architecture](../architecture.md), [presentation pacing](../presentation-pacing-and-semantics.md).

Implementation commits on `main`: `037b0c1`, `7ab65bb`, `0480b7b` (pushed to `origin/main`).

## Complete plan checklist

### Evidence and baseline

| Item | Task | Status | Result / evidence |
| --- | --- | --- | --- |
| E1 | Audit APK gate activation, threshold, settings provenance and swap-coordinate lifetime | Complete | Static ARM64 audit found one matcher gate call site (`0x318e380` in `sub_318dfc0`), activation predicates (`CBoard+0x48==0`, `CGameState+0xd4==0`, `EnableConcurrentMatching`, threshold `>=1`) and state-2 swap-coordinate pairs at `Impl+0x160..+0x16f` (written on accepted swap, cleared to `(-1,-1)` after state-2 result processing). Runtime settings defaults/source provenance, `CGameState+0xd4` semantics and state-2 `a2=0` pass ordering remain unresolved. |
| E2 | Audit APK record construction, overlap/shape boundaries and retry path | Complete | Static records are 0x58 bytes; rule order is `5 → cross/T-L → 4 → 2D square → 3` with a shared claimed-cell bitmap and no merge. Falling states 1/2/3 are excluded from candidate construction; landed state-0/10 items enter before age filtering. Gate checks `+0x40` geometry span; skip `0x31e044c` advances to the next record without deferred state/wakeup. Rule-3/4 geometry outputs and stale-vector reuse remain unresolved. |
| E3 | Audit APK identity, pooling, state-write and sample-clock edges | Complete | `+0x140` is cleared by constructor/reset, updated only by fixed-tick item update based on final state, and read by matcher slot `+0x108`. The vertical board pass `sub_31d5b24` is the only sample site (once per grid item per pass); diagonal/removal/spawner passes do not sample. No same-tick double visit found. Pool reset clears credit before free-list reuse, but pointer/`+0x190` is not generation-unique. Per-frame state-6/7/8 credit retention and special-creation object identity remain unresolved. |
| E4 | Document lifecycle/concurrent architecture decision and reference review | Complete | Added architecture decision record: opt-in logical-tick lifecycle + complete-candidate gating, no motion-state controllers or separate concurrent scheduler added; Panel Attack cited only as the prior-investigation reference (no source vendored/reviewed here). |
| V0 | Build deterministic baseline fixture/trace harness for the nine verification scenarios | Complete | Throwaway Vitest harness built and run (18 scenario checks), then removed per repository policy. A follow-up 2-check harness verified the E2-driven in-flight grouping alignment. |

### Core contract and lifecycle

| Item | Task | Status | Result / evidence |
| --- | --- | --- | --- |
| C1a | Define experimental match-eligibility config, modes, threshold, and deterministic sample/clock contract | Complete | `src/domain/match-eligibility.ts`: `baseline` / `shadow` / `age-gate`, validated positive integer threshold, read-only observations. Baseline remains default. |
| C1b | Implement keyed item idle-lifecycle state, initialization, pruning and update semantics | Complete | `src/domain/lifecycle.ts`: occupant-ID-keyed `IdleSinceMap`; mature fresh settled occupants, landing sample, transport clearing, zero-sample new stationary occupants, pruning, conversion credit reset (`resetIdleSamples`/`resetIdleLifecycle`), serialized sample persistence helpers. |
| C1c | Implement deterministic domain sample boundary and wakeup/deadline API without presentation coupling | Complete | Logical-tick mapping in lifecycle helpers; `resolveMatches` schedules earliest relevant arrival/age deadline with same-tick floor and no presentation clock dependency. |
| C1d | Verify and commit the lifecycle/contract foundation before parallel resolver work | Complete | Foundation commit `037b0c1`; `pnpm typecheck` and existing tests passed before integration commit. |

### Resolver and callers

| Item | Task | Status | Result / evidence |
| --- | --- | --- | --- |
| C2a | Detect complete candidate formations before eligibility filtering without splitting five/square/T-L shapes | Complete | Age-gate groups settled occupants (masking `moving ∪ settling`, matching native falling-state exclusion) while including landed young occupants; five/square/T verification passed. |
| C2b | Implement shadow observation reporting projection-change and insufficient-samples separately | Complete | `shadow` appends read-only `MatchObservation` entries with `projection-change` / `insufficient-samples` / `missing-gate-member` reasons, native `+0x40` `gateCells`, and cached `boardAllIdle`/`gateActive`; gameplay/RNG/score/queue order unchanged. |
| C2c | Implement per-record age gate with pass-local swap-coordinate exemption and preserve special precedence | Complete | Age-gate defers whole records by projection or native gate-span samples while the cached board-active flag enables filtering; exemption checks either pass-local coordinate against the `+0x40` gate span (empty span bypasses); an all-idle cached board passes with age filtering disabled; Color Bomb + regular young-line precedence verified; baseline special tests pass. |
| C2d | Reconcile deferred records, candidates, owners, causes and terminal/liveness wakeups | Complete | Deferred records rebuild/prune with owners/causes, drop destroyed members, replacement occupants get no inherited age; liveness schedules earliest arrival/age deadline; stale-deferred replacement check passed. |
| C3a | Propagate pass-local swap coordinates through command, Color Bomb, wrapped and gameplay callers | Complete | `MatchRequest.swapCells` passed directly for accepted ordinary swaps and Color Bomb + regular; Color Bomb activation's post-effect match wake also carries request in non-baseline modes; queued/deferred wakeups consume coordinates once; failed swaps fabricate none; wrapped/stability synchronization added. |
| C4a | Establish lifecycle initialization/persistence across core, replay, interactive play and solvers | Complete | Optional `Game.matchEligibility`/`Game.lifecycle` persisted/restored by fresh resolutions; `resolveSwapTurn`, interactive flow, `core.move`, solver state keys and rollout snapshots preserve metadata; configured replay/core equality verified. |
| C2/C3/C4 | Integration commit and full checks | Complete | Integration commit `7ab65bb`; full lint/typecheck/test/build/diff checks passed. |

### Verification, presentation and documentation

| Item | Task | Status | Result / evidence |
| --- | --- | --- | --- |
| V1 | Run the nine-scenario verification matrix and compare baseline, shadow and age-gate runs | Complete | Matrix results recorded in [handoff](concurrent-match-handoff.md#verification-results-2027-01-01). Covered baseline/shadow identity, T−1/T/T+1 and no same-tick resampling, swap/reversal/unrelated/failed/Color Bomb exemption, five/square/T, independent-line deadlines, landing age, settling concurrency, stale replacement, persistence/replay/core alignment. Not separately re-run for age-gate: diagonal/portal/spawn variants, stripe-destruction, Fish+Striped/wrapped/chocolate combos, full solver search; baseline suites cover those rules and limitations are documented. |
| P1 | Synchronize presentation plan/timing with logical lifecycle only where evidence requires | Complete | No evidence required presentation timing changes; S06 calibration untouched. Documented in [presentation pacing](presentation-pacing-and-semantics.md#idle-gated-match-eligibility-2027-01-01) and handoff; runtime removal/visible timing remains unverified. |
| D1 | Update handoff evidence, APK research, rule ledger, mechanical evidence and architecture/ADR | Complete | Updated `concurrent-match-handoff.md`, `modern-apk-gravity-and-fall.md`, `mechanical-evidence.md`, `rule-ledger.md`, `architecture.md` and `presentation-pacing-and-semantics.md`. |
| D2 | Confirm baseline/default policy and difficulty impact before changing any production default | Complete | Production gameplay/replay/simulation/solvers remain `baseline`; no level, campaign, difficulty metric or default config changed. No difficulty run with a guessed age-gate threshold; documented in handoff. |

### Conditional concurrency and final integration

| Item | Task | Status | Result / evidence |
| --- | --- | --- | --- |
| X1 | Implement explicit item motion states and independent concurrent formations only if evidence shows projection/lifecycle gaps | Complete (conditional decision) | Explicit motion-state controllers/concurrent scheduler were not added; current lazy logical-tick lifecycle + per-record gating + owned deferred context covers baseline/default and experimental matrix. Remaining native edges (skipped vertical passes, per-frame credit retention, stale-vector reuse, state/cell flags) are documented approximations for future evidence-driven work. |
| X2 | Keep unresolved runtime settings conditional and document blocked runtime capture | Complete | Runtime APK capture unavailable; settings defaults/provenance, effective threshold, coordinate pass ordering, rule geometry, identity path, aliased writes, state/cell meanings and visible timing documented as unresolved; no runtime setting asserted. |
| F1 | Parent-only final checks, cleanup, commit and push with exact verification evidence | Complete | Throwaway harnesses removed; final checks passed; commits `037b0c1`, `7ab65bb`, `0480b7b` pushed to `origin/main`; final audit/docs alignment committed and pushed. |

## Static follow-up closure (2027-01-01)

Static ARM64 follow-ups (same ELF SHA-256; no runtime capture) resolved the following questions and drove the listed implementation changes. Details and addresses are in [handoff](concurrent-match-handoff.md#static-follow-up-audits-2027-01-01), [APK report](modern-apk-gravity-and-fall.md#static-follow-up-2027-01-01) and [mechanical evidence](mechanical-evidence.md#conditional-landed-match-model-audit-2027-01-01).

| Question | Static finding | Implementation / remaining limit |
| --- | --- | --- |
| Native settings defaults/provenance | Audited config candidate `sub_313c874` zeroes all five source fields (`+0x1c1`, `+0x1d4`, `+0x1d8`, `+0x1dc` 16-bit pair) before `sub_3105c38` copies them to settings `+0x1d0..+0x1d4`. Source-setter thunks and observers inside `sub_313e720` could override; their runtime callers/registration are unresolved. No bundled plaintext keys found. | Path-level static default is zero for all five (`EnableConcurrentMatching=0`, `UseStasisByGrid=0`, `AlwaysTickBoard=0`, `AlwaysClassifyMovesUnstable=0`, `InstantMatchTickThreshold=0`), consistent with inactive gate unless overridden. Project baseline remains default; no runtime value asserted and no code default changed. |
| `CGameState+0xd4` and state-2 pass ordering | `+0xd4` is cleared at construction, set to 1 while entering state 8 (`sub_31885e4`, `sub_3191488` paths), cleared on state5→1 (`sub_318781c`); nonzero suppresses gate filtering (`x7=0`) and forces a state-6 snapshot via `0x31897a8`. Exact semantic name unresolved. Clean non-concurrent swap runs `a2=1` at `0x3187f64`, processes results, then clears swap coordinates (`0x3188338`). `a2=0` with live coords requires `f58` unstable/pending or busy board + `AlwaysTickBoard`; not on clean path. | Static behavior documented; no equivalent project state-8/endgame flag. Project pass-local `swapCells` matches clean path. Color Bomb activation post-effect wakeups now carry pass-local swap request only in non-baseline modes; unstable `a2=0` passes remain unmodeled. |
| Rule-id-3/4 geometry, stale-vector reuse, retry cadence | Gate reads `+0x40` geometry span. Rule id 3 is unfiltered bbox cross. Rule id 4 helpers produce: 2×2 four cells; canonical 3×3 expansion up to nine; 4×3 / 3×4 eight cells (middle base + four corners); 5×3 / 3×5 with ≤1 invalid seven cells; other bboxes use first 2×2 seed plus two 4-neighbor expansion passes (empty if no seed). Empty span bypasses gate. Stale-vector reuse occurs only while `CGameLogicShuffler` is active (state != disabled; `0x31fb3d0`); retry is next allowed state-machine pass after pointer-only skip. | Implemented `src/domain/match-gate.ts` and age-gate/swap/observation/deferred-liveness use of `+0x40` gate span, including empty-span bypass and missing-gate-member reporting. Project has no stale record reuse. Wall checks, irregular `sub_31bbecc` bbox adjustment and exact retry scheduling remain conditional/unresolved. |
| Conversion identity, spawner sampling, aliased writes | `ConfigureBoardItem` (`0x319a6e4`) rewrites `CBoardItemData +0x70` in place then calls reset `0x314ac84`, which zeroes `+0x138..+0x147` including `+0x140`. Exact match-creation call site not isolated; same item pointer is retained, credit lost. Spawner transfer moves the same grid item (state 3), and every occupied grid cell is sampled before transfer; non-grid pending spawner items are not sampled. Direct item `+0x140` writes remain ctor/reset/tick update only; additional virtual reset sites `0x31aeea8`/`0x31aef20` unresolved. | Added `resetIdleLifecycle` and applied it to in-place combination conversions and sugar-crush special conversions; match-created specials already start with zero credit via new IDs; new spawn IDs approximate post-transfer state-3 clearing. No aliased write change. |
| Frame/clock edges | State setter `0x314a8f8` and per-frame state 6/7/8→0 (`0x314a0ac`/`0x314a9b4`) do not touch `+0x140`; sampled non-idle states clear it. Board passes/vertical sampling skip when guard fails (including non-concurrent swap freeze when both coordinate pairs live and `f58==0`); multiple 32 ms logic ticks can run per frame. | Project retains logical-tick sampling model and does not model skipped vertical passes, swap-freeze windows or per-frame credit retention; documented as conditional approximation. Board-active gate activation and its cached-update ordering are implemented (see next section). |

## Board-active gate activation and cached update (2027-01-01)

Static disassembly of `CBoard` (`0x31d352c` constructor, `0x31d7180` = vtable slot `+0x60`) and `sub_318dfc0` confirmed:

- **Predicate and cache.** `0x31d7180` writes `CBoard+0x48 = 1` (all-idle) and clears it to 0 if any grid item has a bound cell and state in `{1,2,3,4,6,7,9}` (state 5 skipped; 0/8/10 ignored). The `CBoard` constructor initializes the byte pair at `+0x48/+0x49` to 0 (`0x31d3588`), before any board refresh; the first board-setup refresh caller was not traced.
- **Read/update ordering.** Gate setup at `0x318e320–0x318e380` reads the cached getter (`vtable+0x78`) before calling the matcher: when cached all-idle is 1, `x7=0` and age filtering is disabled; when 0 (active), filtering is enabled subject to `CGameState+0xd4 == 0`, `EnableConcurrentMatching != 0` and threshold >= 1. At the end of `sub_318dfc0`, spawner transfer (`vtable+0x30`, `0x318f354`) runs before the refresh (`vtable+0x60`, `0x318f368`), so a match pass uses the cached predicate from the previous update and the refresh affects the next pass.
- **Project implementation.** `Resolution.boardAllIdle` caches the flag (`true` = all-idle) and is initialized `true` for a freshly created settled resolution (the prior settled turn's refresh state; the unobserved native constructor raw-zero interval is documented as an assumption). `refreshBoardIdleCache` in `src/domain/resolution.ts` computes active as `moving ∪ settling`, valid pending arrival events, or a pending transport event (including transport scheduled by applied matches/command effects, approximating native removal/animation states). It runs at the end of experimental `resolveMatches` passes (including no-pattern passes) and after experimental `acceptCommand` effect/activation branches; baseline is a no-op. `matchGateDecision` reads only the cached `boardAllIdle` (never the live sets) and sets `gateActive = !boardAllIdle`; an inactive gate makes records age-eligible without a swap exemption, while `MatchObservation` records `boardAllIdle`, `gateActive`, `ageEligible`, and existing failure reasons. Deferred liveness omits age deadlines and wakes on the next logical tick when the refreshed cache is all-idle. `shadow` reports the cached activation while preserving baseline gameplay.
- **Verification.** Throwaway harness `tests/domain/_tmp_board_active_cache.test.ts` (7 checks, removed before commit): idle-cache bypass + ready-match active refresh; cached-active deferral on an idle board with next-pass bypass and tick+1 wake; cached-idle bypass on a live active board then active refresh; active-board deferral waking at the age deadline; no-pattern active refresh; shadow observation vs baseline gameplay; Color Bomb swap cache refresh in experimental mode only. Native removal/animation active-state mapping and the unobserved constructor-to-first-refresh interval remain conditional limits.

## Final verification evidence

After the last source/docs change:

- `pnpm lint` — passed
- `pnpm typecheck` — passed
- `pnpm test` — 21 files / 219 tests passed
- `pnpm build` — passed
- `git diff --check` — passed
- Throwaway verification harnesses (removed, not committed): 18 scenario checks + 2 post-audit in-flight grouping checks + 4 static-follow-up checks (gate geometry, fish gate observations, sugar-crush conversion reset, Color Bomb swap request propagation) + 7 board-active cache checks passed.

## Remaining unresolved questions / follow-ups

The static follow-up above settled the questions that can be answered without runtime capture or further binary tracing. Remaining open items:

1. Runtime-effective settings values and any observer/external override of the five concurrent fields; the audited candidate path statically zeroes them, but the provider/observer chain is not proven at runtime.
2. Exact semantic name/state lifecycle of `CGameState+0xd4` and whether any live mode enters state 8 with the gate suppressed.
3. Rule-4 wall checks, irregular `sub_31bbecc` bbox selection, exact retry cadence in live state dispatch, and whether the unresolved virtual reset sites `0x31aeea8`/`0x31aef20` touch item idle state.
4. Exact native match-creation call site (which special creations use in-place `ConfigureBoardItem` vs pool replacement) and whether `item state 10` or alias paths affect idle credit.
5. Mapping of project logical ticks to native skipped vertical passes, non-concurrent swap-freeze windows, per-frame state 6/7/8 credit retention, native removal/animation active states in the board-idle predicate, and the unobserved constructor-to-first-refresh interval.
6. Native removal/visible timing vs logical eligibility; no gameplay threshold should be tuned to sprite delay.
7. Separate age-gate runs for diagonal/portal/spawn/interrupted-fall variants, explicit stripe-destruction/replacement, remaining combinations and a full solver search if experimental solver use is desired.
