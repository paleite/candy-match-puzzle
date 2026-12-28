# Implementation discrepancy register

## Scope and baseline

This audit compares the current game with the repository's stated reference behavior. It is not a claim of Candy Crush Saga parity. The [target contract](../specification/target-contract.md#current-implementation-authorization) permits an initial implementation from published descriptions and prior art, while the [rule ledger](../specification/rule-ledger.md) distinguishes adopted rules from project decisions. Where they conflict, the [Flash addendum](../specification/rule-ledger.md#flash-reference-addendum-2026-12-28) supersedes the older provisional rules for its specified fixtures only. The [Flash plan §8](flash-reference-implementation-plan.md#8-implementation-record-and-final-discrepancy-matrix-2026-12-28) and [wrapped investigation §K](wrapped-four-match-investigation.md#k-production-implementation-and-final-discrepancy-matrix-2026-12-28) record the shipped wrapped-four changes; the earlier fixed-anchor and blanket-protection differences are not open defects. Temporary Wrapped match participation, independent blast interaction and the double-decrement edge remain static-probe choices, not independently confirmed runtime behavior.

Use modern King publications for the behaviors they actually document, community material as corroboration, shipped animation timelines as authored data rather than runtime callbacks, and gameplay footage as evidence of visible order rather than hidden state. [Mechanical evidence](mechanical-evidence.md#observation-protocol), [animation resources](animation-resources.md#actual-frame-measurements) and the [pacing audit](pacing-implementation-discrepancies.md#resolution-status--implementation-pass-after-audit) describe those limits. The latest pacing audit reports the removal of the old global crush lock, but explicitly retains a separate whole-snapshot queue. The newest recording tests the interaction of those two remaining mechanisms. Exact modern impact timings, input acceptance during falling, Fish weights, and platform-specific conversion/orientation rules are not established. Project calibration and original campaign layouts are not reference measurements. Below, **confirmed** means a demonstrated implementation fact or difference against the named baseline; **inferred** marks a cause-to-frame attribution without runtime instrumentation; **unsupported** marks feature scope, not a bug in existing rules.

## Resolution status — presentation architecture refactor (2026-12-28)

This register originally audited revision `53e8994`, where presentation was owned by `PresentationDriver` and `PixiBoard` hold tokens. The `feat/presentation-architecture` refactor replaced that layer with `TurnRecording → PresentationPlan → PresentationPlayer → passive PixiSceneRenderer`; baseline `driver.ts` links below describe the audited revision, not the current source tree. The [presentation pacing and semantics document](../presentation-pacing-and-semantics.md) records the production contracts and verification.

| ID | Status after refactor | Evidence / remaining scope |
|---|---|---|
| PACE-01 — Fish target freezes unrelated arrivals in its column | **Addressed by ownership change** | The renderer no longer owns per-cell/per-column hold tokens or gates pointer/movement from them. The planner derives local movement dependencies from recorded destination clear release and occupant prior operations; the Fish scenario and real-browser `fish` harness fixture converge with no stranded column. Pointer references remain identity-based. Controlled loop/column conflict edge cases remain covered by planner/acceptance tests, not an exhaustive reference capture. |
| PACE-02 — Whole-board presentation queue plays outdated gravity snapshots serially | **Addressed by ownership change** | The whole-snapshot queue and visual cursor were removed. A turn resolves once synchronously and the planner uses explicit per-operation dependencies; horizontal/vertical stripe cases allow early local column gravity before distant clears finish. `acceptance/presentation/browser-harness.ts` verifies a real Pixi intermediate where the local column fall begins before the distant clear starts; planner acceptance covers local gravity and order. No whole-board catch-up queue remains in `src`. |
| PACE-03 — Striped + Striped resolves a cross but does not present it as a cross | **Open / out of scope** | The recording/planner preserves the domain's separate row/column damage events and causes; no dedicated cross combo owner/visual was added by this refactor. Landing a cross presentation requires an approved domain/presentation payload decision and reference-timing choice. |
| MECH-01 — Fish fixed target without modern retargeting | **Open / evidence-gated** | Authoritative Fish target selection remains as audited; presentation delays are now planned, but no gameplay retargeting policy was introduced. |
| MECH-02 — Wrapped + Striped axis precedence differs from sequential Flash | **Open / evidence-gated** | Domain ordering and combo payloads are unchanged; the planner schedules the recorded order. No sequential-vs-simultaneous modern policy was selected. |
| SCOPE-01 — Special dispensers and compound objectives | **Open / out of scope** | Level schema, dispenser mechanics and objective model are unchanged. |
| PACE-04 — Failed swap does not reach the neighboring cell in Flash variant | **Open / calibration choice** | The presentation planner still carries the calibrated 0.08 s nudge + 0.18 s return feedback; no Flash full-exchange variant was selected. |

The refactor's required visual regressions were re-verified in a real browser scene (`acceptance/presentation/renderer.acceptance.ts` and fixed evidence in `docs/presentation-pacing-and-semantics.md`). Domain rules, RNG, scoring, move/booster spending and terminal outcomes were not changed.

## Horizontal Striped evidence

I independently decoded the [MP4](../evidence/debug-horizontal-striped-combo.mp4) (724×1568, 25 fps, 249 frames). The [WebM](../evidence/debug-horizontal-striped-combo.webm) probes as 390×844, also 25 fps; frame observations below are **MP4 only**, not assumed to be frame-identical across encodes. Frame labels are one-based; presentation time is `(frame − 1) / 25` seconds. Board coordinates and flat cell indices are zero-based. The setup is [src/levels/debug.ts:79–98,237–239](../../src/levels/debug.ts#L79-L98).

| Frames | Visible evidence |
|---|---|
| 80–82 (3.16–3.24 s) | Partners cross and reach their swapped cells by 82. The pixels show successful swap motion, not the timestamp of logical acceptance. |
| 83–90 (3.28–3.56 s) | Row 3 and column 4 light up/clear, a chained row 6 beam appears, and the purple Fish launches from that row. These visuals overlap; the recording alone does not establish exact damage callback order. |
| 93–94 (3.68–3.72 s) | The green and vertical-striped candies in column 2 remain at rows 2 and 5 above vacancies at rows 3 and 6, while neighbors have descended there. Column 4 appears as an empty channel. |
| 95–111 (3.76–4.40 s) | Not a complete freeze through 110: the Fish reaches the old red at `(7,2)` around 99–100; the green and striped candies descend during approximately 103–104, and the bottom-cell impact tail fades. The rest of the board remains largely stationary until the next refill movement. Frame 111 does not mark the first local column-2 movement. |
| 112–134 (4.44–5.32 s) | Broad downward steps and incoming candy at the top; row 3 has no candy centers at 114. Column 4 then fills from the top in repeated steps. Its final bottom candy is visibly in transit by 132–133 and centered by 134. |

A separate read-only domain trace of the default debug seed reproduces the relevant identities and ordering: swap `27/ID28 → 28/ID29`; at logical tick 0 the log contains row damage without a `cause` field (sequence 1), chained horizontal special at `52/ID53` (2), column damage likewise without a `cause` field (3), row-6 damage caused by ID53 (4), Fish `53/ID54 → 58` (5), and Fish damage removing `58/ID59` (6). Tick 0 already moves `ID19: 18→26`, `ID43: 42→50` and `ID51: 50→58`; the last move uses the Fish victim's logically vacated cell. Tick 1 has all of row 3 empty; column 4's lowest vacancy, cell 60, fills at tick 7. There are no further presentation events in ticks 1–8. This independently supports the replay diagnosis without treating decoded frames as a renderer trace.

### Reproduction (read-only)

```sh
v=docs/evidence/debug-horizontal-striped-combo.mp4
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,avg_frame_rate,nb_frames -of compact "$v"
d=$(mktemp -d)
ffmpeg -v error -i "$v" -vf "select='between(n,78,133)',crop=724:780:0:590,scale=360:-1" -fps_mode passthrough -start_number 79 "$d/frame-%03d.png"
bun -e '
import {DEBUG_LEVELS,createDebugGame} from "./src/levels/debug";
import {createResolution,advanceResolution,enqueueCommand} from "./src/domain/resolution";
import {gameplayRules} from "./src/domain/gameplay-rules";
const g=createDebugGame(DEBUG_LEVELS.find(l=>l.id==="debug-horizontal-striped")!);
let s=enqueueCommand(createResolution(g),{first:{index:27,id:28},second:{index:28,id:29}});
let n=0;
for(let t=0;t<=8;t++) {
  s=advanceResolution(s,t,gameplayRules);
  for(const {layers,...e} of s.presentation.events.slice(n)) console.log(e);
  n=s.presentation.nextSequence;
  console.log(t,s.game.board.map(c=>c?.id??0));
}'
```

## Register

### PACE-01 — A Fish target freezes unrelated arrivals in its column

- **Area:** Renderer movement, removal and hit testing.
- **Reference:** The [milestone contract](../presentation-pacing-and-semantics.md#current-architecture) stages victim removal at Fish arrival while the current planner uses local destination-release/occupant dependencies; the [pacing implementation note](pacing-implementation-discrepancies.md#resolution-status--implementation-pass-after-audit) describes that the baseline pass used column holds. But the [ordinary reference capture](animation-resources.md#1-ordinary-swap-match-clear-cascade-and-refill-level-5-video-43754390) shows falls overlapping live effects. That capture is evidence against broad waiting, not proof of an original same-column Fish rule.
- **Current:** [driver.ts:319–321,366–375](../../src/presentation/driver.ts#L319-L321) schedules Fish damage at visual arrival. [PixiBoard.tsx:908–916,835–856](../../src/PixiBoard.tsx#L835-L856) acquires the hold when scheduling removal, not when contact occurs. A cell token also pauses every existing move whose source or destination touches the column and prevents new ones from starting ([PixiBoard.tsx:215–248,722–739](../../src/PixiBoard.tsx#L215-L248)); new sprites can be hidden and the column is excluded from pointer targeting ([391–403](../../src/PixiBoard.tsx#L391-L403), [1052–1064](../../src/PixiBoard.tsx#L1052-L1064)). Release occurs on victim crush completion, not at impact ([633–648,651–669](../../src/PixiBoard.tsx#L633-L669)); remaining tokens keep the hold alive.
- **Impact/evidence:** Frames 93–94 show two stranded candies in column 2; frames 103–104 show that local pause ending before the later board-wide replay. Trace cell 58/ID59 explains why the renderer cannot simply reveal ID51 in that cell before impact; ID19 and ID43 have no such destination conflict.
- **Classification:** Confirmed visual artifact and column-wide gating; exact token release frame inferred, not instrumented. No claim that all same-column moves are always safe or that the original uses a particular ownership mechanism.
- **Acceptance:** On the same seed/swap, do not overlap the old victim and its replacement at `(7,2)`; when other paths are clear, the two non-conflicting arrivals progress with their neighbors instead of leaving stationary orphans throughout Fish travel. Keep pointer references identity-safe and preserve the authoritative trace and Fish footprint.
- **After refactor:** PACE-01 addressed by removing renderer hold ownership; see the resolution status table above.

### PACE-02 — Whole-board presentation queue plays outdated gravity snapshots serially

- **Area:** Presentation driver, cadence and convergence.
- **Reference:** [V60 ordinary](pacing-implementation-discrepancies.md#frame-anchors-observed-unless-marked-prior) shows fall with debris and a later clear while earlier particles remain; [VCB](pacing-implementation-discrepancies.md#frame-anchors-observed-unless-marked-prior) provides combo corroboration of overlapping clear and refill, not a matched Striped+Striped timing trace. The [current queue tradeoff](pacing-implementation-discrepancies.md#resolution-status--implementation-pass-after-audit) protects causal ordering but explicitly serializes later waves.
- **Current:** In active normal motion, [driver.ts:125–151](../../src/presentation/driver.ts#L125-L151) enqueues updates when a different `Game` object arrives during tracked effects or a queue already exists; it compares game identity and log sequence, not actual cell diffs. [448–467](../../src/presentation/driver.ts#L448-L467) tracks both visual and scheduled audio handles. After queueing starts, [488–528](../../src/presentation/driver.ts#L488-L528) requires zero effects **and** zero occupant operations before applying each queued update FIFO; every changed destination gets the nominal 0.12 s move ([timing.ts:45–46](../../src/presentation/timing.ts#L45-L46)). [resolution.ts:76–102](../../src/domain/resolution.ts#L76-L102) advances discrete transport independently of the renderer. The departure/arrival snapshots are valid logical states; driving a complete standalone move per stale snapshot is the presentation issue.
- **Impact/evidence:** At frames 112–134 the vacancy bands visibly step down, including the empty row 3 at 114; the column-4 sprites descend through successive refills before the bottom settles. The domain trace shows row 3 empty on tick 1 and no new damage events during refill. The exact visual handle that blocked each dequeue was not recorded. This path can also defer terminal presentation ([driver.ts:532–540](../../src/presentation/driver.ts#L532-L540)); this clip is not a terminal case.
- **Classification:** Confirmed serialization and visible stepped replay; mapping individual frames to queued update/handle completion inferred. Top-origin refill itself is not a discrepancy.
- **Acceptance:** Under the same trace, unrelated falls can start while non-blocking effects are alive; safe transport does not stop and restart at each obsolete logical snapshot. Every causal clear/appearance still happens once and in order, and presentation converges to the same full board without the recorded stationary band/whole-board catch-up. Do not change logical gravity, RNG, move or booster spending, or XState ownership.
- **After refactor:** PACE-02 addressed by explicit planning dependencies and early local gravity; see the resolution status table above and the browser-harness intermediate check.

### PACE-03 — Striped + Striped resolves a cross but does not present it as a cross

- **Area:** Combo identity, axis visuals and impact timing.
- **Reference:** [Rule ledger combination table](../specification/rule-ledger.md#combination-table) and [mechanical evidence](mechanical-evidence.md#audit-evidence-2026-12-27) specify an H+V cross at the swap destination regardless of the incoming orientations. The [pacing comparison](pacing-implementation-discrepancies.md#definitions-and-comparison) calls out the missing cross presentation owner; comparable modern cross onset/duration is unknown.
- **Current:** [combinations.ts:87–109](../../src/domain/combinations.ts#L87-L109) emits separate row and column footprints with undefined causes. [command-resolution.ts:60–87,141](../../src/domain/command-resolution.ts#L60-L87) emits explicit combination metadata only for Wrapped+Striped in this path; the two naked damage payloads do not get stripe propagation delays ([driver.ts:294–313,360–365](../../src/presentation/driver.ts#L294-L313)). Existing characterization covers both swipe directions and damage/partner consumption ([combinations.test.ts:43–77](../../tests/domain/combinations.test.ts#L43-L77)), not a visible cross.
- **Impact/evidence:** Frames 83–90 and event sequences 1–4 distinguish the cross footprint from the distinct row-6 beam owned by the chained stripe. Generic row/column damage plus that beam can read as a single stripe rather than a cross and then a chain.
- **Classification:** Confirmed presentation omission; not a missing domain cross or an exact timing claim.
- **Acceptance:** Both incoming orientations and swipe directions visibly produce a row-and-column cross centered on the destination, with impact ownership identifiable separately from the downstream row-6 stripe and Fish. Preserve footprints, damage and existing activation ordering.
- **After refactor:** Still open; the architecture refactor preserves the recorded damage events without adding a cross presentation owner.

### MECH-01 — Fish selects and damages a fixed target, without modern retargeting

- **Area:** Fish 3.0 target lifecycle.
- **Reference:** [Mechanical evidence, King-published Fish 3.0 row](mechanical-evidence.md#audit-evidence-2026-12-27) documents retargeting when a target is destroyed in flight, not exact weights or fallback. [Ledger S04 and combination notes](../specification/rule-ledger.md#combination-table) explicitly call the implemented targeting approximate and retain project rules for distinct combo reservations.
- **Current:** [special-effects.ts:31–36](../../src/domain/special-effects.ts#L31-L36) picks the first non-empty target tier; [execute-effects.ts:48–77](../../src/domain/execute-effects.ts#L48-L77) uses seeded choice, emits a fixed target, and turns it into damage in the same execution. [driver.ts:319–321,373–374](../../src/presentation/driver.ts#L319-L321) delays the visual impact, not authoritative selection/damage. [command-resolution.ts:131–141](../../src/domain/command-resolution.ts#L131-L141) commits effect outcomes before the presentation consumes them.
- **Impact/evidence:** A Fish path cannot redirect in response to a target destroyed during its visible flight. The debug capture confirms a fixed landing cell, not a retarget opportunity; the lack of a mid-flight retarget is established by source, not a failed in-video conflict.
- **Classification:** Confirmed capability gap against documented modern Fish behavior; exact priority/retarget policy and latency are provisional. Not a Flash defect; not authorization to move gameplay into a renderer callback.
- **Acceptance:** Once a modern same-variant conflict and fallback are captured, an equivalent controlled fixture with a target invalidated before arrival and a valid alternative visibly redirects the Fish and damages the replacement exactly once. A no-conflict control keeps its target, and seeded replay and combo reservation rules still hold. Authoritative ordering must not depend on frame rate or VFX completion.

### MECH-02 — Wrapped + Striped axis precedence differs from sequential Flash

- **Area:** Combo damage order and its presentation.
- **Reference:** [Pacing comparison, Striped+Wrapped](pacing-implementation-discrepancies.md#definitions-and-comparison) cites Flash `board/plans/DPlan_3x3.as:110–147`: row plans start before gated column plans. [Mechanical evidence](mechanical-evidence.md#audit-evidence-2026-12-27) also reports a 2023 simultaneous test and an older sequential return; neither establishes universal modern ordering. The Flash wrapped-four addendum does not turn the entire combo matrix into the Flash ruleset.
- **Current:** [combinations.ts:65–86](../../src/domain/combinations.ts#L65-L86) executes the partner's axis first, so vertical partners put columns before rows. [driver.ts:281–289](../../src/presentation/driver.ts#L281-L289) mirrors that order in visual phase offsets. The existing [characterization](../../tests/domain/combinations.test.ts#L98-L105) explicitly expects the first three damage events to follow the incoming stripe orientation.
- **Impact/evidence:** In vertical-partner cases the column sweep leads rather than the row sweep. This also changes which footprint hits shared cells first; specific blocker or chained-special outcome differences were not established here. The Horizontal Striped recording contains no Wrapped+Striped activation.
- **Classification:** Confirmed version-specific Flash difference; modern policy unresolved. The six-line footprint is not disputed.
- **Acceptance:** For a chosen sequential Flash fixture, both partner orientations show and apply rows before columns with the six-line footprint intact, including a shared-cell blocker or chained special that makes axis order observable. Keep a distinct contract for any verified simultaneous or other modern variant; do not infer an exact modern interval from Flash ticks.

### SCOPE-01 — Special dispensers and compound objectives cannot be authored faithfully

- **Area:** Level representation, objective resolution and refill mechanics.
- **Reference:** [Level feature parity](level-feature-parity.md#parity-comparison-with-this-repository) records special-spawn fields and Order/Drop-down modes in shipped level data; the [unsupported backlog](unsupported-mechanics-backlog.md) distinguishes Candy Order, Gummi Dragons and authored cannons. The bundle establishes the fields' presence, not the precise spawn schedule or live variant. The [target contract](../specification/target-contract.md#failure-behavior-and-validation) requires rejecting unsupported input, not shipping copied levels.
- **Current:** Fixed board dimension ([core.ts:12](../../src/domain/core.ts#L12)); strict level schema with a single target color/count and layer-based objectives ([schema.ts:16–30](../../src/levels/schema.ts#L16-L30)); the dispenser loops through authored destinations and inserts a weighted regular-color occupant only ([spawn.ts:9–41](../../src/domain/spawn.ts#L9-L41)). The objective view and terminal evaluation use the modeled count, jelly and frosting ([scoring.ts:85–118](../../src/domain/scoring.ts#L85-L118)).
- **Impact/evidence:** Authored special-supply and typed Order/Drop-down goals cannot be represented as such. The [opening-campaign comparison](level-feature-parity.md#applied-to-the-opening-20-level-campaign) documents the resulting approximations for levels 10 and 17: mixed target/frosting goals in place of pure blocker orders with reference special supply. No direct import failure or live reference spawn timing was exercised in this audit.
- **Classification:** Confirmed unsupported scope; campaign differences are deliberate adaptations. Not a requirement to clone the level catalogue or to generalize board size for the first approved feature slice.
- **Acceptance:** For any approved feature slice, a small original fixture can declare the supported special source and typed objective explicitly. Under a fixed seed the source emits the documented occupant at the documented trigger, HUD and win state track only the declared qualifying events, and unimplemented fields still fail validation instead of silently turning into default candies or goals.

### PACE-04 — Failed swap animation does not reach the neighboring cell in the Flash variant

- **Area:** Invalid input feedback, not validation.
- **Reference:** [Pacing comparison, Failed swap](pacing-implementation-discrepancies.md#definitions-and-comparison) cites Flash `Board.as:1255–1261,1534–1547`: reaches the other cell in eight ticks and reverses in another eight. Shipped `stable_invalid_move_*`/unstable clip lengths do not establish which path a modern client selects.
- **Current:** [PixiBoard.tsx:801–811](../../src/PixiBoard.tsx#L801-L811) moves partners only 22% of a cell and returns them with nominal 0.08 + 0.18 s timings ([timing.ts:48–49](../../src/presentation/timing.ts#L48-L49)). The previous audit's cue/bubble issue is not carried forward: the bubble persists through return and [driver.ts:249–264](../../src/presentation/driver.ts#L249-L264) schedules the failure cue at return end. [resolution.ts:68–74](../../src/domain/resolution.ts#L68-L74) retains failed-swap context without accepting the move.
- **Impact/evidence:** The player sees a short bounce rather than a full attempted exchange and reversal. Source-confirmed; the provided recording is a successful swap and does not demonstrate this difference.
- **Classification:** Confirmed against Flash motion; modern behavior unknown. Project feedback choice unless Flash presentation fidelity is requested.
- **Acceptance:** If the Flash visual variant is selected, a valid adjacent no-match attempt visibly reaches the opposite centers and returns in the two ordered phases, with failure feedback on reversal/completion as specified for that variant and no move, score, or occupant change. Keep rejection of an invalid/stale reference distinct from a physical failed swap.

## Priority

1. **High — PACE-01, PACE-02:** Reproduce and address together while measuring separately. There is a local Fish/occupancy constraint and a later global presentation backlog; removing only one does not satisfy the other.
2. **High — PACE-03:** Make the initiating combo readable and distinct from its chained stripe without changing the domain cross.
3. **Evidence-gated — MECH-01, MECH-02:** The Fish 3.0 capability needs a controlled conflict fixture before a gameplay change; axis precedence needs a selected client/version. Do not use either to retune the captured Stripe+Stripe run.
4. **Scope/calibration — SCOPE-01, PACE-04:** Plan authored mechanics as separate supported slices, and change failed-swap feedback only against a selected presentation baseline.

**Historical baseline audit.** The statement above describes the original `53e8994` audit: that pass changed no source, tests, configuration or generated assets, and its checks were local frame extraction/inspection plus a bounded read-only domain trace. Later resolution status is recorded in the opening table of this register.
