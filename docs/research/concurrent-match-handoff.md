# OMP handoff — when a landed candy can match

Tracking ledger: [concurrent-match-tracking.md](concurrent-match-tracking.md) records the complete 23-item implementation checklist, verification evidence and remaining questions.

Start from repository revision `11eadf1`. The question is whether an ordinary formation can resolve while other items are moving, and which **item updates** must happen first. A visible delay could also come from removal or animation. Establish which step differs before changing gameplay.

**Current decision.** Keep the existing resolver as the baseline. The Android binary establishes a conditional rule and its units. We have no measured live settings or proof that this path runs in the target mode. Treat any chosen threshold or mapping to project ticks as experimental until verified. An opt-in experimental implementation now exists (`baseline`/`shadow`/`age-gate`); baseline remains the production and solver default.

## Evidence chain

Read [gravity and fall](modern-apk-gravity-and-fall.md#when-a-landed-match-can-fire) for the item trace and [special swap precedence](modern-apk-special-special-precedence.md) for the caller. The decoded manifest says Android 1.339.0.2 / 13390020 despite the archive name. Addresses below are ELF virtual addresses for the ARM64 library with SHA-256 `5f7462f00f1a932b5571f9abfa7e44466b0c4ed398932f46369d94e6ae20e77c`. Do not carry offsets across builds without resolving them again.

| Step | Evidence | Consequence |
| --- | --- | --- |
| Frame and logic clocks | `0x318715c`, `0x3187218`, `0x3187cdc` | Frame motion precedes zero or more 32 ms logic steps. A rendered frame can contain several steps. A guarded board update may be skipped. |
| Sample point | Board pass `0x31d5b24` calls item slot +0x58 before seeking a deeper destination | An item can finish its update idle and start moving again in the same board pass. Inspect matcher membership separately. |
| Initialization | `0x3148fcc` zeros the pair spanning +0x140 | Fresh construction starts at zero. Verify pool reuse and transformations independently. |
| Landing | `0x314a50c–540` and `0x314a580–5b8` | State 1 needs both offsets zero. States 2/3 need vertical offset zero. The update can set state 0 before sampling. |
| Count | `0x314a5b8–5e8` | State 0 increments the 32-bit field +0x140. Other sampled states clear it. Elapsed time +0x60 and adjacent counter +0x144 have different writers. |
| State change | `0x314a8f8–944` | The setter itself leaves +0x140 alone. An intervening motion with no non-idle sample might retain credit. Check other writers before relying on this. |
| Caller | `0x318dfc0` | Observed gated path requires concurrent matching enabled, board +0x78 predicate false, Impl +0x6c8 object's slot +0x238 predicate false and threshold at least 1. Resolve the predicates before naming them. |
| Packed argument | `0x31dfb80–be4` | x7 is saved at sp+0x58. The callee masks bits 32–39 with `0xff00000000`. Zero jumps directly to record processing at `0x31dfcdc`. The observed caller sets bit 32. |
| Exceptions | `0x31dfbe8–c88` | For a nonempty record, compare each coordinate against both pairs passed through x4. Either hit bypasses the age check for the entire record. This check compares positions, not occupant IDs. |
| Reader | `0x31dfc90–cd8`, item slot +0x108 → `0x314b3dc` | Missing cell or item skips the gated record. Compare each base item's +0x140 with the low 32 bits of x7 using signed ≥. One failure skips this record for this pass. |

Recheck with the LLVM commands in the gravity report. Extend the disassembly start to `0x31dfb60` to include the argument save and flag mask. The caller and callee use different offsets for different objects. In particular, item **data** +0x140 is distinct from a **virtual call** through slot +0x140.

### Static caller, settings and coordinate-lifetime audit (2027-01-01)

Follow-up ARM64 static analysis (same ELF SHA-256; no runtime capture) established:

- **Unique matcher call site.** `0x31dfb60` has one direct reference: `bl 0x31dfb60` at `0x318e380` inside `sub_318dfc0`. `sub_318dfc0` is called from `sub_3187cdc` in state-2 swap resolution (`w2=1` at `0x3187f64`), state-1/state-2-unstable passes (`w2=0` at `0x3188014` when `EnableConcurrentMatching`/`AlwaysTickBoard` conditions allow), and state-5/state-8 passes (`w2=0` at `0x3188050`).
- **Filtering activation.** With `CBoard+0x48 == 1` (all-idle board), `x9=x10=0` and the matcher runs with age filtering disabled. When the board has an active item (`CBoard+0x48 == 0`), filtering is enabled only if `CGameState+0xd4 == 0`, `settings+0x1d0 EnableConcurrentMatching != 0`, and `settings+0x1d4 InstantMatchTickThreshold >= 1`; then `x7 = (1 << 32) | threshold` (`0x318f764–0x318f77c`). If `CGameState+0xd4 != 0` or concurrent matching is disabled, the call is skipped or receives `x7=0`. `CGameState+0xd4` is initialized to 0; only a clear-to-0 setter call was observed, so its runtime setting/meaning remains unresolved.
- **Settings provenance.** Settings pointer is `CGameLogic::Impl+0xd0`; `+0x1d0..+0x1d4` are bound under `"ConcurrentMatchingSettings"` by `sub_3263b88`, but observed callers are serialization/hash paths, not a deserializer. In `sub_3105c38`, these fields are refreshed from `CGameUpdater+0x940`'s config object; no constants are written in the inspected constructor path, and the source config defaults/provenance were not traced. Effective runtime values and threshold remain unknown.
- **Swap coordinates and lifetime.** `Impl+0x160..+0x16f` stores two int32 pairs; both initialize to `(-1,-1)`. The accepted/queued swap path (`label_318a2b8`, `0x318a2d8/0x318a2e0`) writes both pairs and enters state 2; failed swaps do not write coordinates or enter state 2. Coordinates remain while state `0xe8 == 2`, including possible `a2=0` passes during that state-2 period; after state-2 resolution returns and result processing completes, `0x3188338` clears both pairs to `(-1,-1)`. Idle/cascade/endgame calls after clearing therefore pass absent coordinates. The matcher compares raw position pairs and exempts the entire record on either hit; records with an empty coordinate span also bypass filtering.
- **Skip behavior.** The `0x31e044c` skip target (`0x31e0450`) advances the record pointer by `0x58`; it does not itself create a deferred record or wakeup. Whether skipped records are rebuilt/retried on a later board pass remains an open static/runtime question.

These findings reduce step 1 to runtime settings/predicate and practical pass-ordering questions; native effective threshold, `CGameState+0xd4` semantics, source config defaults and runtime pass ordering remain unresolved.

### Static identity and sample-clock audit (2027-01-01)

Follow-up ARM64 static analysis (same ELF SHA-256; no runtime capture) established:

- **Counter writers/readers.** `CBoardItem` constructor `0x3148fcc` clears the 16-byte span covering `+0x138..+0x147` (including `+0x140`); tick update `0x314a478` increments `+0x140` at `0x314a5cc–0x314a5d4` only when the final sampled state is 0 and clears it at `0x314a5e8` otherwise; pool/board reset `0x314ac84` clears the same 16-byte span at `0x314ad48`; matcher reader is slot `+0x108` → `0x314b3dc`. No other store to `+0x140` was found in the item code; non-immediate/aliased writes were not exhaustively ruled out. Adjacent fields have separate writers.
- **Identity and pooling.** Only concrete item class `CBoardItem` exists (no derived overrides). Item pool acquire pops a free item without ctor/reset; release calls the reset slot `+0x2b8` (`0x314ac84`) before pushing to the free list; constructor and reset clear `+0x140`. Reused pointers can repeat `+0x190` (global construction value) while `+0x18c` increments on release and is not reset, so pointer/`+0x190` is not generation-unique. The type subobject at `+0x70` is not reconstructed in place; special creation/conversion must either mutate it in place (retaining `+0x140`) or replace the item via the pool (starting at zero), and the conversion path remains unresolved.
- **Sample clock.** The vertical board pass `sub_31d5b24` is the only item `+0x58` sample site: it calls `item+0x58` unconditionally for every grid item before fall/state/stasis checks, once per item per vertical pass. Diagonal fallback, removal and spawner passes do not call `+0x58`. Multiple 32 ms logic ticks can run in one rendered frame, and board passes can be skipped by pause/guard conditions; a non-concurrent active swap freezes the board passes while `Impl+0x160/+0x168` coordinates are live (`+0xf58==0`). `UseStasisByGrid` can skip movement/fall depth, but does not skip the counter sample. No same-tick double visit was found via vertical, diagonal, removal or spawner paths.
- **State edges.** State setter `0x314a8f8` leaves `+0x140` untouched. State 1 landing with zero offsets, or states 2/3 with vertical offset zero, can transition to state 0 and count in the same tick. Per-frame state 6/7/8 transitions to state 0 (`0x314a0ac`, `0x314a9b4`) can complete between logic ticks without clearing the counter; the next idle sample increments prior credit. Spawn transfer (`item+0x1e8`) and swap/place transitions also preserve prior credit until a non-idle sample; whether spawner source cells are sampled is unresolved.
- **Project mapping consequence.** The project model maps one logical tick to one idle sample, counts landing immediately, and resets on intermediate transport. It does not model skipped vertical passes, non-concurrent swap freeze, per-frame state-6/7/8 credit retention or pool-identity replacement. These are documented conditional approximations, not native parity; identity tracking in the project uses stable occupant IDs rather than pointer/`+0x190`.

### Static record-construction, membership and retry audit (2027-01-01)

Follow-up ARM64 static analysis (same ELF SHA-256; no runtime capture) established:

- **Record vector and rule order.** Matcher slot `+0x20` returns the record vector at matcher `+0x08/+0x10/+0x18`; rebuild slot `+0x10` (`0x31ba430`) appends 0x58-byte records. Rule descriptors are scanned in order straight-5 (`id2`), 2-D cross/T-L (`id3`, bbox ≥3×3), straight-4 (`id1`), 2-D square (`id4`, bbox ≥2×2), straight-3 (`id0`). A shared per-build bitmap marks previously claimed cells; there is no merge/re-split step, so earlier higher-priority records claim cells before later rules. Record `+0x28` holds color-filtered member coordinates; `+0x40` holds the geometry span (straight line, cross through anchor for non-square rules, or special bbox logic for `id4`). The gate reads `+0x40`.
- **Falling items are excluded; landed young items are included.** Anchor scanning (`sub_31bb094`) accepts only item states `+0x68` equal to `0` or `10` (and item/cell/config predicates); gravity states 1 (diagonal), 2 (vertical) and 3 (spawner drop) are excluded from candidate records. The idle counter `+0x140` is **not** checked during construction, so a landed state-0 item with age 0/1 still enters records and is filtered only by the gate afterward. With concurrent flag `a3&1`, additional item flags (`+0x14a/+0x152` requiring `+0x13c<=0`) apply; their semantics remain unresolved.
- **Gate reads geometry span and skip is not a deferred record.** For a gated record, each coordinate in `+0x40` is looked up; missing cell/item skips the record, and every coordinate's item `+0x140` must be ≥ threshold (signed). An empty `+0x40` span bypasses filtering, as does either swap coordinate pair. Skip target `0x31e044c` advances the record pointer by `0x58` without appending effects, result entries or deferred state/wakeup. The next opportunity comes from later fixed-tick state-machine calls; `sub_318dfc0` may rebuild the record vector or reuse it if Impl+0x238 slot `+0x20` is true (stale-vector reuse is statically possible).
- **Project mapping consequence.** Age-gate candidate grouping now masks only in-flight `moving ∪ settling` occupants (aligning with native state-1/2/3 exclusion) and includes landed young occupants regardless of age, then applies record-wide gating; transport projection remains an independent deferral condition. Native geometry-span checks (`+0x40`), missing-coordinate skip without deferred state, and stale-vector reuse are not reproduced literally: the project checks its pattern cells, retains deferred match context for causes/liveness and schedules earliest wake deadlines. Exact rule-id-3/4 geometry outputs and runtime gate cadence remain unresolved.

### Decision model for an already constructed ordinary record

```text
on an actual item update, after state transitions:
    idleSamples[id] = idleSamples[id] + 1 if finalState == 0 else 0

on a matcher pass:
    for each candidate record:
        if gate enabled and neither supplied coordinate belongs to this record:
            skip this record if any cell or item is absent
            skip this record if any member has idleSamples < threshold
        continue ordinary processing for this record
```

Passing this check only permits further processing. Earlier candidate construction, overlapping records and later effects may still change the outcome. The skip branch alone does not prove a persistent deferred record exists in Android. The project already retains ownership information for its own reasons.

### Worked counterexample

Assume a gated pass with threshold 2, one update per item per step, and two independent lines. The youngest item in A previously sampled moving. Both lines survive all other checks.

| Step | A after update | B after update | Expected age decision |
| --- | --- | --- | --- |
| k | 9, 7, 1 | 6, 4, 3 | A waits, B passes |
| k again, no item update | 9, 7, 1 | already consumed | A still waits |
| k+1, if A survives unchanged | 10, 8, 2 | — | A passes |

Repeat with a swap endpoint anywhere in A at k. A passes even when the youngest candy is elsewhere in A. With threshold 1, A also passes on landing. A single observation of immediate recognition therefore cannot distinguish disabled filtering, threshold 1, prior credit or a swap exemption. Threshold 2 here illustrates a discriminator, not a recommended default.

## Experimental implementation status (2027-01-01)

Implemented in `src/domain/match-eligibility.ts`, `src/domain/lifecycle.ts`, `src/domain/resolution.ts`, `src/domain/match-resolution.ts`, `src/domain/command-resolution.ts`, `src/domain/core.ts`, `src/domain/temporary-wrapped.ts`, `src/solver/beam.ts` and `src/solver/rollout.ts` (implementation commits `037b0c1`, `7ab65bb`).

- **Modes and baseline preservation.** `baseline` is the default and retains the existing masked settled-board resolution and projection deferral without lifecycle maintenance. `shadow` runs the baseline gameplay path and appends read-only `MatchObservation` entries with `projection-change` and `insufficient-samples` reasons. `age-gate` enables the per-record gate. Baseline default outcomes, event ordering, RNG consumption, score and move cost are unchanged by configuration; all existing regression tests pass.
- **Idle lifecycle.** State is keyed by occupant ID. Existing settled occupants at a fresh resolution start mature. A landing update counts as the first idle sample (`idleSince = landingTick`); intermediate transport clears the entry because `moving`/`settling` occupants are non-idle; a new stationary occupant starts with zero samples on its creation tick; removed IDs are pruned; conversions preserve identity. Raw sample counts and the age-gate config persist across fresh resolutions through optional `Game.matchEligibility`/`Game.lifecycle` fields, restored at tick 0, so core `move`, recording/replay, interactive turns and solver state share the same initialization and persistence. Samples are not capped, so changing the experimental threshold between resolutions does not lose credit.
- **Complete records before age eligibility.** Age-gate groups settled occupants after masking only `moving ∪ settling` (aligned with native state-1/2/3 exclusion) while including landed young occupants regardless of age; a five/square/T-L formation therefore does not lose a young settled member before grouping. Each complete record is deferred if projection changes it **or** it has no pass-local swap-coordinate exemption and any member has fewer than `threshold` idle samples. Projection remains an independent condition. Deferred records are rebuilt from live occupants on retry, reconcile member IDs/owners/causes and drop destroyed formations; replacement occupants at a cell do not inherit the old age.
- **Pass-local swap coordinates.** `MatchRequest.swapCells` carries the two accepted swap positions. Accepted ordinary swaps and the Color Bomb + regular branch pass them directly; post-effect match wakeups carry the request only in non-baseline modes; queued/deferred wakeups do not retain old coordinates. No eligibility code reads persistent `game.lastSwap`, and failed swaps never reach `acceptCommand`. Static native coordinates live through state 2 and clear after state-2 result processing; runtime ordering of `a2=0` passes within that period remains unverified.
- **Liveness.** `scheduleDeferredWakeup` combines the next relevant arrival with the earliest per-record idle deadline in age-gate mode and floors the wake above the current tick to avoid a same-tick loop. Earlier coalesced wakeups trigger recomputation on retry. Existing event budget and explicit exhaustion failure are preserved.
- **Presentation.** No presentation timing change was made. Age-gate records emit their ordinary sequenced events at later logical ticks; S06 calibration is untouched and no gameplay threshold was tuned to sprite delay. Runtime capture is unavailable, so presentation synchronization with native removal/animation timing remains unverified.
- **Conditional concurrency decision.** Explicit item motion-state controllers and a separate concurrent-formations scheduler (the Panel Attack reference noted in the prior investigation; no source vendored or independently reviewed here) were not added. The lazy logical-tick lifecycle plus per-record gating and independent deferred records cover the verification matrix without introducing a per-frame/motion-state architecture. Revisit only if further runtime evidence or the unresolved native state/cell/rule edges show a material gap between project transport states and native motion/sample states.

### Baseline/default and difficulty decision

Production gameplay, recording/replay, interactive turns, simulation and both solvers remain on `baseline`; no level, campaign, difficulty metric or default config was changed. Enabling the experiment requires explicitly constructing a resolution with `ResolutionOptions.matchEligibility` or putting the optional age-gate config/lifecycle fields on an authoritative `Game`; no UI switch or solver CLI option was added. No difficulty comparison with a guessed threshold was run because there is no effective native setting evidence and the production default is unchanged. Reassess difficulty before adopting any age-gate default if runtime settings are later established.

## Investigate next, in order

1. **Establish when the gate is active.** Follow all callers of `0x31dfb60`. Log x7, x4's two coordinate pairs, the board predicate and the second predicate for idle, swap, cascade and endgame passes. Determine what represents an absent swap and when coordinates expire. Search settings construction, deserialization, overrides and copies for +0x1d0 through +0x1d4. Distinguish a default initialization from an observed effective value. Record build, mode and settings provenance. If unavailable, leave the production threshold open.
2. **Trace record construction before the gate.** Follow the vector passed via x1, including record +0x40's coordinate span. Compare straight 4/5, square, T/L and overlapping formations. Determine whether falling items enter that vector and whether filtering precedes merging. Trace the skip destination at `0x31e044c` through the next rebuild. Identify what triggers a retry when nothing else moves. This decides whether Android and our projection defer the same shapes.
3. **Audit identity and clock edges.** Check derived vtables, pooled reuse, spawn, conversion, special creation and all writes covering +0x140, including wide stores. Follow one item across vertical, diagonal and chained falls. Count actual updates per identity, including board passes skipped by guards. Verify whether a newly rebound item can be visited twice. Compare stasis on/off where observable.
4. **Separate recognition from rendering.** With authorized runtime access, capture the same scenario with no input, a swap through the young line, and an unrelated swap. Keep a mature line elsewhere as a control. Record item state, offsets and count immediately before and after each update, record membership, gate decision, effect dispatch, state 4 entry, state 5 removal and first visible collapse. Correlate by item identity and logic step. Video alone can bound visible timing but cannot identify an internal threshold. If only static evidence is available, document that limit.
5. **Compare traces at the first divergence.** Use a fixed project board and seed. Report the first differing membership, eligibility, owner, trigger or visual event. If recognition agrees but collapse differs, investigate the presentation plan and removal timing separately. Do not tune a gameplay threshold to compensate for a sprite delay.

Suggested trace columns for both implementations:

```text
build,mode,seed,frame,logicStep,boardPass,itemUpdateOrdinal,itemId,cell,
stateBefore,stateAfter,offsetX,offsetY,ageBefore,ageAfter,gateByte,threshold,
swapA,swapB,recordCells,recordMemberIds,decision,reason,owner,effect,visibleFrame
```

Leave unavailable fields unknown. Keep raw APK data outside the repository. Record reproducible observations and compact original examples here.

## Project integration map

| Existing code | Implementation consequence |
| --- | --- |
| [resolution.ts](../../src/domain/resolution.ts), [event-queue.ts](../../src/domain/event-queue.ts) | Arrival moves an identity into settling. Transport may immediately move it again, clears settling and schedules a same-tick match. Earlier phases can restart. One event, matcher invocation or render frame is not a reliable sample clock. |
| [match-resolution.ts](../../src/domain/match-resolution.ts), `resolveMatches` | Registers owners, returns early for any settling items, masks in-flight IDs, builds groups, checks projected membership and classification, then splits ready/deferred plans. Preserve the existing same-tick post-transport retry. Check whether the global early return affects the control line before changing it. |
| [eligibility.ts](../../src/domain/eligibility.ts), [interaction.ts](../../src/domain/interaction.ts) | Selection, command validation, color participation and activation have different contracts. Do not add young IDs to the shared in-flight set. A young member of a five could otherwise disappear before grouping, producing a false four and the wrong special. |
| [command-resolution.ts](../../src/domain/command-resolution.ts), [color-bomb.ts](../../src/domain/color-bomb.ts) | Audit direct ordinary calls, suppressed bomb activation, Fish target exclusions and scheduled wakeups separately. `MatchRequest` currently carries causes only. Preserve two-special precedence. A coordinate exemption cannot authorize an invalid swap. |
| [match-context.ts](../../src/domain/match-context.ts), [temporary-wrapped.ts](../../src/domain/temporary-wrapped.ts) | Preserve owner claims, command causes, chocolate completion and armed second-blast stability. A delayed line can be destroyed or reclassified by another ready effect. |
| [core.ts](../../src/domain/core.ts), [recording.ts](../../src/domain/recording.ts) | Fresh resolutions are constructed from Game. Decide how already idle items enter a fresh resolution. Replay, interactive play and both solvers must agree on initialization and persistence. |

### Proposed experimental implementation sequence

1. Add observation first. Compare the existing resolver against a read-only age decision on identical groups. Log the two reasons separately as projection change and insufficient samples. Record a divergence without changing RNG, scoring or queue order. Shadow decisions describe the original trajectory only until the first divergent action.
2. Define a deterministic sample boundary in domain time. A project arrival can be one edge of a longer fall. Distinguish intermediate transport from final landing. Keep ages keyed by occupant identity, prune removed identities, and specify initialization for existing settled boards, conversions and new occupants. Do not assume every resolution starts with all zeros. If a counter is capped at the threshold, prove the threshold cannot increase during its lifetime. Keep the 32 ms reference separate from presentation tween durations.
3. Once record equivalence is established, evaluate the gate on complete patterns before ready plans execute. Initially preserve projection as an independent condition. Carry explicit pass-local swap coordinates through the relevant request. Avoid reading persistent `game.lastSwap`, which can include a failed command or an earlier turn. Never extend a bypass to unrelated cascades by accident. Verify the lifetime from step 1 of the investigation.
4. Preserve liveness. Current `scheduleDeferredWakeup` prefers the next arrival and otherwise retries next tick. A mature line may become eligible before a distant unrelated arrival. Schedule the earliest relevant sample or transport change through `scheduleMatchWakeup`. Recompute future deadlines after any earlier coalesced wakeup. Avoid a same-tick loop. A skipped clock must not spin indefinitely. For sparse queues, jumping by a tick delta only works if every intervening sample is guaranteed.
5. Rebuild candidates from live occupants on every retry. Drop destroyed formations and reconcile changed overlaps, owners and anchors. Ensure no orphan deferred state blocks terminal evaluation and no command completes prematurely. Check both the terminal guard and `rules.complete`. Preserve the existing event budget and explicit exhaustion failure.
6. Compare enabled and disabled runs under the same seeds. Keep baseline behavior available while the mapping is provisional. If age must persist beyond a resolution, include it in replay and solver state or prove equivalence at stable boundaries. Reassess difficulty before replacing any baseline. Do not merge a guessed live setting into the default rules.

## Verification matrix for the implementation

These are scenarios for investigation and manual replay. No tests or production changes were added.

| Scenario | Check |
| --- | --- |
| Gate off, same board and seeds | Identical baseline outcomes, event order, RNG consumption, score and move cost |
| Ages T−1, T, T+1 in separate records | Only the first fails this gate. A second same-step matcher pass cannot increase age |
| Either endpoint, reversed swap, unrelated line, later cascade at old coordinates | Confirm record-wide exemption and measured lifetime. Failed swaps supply no fabricated exception |
| Five with young end, square, intersecting lines | No artificial smaller shape from masking young members. Compare native record boundaries before declaring equivalence |
| Two independent lines, no future arrival, or a distant arrival | Mature line proceeds, surviving young line wakes at its own deadline, queue drains |
| Diagonal then vertical, portal, spawn, interrupted fall | No intermediate false match. Compare sampled non-idle reset with unsampled motion. Portal is a project regression case |
| Stripe destroys delayed member, replacement lands in same cell | No stale creation, inherited age or duplicate score. Reconcile command causes |
| Fish + Striped, bomb + regular, wrapped second blast, chocolate | Preserve combination precedence, target reservations, blast anchor and command completion unless independent evidence changes those rules |
| Fresh turn, overlapping inputs, replay and solver | Same decisions for equal authoritative state regardless of rendering cadence. No leaked ownership, premature terminal or exhausted queue |

### Verification results (2027-01-01)

A throwaway Vitest harness (18 scenario checks, not committed per repository policy) exercised the opt-in modes. After aligning candidate construction with the E2 falling-state exclusion, a follow-up 2-check harness verified in-flight fifth exclusion/projection and landed young five-member preservation; both harnesses were removed after recording results.

| Scenario | Result and limits |
| --- | --- |
| Gate off, same board and seeds | Pass: baseline configs produced identical game, presentation, queue and score; shadow produced identical gameplay/queue while logging observations; baseline emitted none. Full existing suite: 21 files / 219 tests pass. |
| Ages T−1, T, T+1 in separate records | Pass at threshold 3: T−1 deferred at tick 0, a second same-tick matcher pass did not increase age, wake at tick 1 resolved; T and T+1 resolved at tick 0. |
| Swap endpoints, reversed swap, unrelated line, later cascade | Pass for direct record-wide exemption, reversed coordinates, unrelated line (no bypass), accepted ordinary swap, failed swap (no exemption fabricated), Color Bomb + regular young line, and queued wake payloads not carrying old coordinates. Native coordinate lifetime remains unverified. |
| Five with young end, square, intersecting lines | Pass: a young landed five-member record stayed whole and deferred as five (no four-match or false special); with the fifth member in flight, native-style in-flight masking plus independent projection deferred the resulting shape without resolving a false special; square and T records deferred as complete groups then produced the expected Fish/Wrapped specials at the deadline. |
| Independent lines and liveness | Pass: mature group resolved while another group had a pending arrival; young independent line woke at tick 1 before a distant tick-10 arrival; mature group resolved while an unrelated occupant was settling. |
| Diagonal/vertical, portal, spawn, interrupted fall | Existing baseline transport/cascade suite passes. Age-gate pending-arrival four-match landing was verified to wait for landing sample (`tick 2`, age 1) and resolve at `tick 3` for threshold 2. Separate age-gate diagonal/portal/spawn variants were not added to the throwaway harness. |
| Stripe destroys delayed member, replacement | Deferred record removal/replacement check passed: destroyed member dropped deferred state; replacement got zero samples and no old age was inherited. Existing baseline stripe/combination tests pass; no separate age-gate stripe destruction scenario was added. |
| Fish + Striped, bomb + regular, wrapped second blast, chocolate | Existing baseline combination/chocolate/wrapped tests all pass; age-gate Color Bomb + regular young-line precedence was verified in the harness. Other age-gate combination variants were not separately re-run. |
| Fresh turn, overlapping inputs, replay and solver | Persisted lifecycle/config survived a fresh resolution with no double sampling; configured `Game` produced identical results through `resolveSwapTurn` and `core.move` and repeated replay; solver state keys/rollout snapshots preserve eligibility metadata. No full solver search was run with age-gate enabled because production defaults remain baseline. |

Repository checks after the final code change: `pnpm lint`, `pnpm typecheck`, `pnpm test` (21 files, 219 tests), `pnpm build`, and `git diff --check` all passed.

**First differing trace observed in the harness.** Sparse triple at cells `[0,1,2]`, threshold `3`, tick `0`, lifecycle sample age `2` (T−1): `projectionChanged=false`, `ageEligible=false`, `ageEligible` reason `insufficient-samples`. Baseline removed the triple at tick 0; shadow recorded that observation and also removed it at tick 0; age-gate deferred and removed it at tick 1. No observation of native state, threshold, or visible collapse exists.

## Completion criteria

Return a short evidence table identifying observed build and mode, effective gate and threshold, coordinate lifetime, clock mapping, record boundaries, remaining unknowns and first differing trace. Link any implementation to that evidence and update [the rule ledger](../specification/rule-ledger.md) and [mechanical evidence](mechanical-evidence.md). Run repository checks with nvm and pnpm. Report the existing regression checks actually run and any unavailable runtime verification. Claim parity only for observed cases. If configuration remains unknown, describe the result as a conditional model.

### Evidence return (2027-01-01)

| Field | Result |
| --- | --- |
| Observed build / mode | No runtime APK mode captured. Static ELF only: Android `com.king.candycrushsaga` 1.339.0.2 / 13390020, ARM64 library SHA-256 `5f7462f00f1a932b5571f9abfa7e44466b0c4ed398932f46369d94e6ae20e77c`. |
| Effective gate / threshold | Runtime value unknown. Static activation requires an active board (`CBoard+0x48 == 0`), `CGameState+0xd4 == 0`, `EnableConcurrentMatching (+0x1d0) != 0`, and `InstantMatchTickThreshold (+0x1d4) >= 1`; settings defaults/source config provenance remain unresolved. Project default remains `baseline`. |
| Coordinate lifetime | Static native coordinates live in `Impl+0x160..+0x16f` during state 2: written on accepted swap, cleared after state-2 resolution/result processing, absent `(-1,-1)` elsewhere; failed swaps write none. Runtime `a2=0` pass ordering during state 2 is unresolved. Project model is pass-local `MatchRequest.swapCells`; direct accepted swap pass and immediate post-effect match wake only, no persistent `lastSwap`, failed swaps supply none. |
| Clock mapping | Native: one sample per grid item per vertical board pass; final sampled state 0 increments, other sampled states clear; landing states 1/2/3 with zero offsets can count in the same tick; per-frame state-6/7/8 exits can retain credit without a sample; board passes can be skipped by pause/guard/swap-freeze; no same-tick double visit found. Project model: one logical tick = one idle sample; landing counts at landing tick; intermediate transport clears; new stationary occupants start zero; fresh settled occupants mature; raw sample counts persist across resolutions in optional Game fields. Experimental mapping only; skipped passes and per-frame credit edges not modeled. |
| Record boundaries | Static builder scans 5 → cross/T-L → 4 → 2D square → 3 in rule order with shared claimed-cell bitmap and no merge; falling states 1/2/3 are excluded, landed state-0/10 items enter records before the age gate; gate reads `+0x40` geometry span; skip creates no deferred state/wakeup. Project age-gate masks in-flight occupants, includes landed young occupants, keeps projection independent, and rebuilds/prunes deferred records; square/T/five checks passed in the throwaway harness. Native rule-3/4 geometry outputs and stale-vector reuse remain unresolved. |
| First differing trace | Harness only: sparse triple cells `[0,1,2]`, threshold 3, tick 0, age 2; `projectionChange=false`, `insufficient-samples`. Baseline and shadow removed at tick 0; age-gate deferred and removed at tick 1. No native trace exists. |
| Remaining unknowns | Effective native settings/source config provenance, `CGameState+0xd4` semantics, practical state-2 pass ordering, rule-id-3/4 geometry outputs/stale-vector reuse/retry cadence, special-creation identity path, spawner source-cell scanning, aliased writers, frame-skipped samples/per-frame credit edges, concurrent/stasis unstable states, removal/visible timing. No runtime capture available. |
| Checks run | `pnpm lint`, `pnpm typecheck`, `pnpm test` (21 files, 219 tests), `pnpm build`, `git diff --check`; throwaway harness 18 scenario checks plus post-audit 2-check in-flight harness passed and were removed. No committed tests added. |
| Parity claim | None. Implementation is a conditional experimental model with baseline default. |
