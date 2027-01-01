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
| C1b | Implement keyed item idle-lifecycle state, initialization, pruning and update semantics | Complete | `src/domain/lifecycle.ts`: occupant-ID-keyed `IdleSinceMap`; mature fresh settled occupants, landing sample, transport clearing, zero-sample new stationary occupants, pruning, conversion identity preservation, serialized sample persistence helpers. |
| C1c | Implement deterministic domain sample boundary and wakeup/deadline API without presentation coupling | Complete | Logical-tick mapping in lifecycle helpers; `resolveMatches` schedules earliest relevant arrival/age deadline with same-tick floor and no presentation clock dependency. |
| C1d | Verify and commit the lifecycle/contract foundation before parallel resolver work | Complete | Foundation commit `037b0c1`; `pnpm typecheck` and existing tests passed before integration commit. |

### Resolver and callers

| Item | Task | Status | Result / evidence |
| --- | --- | --- | --- |
| C2a | Detect complete candidate formations before eligibility filtering without splitting five/square/T-L shapes | Complete | Age-gate groups settled occupants (masking `moving ∪ settling`, matching native falling-state exclusion) while including landed young occupants; five/square/T verification passed. |
| C2b | Implement shadow observation reporting projection-change and insufficient-samples separately | Complete | `shadow` appends read-only `MatchObservation` entries with `projection-change` / `insufficient-samples` reasons; gameplay/RNG/score/queue order unchanged. |
| C2c | Implement per-record age gate with pass-local swap-coordinate exemption and preserve special precedence | Complete | Age-gate defers whole records by projection or member samples; exemption checks either pass-local coordinate against record cells; Color Bomb + regular young-line precedence verified; baseline special tests pass. |
| C2d | Reconcile deferred records, candidates, owners, causes and terminal/liveness wakeups | Complete | Deferred records rebuild/prune with owners/causes, drop destroyed members, replacement occupants get no inherited age; liveness schedules earliest arrival/age deadline; stale-deferred replacement check passed. |
| C3a | Propagate pass-local swap coordinates through command, Color Bomb, wrapped and gameplay callers | Complete | `MatchRequest.swapCells` passed directly for accepted ordinary swaps and Color Bomb + regular; post-effect queued wake carries request in non-baseline modes; queued/deferred wakeups consume coordinates once; failed swaps fabricate none; wrapped/stability synchronization added. |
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

## Final verification evidence

After the last source/docs change:

- `pnpm lint` — passed
- `pnpm typecheck` — passed
- `pnpm test` — 21 files / 219 tests passed
- `pnpm build` — passed
- `git diff --check` — passed
- Throwaway verification harnesses (removed, not committed): 18 scenario checks + 2 post-audit in-flight grouping checks passed.

## Remaining unresolved questions / follow-ups

These do not block the baseline or the conditional experimental implementation, but must remain open until runtime or further static evidence exists:

1. Effective native settings values/defaults/source config provenance for `EnableConcurrentMatching`, `UseStasisByGrid`, `AlwaysTickBoard`, `AlwaysClassifyMovesUnstable`, `InstantMatchTickThreshold`.
2. Meaning/callers of `CGameState+0xd4` and practical ordering of state-2 `a2=0` passes relative to coordinate clearing.
3. Rule-id-3/4 exact geometry outputs, stale-vector reuse (`Impl+0x238` slot `+0x20`) and retry cadence after gate skip.
4. Special-creation/conversion object identity (in-place mutation vs pool replacement), spawner source-cell sampling membership and aliased `+0x140` writes.
5. Per-frame state-6/7/8 credit retention, non-concurrent swap freeze and skipped vertical-pass mapping to project ticks.
6. Native removal/visible timing vs logical eligibility; no gameplay threshold should be tuned to sprite delay.
7. Separate age-gate runs for diagonal/portal/spawn/interrupted-fall variants, explicit stripe-destruction/replacement, remaining combinations and a full solver search if experimental solver use is desired.
