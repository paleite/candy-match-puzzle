# Presentation pacing, visual semantics and causal ownership

Status: implemented in source; visual capture and validation results are recorded at the end of this document. Authoritative gameplay outcomes are unchanged by presentation timing.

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

The project keeps its shorter 0.1 s swap and readable stage holds, but aligns the 27-tick removal origin to swap completion and stops stacking overlapping stages.

| Stage | Timing |
|---|---|
| Swap movement | 0–0.10 s |
| Converted target appearance (Color Bomb) | 0.10 s after input (swap completion) |
| Target hold before conversion FX | 0.1667 s after swap completion (~5 Flash ticks) |
| Bomb anticipation | 0.0667 s (~2 Flash ticks) |
| Beam stage | 0.44 s |
| Conversion bubble/star feedback | 0.3334 s after swap completion, duration 0.30 s; overlaps the beam |
| First converted activation | 1.00 s absolute = 0.90 s after swap completion (~27 Flash ticks) |
| Converted activation stagger | 0.27 s (~8 Flash ticks) |

Conversion appearance and conversion feedback are separate milestones. The former is applied by `PixiBoard` through `pendingAppearances`; the latter is the effect-layer bubble/star feedback.

## Presentation milestones and causal ownership

`PresentationDriver` owns all timing calculations. It stores **absolute ready times** for persistent causes instead of a global cursor:

- `specialReadyAt`: per-special activation onset for downstream damage/special dependencies.
- `pendingFishImpactAt`: Fish arrival onset, used by target damage, wrapped first phases and Fish sound cues.
- `wrappedSecondReadyAt` and `pendingWrapped`: second-blast readiness and matching damage.
- `creationReadyAt`: creation burst completion before activation/damage.
- `bombSchedule`: one Color Bomb conversion schedule anchored to swap completion (appearance, feedback, activation base, conversion order).
- `hammerTarget`: hammer impact/completion clock shared by activation, impact, target damage and completion.
- `comboPhaseAt`: wrapped + striped phase starts keyed by orientation/anchor.

Later updates do not wait for unrelated operations. A later damage or special event waits only when its own cause is registered. Accepted swaps start immediately; `reconcile()` still cancels stale per-occupant operations.

## Visual semantics inventory

| Visual state | Renderer owner | Begins | Ends | Follows occupant? | Overlap rule |
|---|---|---|---|---|---|
| Selection ring | `CellLayerArt` underlay | Selected occupant present | Selection cleared/invalid | Cell underlay | Under sprite; never a bubble |
| Hint pulse | `CellLayerArt` underlay | 2.5 s idle with legal move | Activity / no move | Cell | Under sprites; disabled by reduced motion |
| Swap participation bubble | `ensureBubble` on the two swap sprites | Swap tween start | Swap tween end | Occupant sprite | Only marking that may use the bubble |
| Movement | GSAP `animateOccupant` | Reconciliation/refill | Destination reached or canceled | Occupant identity | No bubble; paused while crush holds refill |
| Spawn/upgrade pop | GSAP `spawnPop` | New/upgraded/revealed sprite | ~0.2 s | Occupant sprite | Suppressed during crush hold |
| Color Bomb target marker | `CellLayerArt` target ring + tinted preview | Selected Color Bomb | Selection changes | Cell | Underlay; distinct from bubble |
| Hammer target marker | Booster `activate` effect ring | Hammer activation accepted | Anticipation ends | Target cell/occupant | Effect layer; hammer descends into it |
| Conversion appearance | `pendingAppearances` + `OccupantArt.sync` | Driver `appearanceDelay` | Applied; sprite holds converted art until crush | Occupant ID | Delayed snapshot reconciliation keeps prior art until milestone |
| Conversion feedback | `createBoardEffect` conversion bubble/stars | Driver `conversionFeedbackAt` | `bombConversionSeconds` | Cell (transient) | Overlaps beam stage |
| Special activation | Effect beam/blast + sprite crush | Driver special onset | Effect duration | Cell (transient) | Downstream causes wait via ready-time maps |
| Armed wrapped / temporary wrapped | `effect-armed-glow` + wrapped art | Temporary wrapped inserted | Second blast | Occupant identity | Distinct glow, not bubble |
| Impact | Damage/star/fragment or hammer impact effect | Driver impact onset | Short effect duration | Cell (transient) | Hammer damage shares impact onset |
| Destruction/crush | `crushOccupant`/`beginCrush` scale windup, collapse, debris | Driver damage onset (+ stripe/fish offset) | Crush entry completes | Occupant ID detached to `crushSprites` | No bubble; blocks refill reveal until finished |
| Refill | `reconcile` + paused held timelines + `releaseCrushHold` | Refill snapshot after crush | Moves complete | Occupant identity | Held while any crush block remains |
| Shuffle rearrangement | Booster `move` effect + `animateOccupant(reshuffleSeconds)` | Shuffle accepted | `reshuffleSeconds` | Occupant ID, explicit `{occupantId, from, to}` moves | Preserves identities; no generic move time |
| Extra Moves feedback | Booster `complete` plus signs/stars | Extra Moves accepted | ~0.5 s | Board center (transient) | Immediate |

Reduced motion cancels all transient handles, clears pending appearances and snaps sprites to authoritative cells; events are still consumed.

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
- [x] Add explicit `appearanceDelay` to the driver/host effect contract and stage converted appearance through `pendingAppearances`.
- [x] Replace `visualCursorAt` global serialization with persistent absolute causal readiness maps.
- [x] Keep local concurrency: unrelated later updates play immediately.
- [x] Remove falling and crush-windup bubble marks; retain bubble for swap participation only.
- [x] Schedule audio cues from the driver at visual milestone onsets.
- [x] Render booster effects and replace the Shuffle icon with an original shuffle-arrows SVG.
- [x] Extend deterministic presentation tests for causal dependencies, conversion appearance, sound cues, and booster events/scheduling.
- [x] Update architecture, rule ledger, and presentation contracts.

## Verification and limitations

Automated (`pnpm test -- --reporter=dot`): 15 files / 198 tests passed. Added coverage includes:

- unrelated later updates playing immediately while a delayed Color Bomb stage is pending;
- a downstream stripe-triggered special in a later update waiting for its original source activation plus propagation distance;
- converted appearance scheduled at swap completion while conversion feedback starts later;
- conversion/Fish sound cues matching the visible transformation/impact milestones;
- explicit hammer, shuffle and extra-moves domain payloads, identity-preserving shuffle moves, hammer/shuffle/extra-moves scheduling.

Manual CDP screencast on the debug levels (Chromium, 1200×900, managed headless session):

| Scenario | Observed sequence |
|---|---|
| Color Bomb + horizontal Stripe | Swap completes and converted red stripes are visible around 125 ms; hold remains clear through ~242 ms; bomb beam starts around 375 ms; conversion bubble/star feedback is visible at ~492 ms while the beam is active; first converted activation/crush appears around 0.9–1.0 s; later converted waves appear at ~1.08 s and ~1.34 s with no falling/crush bubbles. |
| Hammer | Confirmation dismisses; target cell receives a ring marker and descending hammer through anticipation (~77–194 ms); impact flash and destruction follow; booster count decrements once (10 → 9); target removed and board settles. |
| Shuffle | Shuffle button shows the new crossing-arrows icon; all eligible occupants move over the reshuffle interval with an expanding board wave and per-cell sparkles; arrangement settles with identities preserved; booster count decrements once (10 → 9). |
| Extra Moves | Move counter goes 2 → 5 with HUD delta; three green plus signs and sparkles appear over the board; booster count decrements once (10 → 9). |
| Wrapped (debug board) | Capture shows first blast, armed/refill intermediate frames and later blast activity; this debug board contains several other specials, so chained specials overlap the sequence. The controlled-clock wrapped test verifies the distinct inter-blast anticipation and matching damage delay (0.3 s anticipation; second-blast damage at +0.412 s). |

`pnpm typecheck`, `pnpm lint` and `pnpm build` were run after the last source edit. Timing values remain project calibration; the Flash source confirms tick ordering, not exact modern-client animation curves. Modern Candy Crush footage was not available as a controlled observation in this pass; no modern parity claim is made. Installed PWA/service-worker caches may require the normal update prompt or a reload to observe a newly deployed build.
