# Presentation pacing, visual semantics and causal ownership

Status: implemented in source after the audited `53e8994` revision; visual capture and validation results are recorded at the end of this document. Authoritative gameplay outcomes, booster spending and XState ownership are unchanged by presentation timing.

## Source-backed root causes (audited revision `53e8994`)

1. **Conversion appearance was a renderer side effect.** `PixiBoard.showEffect()` repainted a converted sprite immediately while the conversion effect received a separate delay. `reconcile()` also synced all sprites from the latest authoritative board, so an appearance milestone could not be delayed without an explicit pending appearance state. Color Bomb conversion was also painted at swap start although the Flash swap handler runs after swap movement completes.
2. **Timing was distributed and globally serialized.** `PresentationDriver` used a single `visualCursorAt` barrier: later presentation updates waited for every earlier effect, while an accepted swap bypassed the accumulated delay. This blocked unrelated operations and still let cascades overtake delayed effects that were not represented by the barrier.
3. **Color Bomb tick origin was misread as swap start.** Flash `ItemFactory` sets the first temporary line/column removal tick to `15 + 12 = 27` after swap completion, not swap initiation. The project had also added a separate 0.28 s pre-beam hold plus a 0.20 s post-beam hold, making the first activation land 0.8 s after swap completion rather than 0.9 s.
4. **Identical bubble marks were reused for unrelated states.** The same circular bubble marked swap participation, falling candies and crush windup. Falling bubbles made ordinary gravity look like selection/targeting and overlapped conversion/impact reading.
5. **Booster presentation was missing.** `submitBooster()` replaced the board for Shuffle without a presentation payload, Hammer emitted only generic damage, and Extra Moves changed the move count with no presentation milestone. Shuffle also used the `booster-free-switch` icon.
6. **Audio consumed raw log order.** `GameScreen` played every sound as soon as an event appeared in the log, independently of the driver's visual delays.

## Reference timing evidence

Source: local Flash decompilation (`Ticks.as`, `Board.as`, `Item.as`, `ItemFactory.as`, `Fx_Mix_ColorLine.as`, `ItemView.as`, `GameView.as`).

| Flash fact | Source evidence | Consequence |
|---|---|---|
| 30 ticks/s | `Ticks.TicksPerSecond = 30` | 1 tick ≈ 33.3 ms |
| Swap movement is 8 ticks | `Board._doSwap()` calls `beginMovement(..., 8)` | Swap completion is the origin for combination handling |
| Color Bomb + line/column handled after swap completes | `Board.updateSwapCheck()` calls `ItemFactory.categorizeAndHandleSwap()` when `SwapInfo.isBusy()` is false | Converted temporary striped targets are installed at swap completion |
| First temporary target removal at 27 ticks | `ItemFactory.as`: `_loc14_ = 15 + 12`; `setRemovalTicks(_loc14_)`; subsequent targets `_loc14_ += 8` | First converted activation ≈ 0.9 s after swap completion; stagger ≈ 0.267 s |
| Conversion FX overlapping the beam stage | `Fx_Mix_ColorLine`: black-hole `getWantedFrame(20, 5)`, flashes `getWantedFrame(24, 10, 0)` | Conversion feedback starts around +5/+10 ticks and overlaps the beam, not after it |
| Temporary stripe overlay fade | `ItemView.updateItemBehind()` subtracts 20 ticks for temporary lines | Target transformation is visible before activation removal |

## Project calibration

The Flash 27/+8-tick ordering remains the semantic reference for conversion order and propagation, but its wall-clock countdown is not used as the modern visible clock. The project is calibrated against visible reference evidence while retaining readable stage separation:

| Stage | Timing |
|---|---|
| Domain tick | 0.10 s nominal while busy |
| Accepted swap | 0.14 s; rejected nudge 0.08 s, return 0.18 s |
| Converted target appearance (Color Bomb) | 0.14 s after input (swap completion) |
| Bomb conversion feedback / beam start | 0.0333 s after bomb start (`beamStartAt`) |
| First converted activation | 0.4299 s absolute = ~0.29 s after swap completion |
| Converted activation stagger | 0.2667 s (8 Flash ticks); order is row-major over converted anchors |
| Stripe propagation | row 0.7 cells/tick and column 0.5 cells/tick at 30 ticks/s, plus 0.04 s anticipation |
| Wrapped first blast | 0.26 s effect; first impact 0.10 s; inter-blast anticipation 0.30 s; second blast 0.32 s and impact 0.11 s |
| Wrapped + Stripe | merge 0.45 s; phase stagger 0.60 s |
| Hammer | anticipation 0.32 s; impact/recovery 0.26 s |
| Shuffle | 0.42 s explicit identity moves; Extra Moves settle 0.5 s |
| Creation | special 0.32 s; bomb 0.42 s; effect tails clamped to the activation wait |
| Hint idle | 5 s |

Conversion appearance and conversion feedback are separate milestones. The former is applied by `PixiBoard` through `pendingAppearances` using the prior displayed art until the appearance deadline; the latter is the effect-layer bubble/star feedback. Flash tick rates still drive stripe propagation distance and impact offsets (`src/presentation/timing.ts`).

## Presentation milestones and causal ownership

`PresentationDriver` owns timing calculations and passes exact `delay`, `appearanceDelay` and per-cell `cellDelays` to the host. Persistent causes are keyed by identity (`special + occupantId`, Fish occupant/target, Wrapped source, combo owner/orientation/anchor, per-bomb schedule) rather than by cell alone:

- `specialReadyAt`: per-special activation onset for downstream damage/special dependencies.
- `pendingFishImpactAt`: Fish arrival onset, keyed by Fish and target, used by target damage and cues.
- `wrappedSecondReadyAt` / `wrappedImpactAt`: second-blast readiness and attributable damage per original Wrapped source.
- `creationReadyAt`: creation burst completion before activation/damage.
- `bombSchedules`: one Color Bomb conversion schedule per bomb cause, anchored to swap completion (appearance, feedback, beam, activation base, conversion order).
- `hammerTarget`: hammer impact/completion clock shared by activation, impact, target damage and completion.
- `comboPhaseAt`: wrapped + striped and wrapped + wrapped phase starts keyed by combo owner/orientation/anchor.

The renderer stages removal, layer and appearance milestones rather than mutating authoritative state. Each delayed removal owns a cell hold and a column hold; old sprites stay visible until their impact, movement and new-sprite reveal pause only for affected columns, and unrelated columns continue. When a later board-changing snapshot arrives while an earlier wave's effects or operations are still active, `PresentationDriver` queues that snapshot/update until the current wave settles so later cascade damage cannot remove or move a sprite before its visual predecessor; same-snapshot unrelated events still start immediately. `reconcile()` cancels stale per-occupant operations. Layer snapshots on damage events stage jelly/frosting/chocolate/overlay at impact while HUD/score remain authoritative.

## Visual semantics inventory

| Visual state | Renderer owner | Begins | Ends | Follows occupant? | Overlap rule |
|---|---|---|---|---|---|
| Selection ring | `CellLayerArt` underlay | Selected occupant present | Selection cleared/invalid | Cell underlay | Under sprite; never a bubble |
| Hint pulse | `CellLayerArt` underlay | 5 s idle with legal move | Activity / no move | Cell | Under sprites; disabled by reduced motion |
| Swap participation bubble | `ensureBubble` on the two swap sprites | Swap tween start | Accepted swap tween end or rejected return end | Occupant sprite | Only marking that may use the bubble |
| Movement | GSAP `animateOccupant` | Reconciliation/refill | Destination reached or canceled | Occupant identity | No bubble; paused while source/destination column has a pending removal, unrelated columns continue |
| Spawn/upgrade pop | GSAP `spawnPop` | New/upgraded/revealed sprite | ~0.2 s | Occupant sprite | Hidden/reveal delayed for affected columns until their pending removals finish |
| Color Bomb target marker | `CellLayerArt` target ring + tinted preview | Selected Color Bomb | Selection changes | Cell | Underlay; distinct from bubble |
| Hammer target marker | Booster `activate` effect ring | Hammer activation accepted | Anticipation ends | Target cell/occupant | Effect layer; hammer descends into it |
| Conversion appearance | `pendingAppearances` + `OccupantArt.sync` | Driver `appearanceDelay` | Applied; sprite holds converted art until crush | Occupant ID | Delayed snapshot reconciliation keeps prior art until milestone |
| Conversion feedback | `createBoardEffect` conversion bubble/stars | Driver `conversionFeedbackAt` | `bombConversionSeconds` | Cell (transient) | Overlaps beam stage |
| Special activation | Effect beam/blast + sprite crush | Driver special onset | Effect duration | Cell (transient) | Downstream causes wait via ready-time maps |
| Armed wrapped / temporary wrapped | `effect-armed-glow` + wrapped art | Temporary wrapped inserted | Second blast | Occupant identity | Distinct glow, not bubble |
| Impact | Damage/star/fragment or hammer impact effect | Driver impact onset | Short effect duration | Cell (transient) | Hammer damage shares impact onset |
| Destruction/crush | `scheduleRemoval`/`triggerRemoval`/`beginCrush` scale windup, collapse, debris | Driver damage onset (+ stripe/fish offset) | Crush entry completes and column hold token releases | Occupant ID stays visible in `sprites` until impact, then detached to `crushSprites` | No bubble; only cells/columns with pending removals are held |
| Refill | `reconcile` + column-held timelines + `releaseColumn` | Refill snapshot after crush | Moves complete | Occupant identity | Movement/new reveals held per affected column; later board-changing tick snapshots wait for the current wave to settle |
| Shuffle rearrangement | Booster `move` effect + `animateOccupant(reshuffleSeconds)` | Shuffle accepted | `reshuffleSeconds` | Occupant ID, explicit `{occupantId, from, to}` moves | Preserves identities; no generic move time |
| Extra Moves feedback | Booster `complete` plus signs/stars | Extra Moves accepted | ~0.5 s | Board center (transient) | Immediate |

Reduced motion cancels all transient handles, clears pending appearances and snaps sprites to authoritative cells; events are still consumed. Failed-swap bubbles persist through the full nudge/return. Delayed creation effects clamp their tails to the activation wait so downstream activations do not start over still-visible creation FX.

## Booster presentation contract

`BoosterPresentationEvent` in `src/domain/presentation.ts` is emitted by `submitBooster()`:

- **Hammer:** `hammer:activate` (target acquired/marked), `hammer:impact`, the target `damage`, `hammer:complete`. Driver schedules impact/damage at `hammerAnticipationSeconds` and completion at `hammerRecoverySeconds` after impact. Inventory is spent by `gameMachine` only for an accepted submission; no animation callback touches inventory or outcomes.
- **Shuffle:** `shuffle:activate`, `shuffle:move` with `moves: { occupantId, from, to }[]`, `shuffle:complete`. The moves are derived from the authoritative before/after boards and preserve occupant identities. The board animates each moved occupant for `reshuffleSeconds`; a swirl/ring effect frames the intentional rearrangement. Shuffle renders an original inline shuffle-arrows icon; `booster-free-switch` is not used for Shuffle.
- **Extra Moves:** `extraMoves:complete` with `amount`, `movesBefore`, `movesAfter`, rendered as a `+3` plus-sign burst.

## Audio and visual synchronization

`src/audio/sound-events.ts` is a pure mapping (`swapSound`, `effectSound`). `PresentationDriver` schedules each cue with the same measured delay as its visual milestone through `PresentationHost.cueSound`; `PixiBoard` forwards it to `GameScreen`'s `onPresentationSound`, which calls `audioManager.playEffect` inside a failure-isolated callback. Examples:

- Swap sound at swap movement onset.
- Conversion sound at conversion appearance (`appearanceDelay`), while conversion feedback starts later.
- Color Bomb/beam special sound at beam stage onset.
- Fish sound at arrival (`fishTravelSeconds` after launch).
- Wrapped sound at each phase's own onset.
- Hammer sound at impact.
- Failed audio never blocks reconciliation, presentation completion or domain resolution.

## Implementation checklist

- [x] Add `BoosterPresentationEvent` payloads and emit hammer/shuffle/extra-moves milestones from `submitBooster()`.
- [x] Add explicit `appearanceDelay` and `cellDelays` to the driver/host effect contract; stage converted appearance through `pendingAppearances` with previous-art fallback and stale-callback guards.
- [x] Replace `visualCursorAt` global serialization with persistent causal readiness maps keyed by occupant/cause identity.
- [x] Keep local concurrency: unrelated same-snapshot updates play immediately; board-changing later ticks queue only until the current visual wave settles.
- [x] Replace global crush blocks with per-cell/per-column holds: delayed old sprites remain visible, only affected columns pause movement/reveal, and unrelated columns continue.
- [x] Stage damage layer snapshots at impact times and pass exact per-cell stripe delays from the driver.
- [x] Remove falling and crush-windup bubble marks; retain bubble for swap participation only; failed-swap bubbles persist through return.
- [x] Schedule audio cues from the driver at visual milestone onsets; map creation/conversion/activation/combination/booster cues distinctly, play failed-swap cue at return end, and resume suspended audio contexts non-throwingly.
- [x] Gate all effect-layer local phases and creation tails so delayed FX cannot leak before onset; expose wrapped charging/armed and shuffle activate/move/complete phases.
- [x] Extend deterministic presentation tests for causal dependencies, conversion appearance, sound cues, failed swap, booster events/scheduling and layer snapshots.
- [x] Update architecture, rule ledger, and presentation contracts.

## Verification and limitations

Automated (`pnpm test -- --reporter=dot`): 15 files / 205 tests passed (`pnpm typecheck`, `pnpm lint`, `pnpm build` also pass). Coverage includes:

- unrelated later updates playing immediately while a delayed Color Bomb stage is pending;
- a downstream stripe-triggered special in a later update waiting for its original source activation plus propagation distance;
- converted appearance scheduled at swap completion while conversion feedback starts later;
- conversion/Fish sound cues matching the visible transformation/impact milestones;
- explicit hammer, shuffle and extra-moves domain payloads, identity-preserving shuffle moves, hammer/shuffle/extra-moves scheduling;
- exact stripe cell offsets, layer snapshots on damage, wrapped second phases after movement, paired Fish targets, bomb conversion slots with shared anchors, rejected-swap cues, and terminal gating.

Manual CDP screencast on the debug levels (Chromium, 1200×900, managed headless session):

| Scenario | Observed sequence |
|---|---|
| Color Bomb + horizontal Stripe | Swap completes ~0.14 s; converted red stripes appear ~0.18 s with the board still intact; bomb burst/beam ~0.4 s; converted stripes clear row/column cells in sequence with debris and refills; no early survivor displacement or hidden cascade removal from later ticks. Debug board chains several specials, so the full sequence spans ~5 s. |
| Hammer | Ring marker appears before impact; hammer contact/impact burst follows; target candy is removed and replaced by a refill; booster count decrements once (10 → 9). |
| Shuffle | Shuffle button shows the crossing-arrows icon; occupants animate through the reshuffle swirl and explicitly settle; booster count decrements once (10 → 9). |
| Extra Moves | Move counter goes 2 → 5 with HUD delta; green plus signs and sparkles appear over the board; booster count decrements once (10 → 9). |
| Wrapped (debug board) | Two-phase wrapped combo shows an immediate burst around ~0.5 s, clearing/holes, then later blast/refill activity; the debug board contains several other specials, so chained effects overlap. Controlled-clock tests verify the inter-blast anticipation and matching damage delays. |

`pnpm test -- --reporter=dot` (15 files / 205 tests), `pnpm typecheck`, `pnpm lint` and `pnpm build` were run after the last source edit; no console or page errors were observed in the Chromium debug captures. Timing values remain project calibration: Flash confirms tick ordering and propagation rates, while visible VCB/V60 references calibrate the modern clocks; no modern parity claim is made. The presentation queue keeps later board-changing ticks ordered behind the current wave, so the debug board's long special chain completes in several sequential waves rather than overlapping all logical ticks; this is a deliberate visual-correctness tradeoff. Installed PWA/service-worker caches may require the normal update prompt or a reload to observe a newly deployed build.
