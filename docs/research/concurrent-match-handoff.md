# OMP handoff — when a landed candy can match

Start from repository revision `11eadf1`. The question is whether an ordinary formation can resolve while other items are moving, and which **item updates** must happen first. A visible delay could also come from removal or animation. Establish which step differs before changing gameplay.

**Current decision.** Keep the existing resolver as the baseline. The Android binary establishes a conditional rule and its units. We have no measured live settings or proof that this path runs in the target mode. Treat any chosen threshold or mapping to project ticks as experimental until verified. No gameplay change accompanies this document.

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

## Completion criteria

Return a short evidence table identifying observed build and mode, effective gate and threshold, coordinate lifetime, clock mapping, record boundaries, remaining unknowns and first differing trace. Link any implementation to that evidence and update [the rule ledger](../specification/rule-ledger.md) and [mechanical evidence](mechanical-evidence.md). Run repository checks with nvm and pnpm. Report the existing regression checks actually run and any unavailable runtime verification. Claim parity only for observed cases. If configuration remains unknown, describe the result as a conditional model.
