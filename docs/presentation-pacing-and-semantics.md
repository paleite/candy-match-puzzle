# Presentation pacing, visual semantics and causal ownership

Status: implemented in `feat/presentation-architecture`. Authoritative gameplay outcomes, booster spending and XState attempt ownership do not depend on presentation animation or wall-clock timing. The earlier `PresentationDriver`, snapshot reconciliation queue, pending-appearance maps and per-cell/per-column hold tokens were removed.

## Why the pipeline changed

The audited `53e8994` presentation layer had these confirmed problems:

1. **Conversion appearance was a renderer side effect.** `PixiBoard` repainted converted sprites during snapshot reconciliation, while the conversion effect had a separate delay. Later snapshots could overwrite the delayed appearance.
2. **Timing was distributed and globally serialized.** A single visual cursor and whole-board update queue prevented unrelated effects and gravity from overlapping, yet later cascades could still overtake delayed effects that were not represented by the cursor.
3. **Color Bomb timing was anchored incorrectly.** Flash sets the first temporary target removal at 27 ticks (0.90 s) after swap completion, not swap start. The old project added extra pre/post-beam holds around a separate appearance effect.
4. **Renderer state mixed ownership.** Bubbles, holds, pending appearances, queued snapshots, input selection and domain queries lived in `PixiBoard`/`PresentationDriver`, so a later snapshot or callback could change visible state outside an explicit milestone.
5. **Booster and audio milestones were incomplete or consumed in raw log order.** Shuffle and Extra Moves had no structural presentation payloads, and sound playback followed event-arrival order rather than visual onset.

## Current architecture

Presentation is now a one-way pipeline. Each stage has one owner and only the earlier stages may decide what happens or when.

```mermaid
flowchart LR
  A["Domain resolution"] -->|"sequenced events + structural deltas"| B["TurnRecording<br/>src/domain/recording.ts"]
  B -->|"pure buildPresentationPlan(recording, timing)"| C["PresentationPlan<br/>src/presentation/plan.ts"]
  C -->|"PresentationPlayer.play/replace"| D["PresentationPlayer<br/>GSAP PlaybackClock"]
  D -->|"operation + state milestones"| E["PixiSceneRenderer<br/>src/presentation/pixi-renderer.ts"]
  E --> F["Pixi stage / effects / audio cues"]
  G["XState gameMachine"] -->|"turn resolved synchronously"| B
  G -->|"PRESENTATION_COMPLETE attempt/turn"| G
  D -->|"onComplete(generation)"| G
  H["GameScreen"] -->|"plan + attempt + turn + hint"| I["PixiBoard passive host"]
  I --> D
  I --> E
```

### 1. Domain resolution and immutable recording

- `src/domain/presentation.ts` defines structural payloads (`move`, `remove`, `spawn`, `layer`, `hud`) and sequenced gameplay payloads (`swap`, `damage`, `conversion`, `combo`, `creation`, `special`, `booster`). Every sequenced event has an `id` (`e<sequence>`), `sequence`, `tick` and `causes`.
- Domain mutation sites emit structural deltas as they happen: `execute-effects.ts`, `match-resolution.ts`, `spawn.ts`, `temporary-wrapped.ts`, `resolution.ts`, `boosters.ts`, `gameplay-rules.ts` and `drain-resolution.ts`. Damage compatibility fields remain, but explicit `remove`/`layer`/`move`/`spawn` events are the canonical reconstruction source.
- `src/domain/recording.ts` builds an immutable `TurnRecording` containing the initial and final authoritative `Resolution`, projected initial/final `RecordingState`, and linked events. `projectRecordingState(game)` captures visible occupants, appearances, layers and HUD; `linkPresentationCauses(log)` links causal IDs; `resolveSwapTurn` and `resolveBoosterTurn` resolve a complete turn synchronously.
- `src/machine/game-machine.ts` resolves a swap, press-to-swap or booster submission immediately, stores the resulting `recording`, increments `turn`, sets `presenting` and rejects further input while it is true. It accepts only `PRESENTATION_COMPLETE` with matching `attempt` and `turn`. There is no `TICK` event or gameplay interval.

### 2. Pure plan

- `src/presentation/plan.ts` exports `buildPresentationPlan(recording, timing)` and the `PresentationPlan`/`PlanOperation` types. It has no runtime imports from GSAP, Pixi, DOM, timers, randomness or resolution.
- There is one operation per recorded event, with ID `op-${event.id}`. Operation kinds are `swap`, `move`, `spawn`, `creation`, `conversion`, `clear`, `layer`, `hud` and `effect`; audio is a separate `cues` schedule.
- `PlanOperation` carries explicit dependencies `{ operationId, milestone, offset }`, independent start milestones and duration. Operation tracks (occupant/positional/effect lifetimes) enforce exclusive ownership where required.
- Dependencies are derived from recorded causes and anchored state:
  - creation/conversion/special/damage/clear operations wait for involved-cell occupants and target readiness; creation follows the anchor occupant's earlier operations, and its reveal-0 falling rule considers only transport events after that creation within the same occupant lifecycle (earlier movement of the reused ID is ignored);
  - a wrapped second blast waits for the temporary wrapped settlement, its source occupant and target readiness, preserving the recorded original wrapped anchor in tests; a temporary wrapped spawn operation carries the inter-blast warning within its duration, while that occupant's transport moves depend on the spawn start so gravity runs during the warning;
  - hammer activate/impact/complete follow the timing profile, with target damage and clear delayed from contact by `hammerRemovalDelaySeconds`; bomb conversion feedback, beam and stagger follow the conversion schedule;
  - shuffle activate/move/complete is planned, and the shuffle barrier waits for all prior presentation operations except booster shuffle phase operations so reshuffle does not overlap clear/gravity work;
  - HUD waits for the latest prior operation; terminal HUD/status is not applied early;
  - local gravity depends on the destination clear release and the moving occupant's prior operation. Horizontal/vertical stripes allow early column gravity before distant clear cells finish.
- `src/presentation/timing.ts` owns every planner tail as a `PresentationTiming` field (`stripeTailSeconds`, `bombTailSeconds`, `fishHitSeconds`, `fishMissSeconds`, `shuffleActivateSeconds`, `shuffleCompleteSeconds`, `extraMovesBaseSeconds`, `extraMovesPerMoveSeconds`, and others). `src/presentation/action-script-timing.ts` ports the Flash 30 Hz tick primitives (`Ticks.as`, `TickedSprite.as`, `TickedMovieClip.as`, `BitmapSprite.as`) and fixed tick schedules used to derive tick-based fields. No renderer callback invents missing delay.

### 3. Passive player

- `src/presentation/player.ts` exports `PresentationPlayer`, `PresentationRenderer`, `RendererHandle`, `PlaybackClock` and the default GSAP clock adapter.
- `play(plan)`/`replace(plan)` schedule operations at absolute plan times, execute each operation once, and guard callbacks with a playback generation. `pause`, `resume`, `cancel` and `dispose` clean up pending schedules/handles. `onComplete(generation)` fires once at plan end after the final state is applied exactly once. Zero-duration plans complete immediately.
- The player owns playback lifecycle only; it does not import resolution/planning logic, DOM or renderer implementations. `PixiBoard` registers its active player with `page-lifecycle.ts` via `setActivePlayback({ pause, resume })`, so page suspension pauses and resumes the player without a legacy driver registry.

### 4. Passive Pixi renderer and React host

- `src/presentation/pixi-renderer.ts` implements `PixiSceneRenderer` and `mountPixiStage(container, host)`. It receives `setState`, `applyState`, `execute`, `cueSound` and exposes `inspect(): SceneSnapshot`.
- The renderer remains a passive consumer: it only mutates internal occupant/layer/HUD state and actual Pixi containers/sprites/effects when an operation executes or a state milestone is applied. In-place `creation` reconfigures the anchor occupant's existing sprite container and appearance (hiding it until reveal for stationary creation) rather than creating a second sprite for the reused occupant ID. `applyState` cancels active handles and rebuilds the exact final scene once. `inspect()` reads real Pixi containers/sprites, not a shadow model.
- `PixiBoard` is a passive React host. Pointer input emits occupant references only; `canSelect` checks rendered sprite state. Hints come from pure `findHint(game)` in `src/domain/hint.ts` and are passed as props from `GameScreen`. `PixiBoard` no longer imports `validateCommand`, `isTemporaryWrapped` or resolution code.
- `GameScreen` constructs `buildPresentationPlan` with `useMemo` only when the machine provides a `recording`. Reduced motion (`prefers-reduced-motion: reduce`) zeroes every timing field, producing a zero-duration plan that still consumes the recording and final-applies the state once. Win progress is persisted from authoritative `game.status === 'won'` immediately, independent of presentation, and attempt/inventory writes happen synchronously as a turn resolves so reloads cannot keep inventory and board out of sync. The DOM HUD and terminal status banner read the renderer's presented `RecordingState`; the full win/loss overlay waits for `!presenting` and matching `PRESENTATION_COMPLETE`. The win modal is enlarged and uses `VictoryAward`: Score counts from 0 to the final value over 1.4 s after a 260 ms reveal, earned stars light in order as the count crosses their thresholds (with minimum 260 ms stagger), and each activation bumps and glows; star 1 is medium, star 2 large and star 3 extra large. Reduced motion shows the final score and earned stars immediately with no bump or count-up.

## Visual semantics inventory

| Visual state | Owner | Begins | Ends | Follows occupant? | Notes |
|---|---|---|---|---|---|
| Selection ring | `CellLayerArt` underlay | Selected occupant present | Selection cleared/invalid | Cell | Under sprite; never a bubble |
| Hint pulse | `CellLayerArt` underlay | 5 s idle with legal move | Activity / no move | Cell | Under sprites; disabled by reduced motion |
| Swap participation bubble | Swap operation sprite | Swap tween start | Accepted swap end or rejected return end | Occupant sprite | Only marking that uses the bubble |
| Movement | `move` operation | Destination clear release and occupant prior op | Destination reached or canceled | Occupant identity | No bubble |
| Spawn/upgrade pop | `spawn`/`creation` operation | Spawn start or anchor sprite reconfiguration; created sprite hidden until reveal | Plan duration | Occupant sprite | In-place creation reuses the anchor sprite container without duplicating sprites. Falling specials appear immediately and pop during transport; stationary creations reveal after the effect. |
| Color Bomb target marker | `CellLayerArt` target ring + tinted preview | Selected Color Bomb | Selection changes | Cell | Underlay; distinct from bubble |
| Hammer target marker | Hammer `activate` effect | Hammer activation accepted | Anticipation ends | Target cell/occupant | Effect layer |
| Conversion appearance | `conversion`/appearance state update | Recorded conversion milestone | Sprite holds converted art until clear | Occupant ID | Prior appearance remains until the update executes |
| Conversion feedback | Conversion effect/stars | Bomb feedback milestone | `bombConversionSeconds` | Cell (transient) | Overlaps beam stage |
| Special activation | Beam/blast effect + clear | Special operation start | Effect/clear duration | Cell (transient) | Downstream operations wait through plan dependencies |
| Armed wrapped / temporary wrapped | Wrapped art + glow | Temporary wrapped spawn | Second blast | Occupant identity | Distinct glow, not bubble |
| Destruction/crush | Clear operation + debris effect | Clear operation start | Clear release | Occupant ID stays visible until clear release | No bubble; gravity waits on release |
| Refill | Dispenser `spawn` + `move` operations | Refill events in plan | Movement completes | Occupant identity | Local gravity uses destination release/occupant dependencies |
| Shuffle rearrangement | Shuffle `activate`/`move`/`complete` operations | Shuffle accepted | `reshuffleSeconds` | Occupant ID, explicit moves | Preserves identities |
| Extra Moves feedback | Extra Moves `complete` effect | Extra Moves accepted | `extraMovesBaseSeconds + amount * extraMovesPerMoveSeconds` | Board center | Immediate feedback |
| HUD score/moves/status | `hud` operation | After latest prior operation | Plan end | N/A | React HUD mirrors presented renderer state; see HUD note |
| Win award | `VictoryAward` | Win modal shown | 1.4 s count-up plus staggered star bumps | N/A | Score counts up; earned stars light and bump; reduced motion applies final values immediately |

Reduced motion uses zero timing rather than bypassing playback: all operations execute at time zero, handles are immediate, and the player still invokes completion once. Failed swap operations still reach their return end and the failure cue is scheduled at that milestone.

## Timing calibration

Reference evidence remains the Flash decompilation (`Ticks.as`, `Board.as`, `Item.as`, `ItemFactory.as`, `Fx_Mix_ColorLine.as`, `ItemView.as`, `GameView.as`) plus the visible recordings. Flash confirms tick ordering and propagation rates; the values below are project calibration, not exact modern parity. Tick-derived constants use exact `ticksToSeconds` fractions from `action-script-timing.ts` rather than rounded decimals.

| Stage | Timing |
|---|---|
| Domain tick (logical) | 0.10 s nominal (3 Flash ticks); presentation does not drive logical ticks |
| Accepted swap | 0.14 s; rejected nudge 0.08 s, return 0.18 s |
| Move | 0.12 s |
| Converted target appearance / conversion feedback | appearance at swap completion; hold 5 Flash ticks (0.1667 s), anticipation 5 ticks (0.1667 s); feedback starts at +10 ticks, duration 14 ticks (0.4667 s) |
| Bomb beam | 14 Flash ticks (0.4667 s), from +10 to +24 ticks after swap completion |
| First converted activation | 27 Flash ticks = 0.90 s after swap completion (exact) |
| Converted activation stagger | 8 Flash ticks = 0.2667 s exact, row-major over converted anchors |
| Stripe propagation | row 0.7 cells/tick, column 0.5 cells/tick at 30 ticks/s, plus 0.04 s anticipation; tail 0.28 s |
| Wrapped first blast | 0.26 s duration, 0.10 s impact |
| Wrapped second blast | 0.30 s inter-blast anticipation, 0.32 s duration, 0.11 s impact |
| Wrapped + Striped | merge 0.45 s, phase stagger 0.60 s |
| Creation / Color Bomb creation | 0.32 s / 0.42 s |
| Fish | travel 0.50 s, hit 0.45 s, miss 0.05 s |
| Hammer | contact/impact 15 Flash ticks = 0.50 s; damage/clear +5 ticks = 0.6667 s; fade/recovery 10 ticks = 0.3333 s; complete = 0.8333 s |
| Shuffle | activate 0.22 s, moves 0.42 s, complete 0.24 s |
| Extra Moves | 0.48 s base + 0.055 s per move |
| Hint idle | 5 s (150 Flash ticks) |
| Bomb tail / stripe tail | 0.40 s / 0.28 s |

### ActionScript timing audit

`src/presentation/action-script-timing.ts` is the dependency-free TypeScript port of the Flash tick model: `TicksPerSecond = 30`, truncating `sec2Ticks`, `ticks2Sec`, `TickedSprite.getWantedFrame(fps, offset, add)`, `TickedMovieClip` frame advancement, `BitmapSprite` frame animator (default 25 fps), and the fixed schedules below. **Fixed** items are now derived from that port; **calibrated** items remain intentional visible-clip project choices under rule ledger S06.

| Area | ActionScript source timing | Project timing | Decision |
|---|---|---|---|
| Clock and frame stepping | 30 Hz; `int(x * 30)` truncation; ticks accumulate `fps / 30` or `SecondsPerTick * fps` | Wall-clock seconds; exact tick fractions for tick-derived fields | Ported; logical resolution stays independent |
| Color Bomb conversion activation | First target at 27 ticks (0.90 s) after swap completion, then +8 ticks (0.2667 s) row-major | `bombFirstActivationSeconds` = 0.90 s, stagger = 8 ticks exact | **Fixed** (previously derived from visual holds, ~0.61 s) |
| Color Bomb partner blanks | Swap partners become `Temp_Blank` for 48 ticks and destroy with `destroyTicks = 5` | Partners clear on their normal damage/clear path; no separate 48-tick blank | Calibrated/not modeled as a delayed blank |
| Color Bomb FX (`Fx_Mix_ColorLine`) | Rotate 0–5 ticks, converge 5–11, black-hole 20 fps offset 5, lightning 24 fps offset 10; done ~24 ticks | Hold 5 ticks + anticipation 5 ticks puts beam and feedback at +10 ticks; beam/conversion run 14 ticks to +24 ticks; 0.40 s tail covers renderer sparks | **Fixed** interaction window; spark tail calibrated |
| Hammer | View contact/effect at 15 ticks; removal request `addForRemoval(..., 20)`; fade 10 ticks | Contact 15 ticks; damage/clear +5 ticks (20 total); fade/recovery 10 ticks | **Fixed** from 0.32/0.26 s calibrated values |
| Stripe propagation | Plan ticks 1..31 (`_ticks > 30`); speed 0.7 row / 0.5 column cells per tick | Cell duration exact from rates; anticipation 0.04 s; tail 0.28 s | Speeds **fixed**; tail/plan lifetime calibrated |
| Wrapped + Striped | Merge 12 ticks; row frames offset 16, column frames offset 48; column plan gated at 30 ticks, plan done after 64; rows always precede columns in `DPlan_3x3` | Merge 0.45 s, phase stagger 0.60 s; phase order follows striped partner orientation | Calibrated; domain order pinned by rule ledger/combinations tests |
| Wrapped temporary | 5 reasonably stable ticks; second destroy 10 ticks | Domain countdown 5 stable ticks; presentation inter-blast 0.30 s hold | Domain **match**; presentation hold calibrated |
| Wrapped + Wrapped FX | Explosion 24 fps × 13 frames (16.25 ticks); shockwave 100 fps × 95 frames (28.5 ticks) | Reuses wrapped first/second timings; no dedicated combo payload | Calibrated/unsupported combo presentation |
| Swap / failed swap | Accepted move 8 ticks (0.2667 s); failed swap reverses after another 8 (16 ticks total) | 0.14 s; nudge 0.08 s + return 0.18 s | Calibrated abstracted feedback (PACE-04) |
| Falling | Acceleration 0.0185/tick², max velocity 0.4/tick; spawn offsets −0.51 / −1.01 cells | Uniform 0.12 s move tween | Calibrated; logical gravity unchanged |
| Creation views | Striped tween 3 ticks, doubled alpha 6, temp striped delay 20; wrapped 3+3; bomb fade 10 | Creation 0.32 s / bomb 0.42 s plus 0.10/0.12 pop (overlapping for falling fish) | Calibrated visual creation |
| Fish | Normal travel clamp(distance × 0.005, 1.4, 1.6) + random × 0.1 s; mixed trigger delay `(removalTicks − 1) / 30` for line/wrap/bomb 30/20/30 ticks | Travel 0.50 s, hit 0.45 s, miss 0.05 s | Calibrated modern clip cadence |
| Shuffle | Collect 15 + 0..9 ticks, shake 20, deal 44 + 12..21, fade 50, done 80 (~2.67 s) | Activate 0.22 s, moves 0.42 s, complete 0.24 s (~0.88 s) | Calibrated manual-booster cadence |
| Hint | Check every 150 ticks (5 s); visible animation 41 ticks (~1.37 s) | Idle 5 s; pulse endpoint is activity-driven | Idle **exact**; visible pulse calibrated |
| FX misc (`Fx_Mix_ColorColor`) | Color+Color done >90 ticks; blast delays 7/5 or 10/0 ticks | Generic tail/duration fields | Calibrated visuals; not exact frame mapping |

Modern Android APK static analysis adds another comparison point for the Falling row: the 1.339.0.2 client uses a 32 ms fixed logic tick plus per-frame fall integration with a settings-dependent static acceleration (`0.032` or `0.0624` per tick²), a `0.4`/tick speed cap and collision/state controllers. The project's uniform `0.12 s` per-cell tween therefore remains calibrated, not modern kinematic parity; see [modern-apk-gravity-and-fall.md](research/modern-apk-gravity-and-fall.md). Logical gravity is unchanged.

## Booster presentation contract

`src/domain/presentation.ts` emits booster payloads from `submitBooster()`; `recording.ts` projects them into turns and `buildPresentationPlan` schedules them. The machine spends inventory synchronously only for an accepted booster and never waits for animation.

- **Hammer:** `hammer:activate` (target marker), `hammer:impact`, target `damage`, `hammer:complete`. Plan schedules impact/damage after anticipation and completion after recovery. Rejection while presenting returns `busy` without spending inventory.
- **Shuffle:** `shuffle:activate`, `shuffle:move` with explicit `{ occupantId, from, to }[]`, `shuffle:complete`. Moves preserve occupant identities from the recorded before/after states; the plan uses the shuffle barrier described above.
- **Extra Moves:** `extraMoves:complete` with `amount`, `movesBefore`, `movesAfter`; feedback scales base plus per-move timing.

## Audio synchronization

`src/audio/sound-events.ts` remains a pure mapping (`swapSound`, `swapFailureSound`, `effectSound`). `buildPresentationPlan` emits cue records at operation milestones; `PresentationPlayer` calls `renderer.cueSound(sound, eventId)` at the cue time; `PixiBoard` forwards it to `GameScreen`'s failure-isolated audio callback. Swap sound is at swap onset, failure sound at rejected return, conversion/beam sounds at their planned milestones, Fish at hit, wrapped at each phase, hammer at impact and boosters at their activation/complete phases. Audio failure never blocks playback completion or gameplay.

## HUD decision and limitations

- `GameScreen` renders the HUD (score, moves, objectives, stars) from the presented `RecordingState` that `PixiBoard` reports after each `hud` operation, state initialization and final application. Counters and objective checkmarks therefore follow their presentation events rather than the authoritative final state. Completion persistence remains immediate from authoritative win state; the full victory/defeat overlay remains gated on presentation completion, and the pending outcome banner appears only once the presented HUD status becomes terminal.

## Idle-gated match eligibility (2027-01-01)

The opt-in domain eligibility experiment (`baseline` default, `shadow` observation, `age-gate`) emits its ordinary sequenced match/damage/creation/structural events at later logical ticks when a record is deferred. No presentation timing field or planner calibration was changed: `buildPresentationPlan` continues to derive operation order, lifetimes and dependencies from event sequence, causes and structural deltas, and the player owns wall-clock playback. S06 reveal/transport calibration remains unchanged, and no gameplay threshold is tuned to sprite delay. Runtime APK capture is unavailable, so matching native removal/visible timing remains unverified; if future evidence distinguishes a logical eligibility wait from an animation/removal delay, that difference must be modeled at the domain sample boundary before any presentation change.

## Reconstruction and lifecycle correctness (2027-01-01)

The comprehensive correctness pass fixed reconstruction and playback-lifecycle gaps without changing authoritative outcomes or timing calibration:

- **Creation trigger dependency.** In `src/presentation/plan.ts`, an in-place `creation` operation now waits for the specific earlier `damage` operation whose target cells include the creation anchor and whose removed IDs include the reused anchor occupant ID, offset by that cell's damage delay (`creationTrigger`). Generic cause links are insufficient when another damage event shares the cause; this prevents a stationary created special from revealing before its trigger damage. If no matching trigger exists, the creation does not gain a false dependency.
- **Player lifecycle.** `src/presentation/player.ts` completion resets paused/active state, applies the final state once, cancels pending tasks/handles and fires completion exactly once. Fired tasks are removed; late callbacks from an obsolete generation are ignored.
- **Renderer cleanup and observation.** `src/presentation/pixi-renderer.ts` tracks `busyOccupants`/`activeHandles` in `inspect()` (also updated in `SceneSnapshot` and used by `acceptance/presentation/oracle.ts` and `browser-harness.ts`), releases handles when effects finish, cleans pop halos/scales and creation/conversion wrappers, and reconciles cancelled playback without counting cancelled work as complete.
- **Falling versus stationary reveal.** A falling creation revealed immediately only when later transport follows the creation in the same occupant lifecycle (`3 -> 11` falling striped reveal 0); a stationary wrapped creation keeps its delay (`4 -> 12` reveal 0.32) even when the reused occupant has earlier movement history. `tests/domain/presentation-reconstruction.test.ts` covers positive and negative controls.

## Verification and evidence

Automated verification on this branch:

- `pnpm test`: **34 files / 346 tests passed** after the correctness pass (includes new `presentation-reconstruction.test.ts`, shadow/concurrent/lifecycle regressions and the invariant framework tests).
- `pnpm exec vitest run --config acceptance/presentation/vitest.config.ts --reporter=dot`: **8 files / 97 tests passed**. This suite covers recording immutable projection, planner dependencies/cycles/lifetime/track exclusivity, timing profiles, scenarios, player lifecycle, architecture boundaries, negative controls (including wrapped anchor, track overlap and creation-before-trigger) and a real Chromium Pixi browser test.
- `acceptance/presentation/renderer.acceptance.ts` starts a Vite server, launches headless Chrome (`CHROME_PATH` or installed Chrome), runs `browser-harness.html?auto=1&fast=1` and asserts real Pixi scene finals, creation trigger ordering, lifecycle cancellation/pause/resume and intermediate states. Latest run: **passed**; harness scenarios include `horizontal`, `bombStripe`, `wrapped12345`, `fish`, `shuffle`, `blockers`, `horizontal-intermediate`, `pause-resume`, `cancel-replace`, `restart-rapid-navigation`, `zero-timing` (13 scenarios total) = PASS.
- Managed Chromium manual check of the running app: opened Level 1, performed a legal vertical swap creating a yellow match/cascade, observed moves `28 → 27`, red objective `40 → 37`, score `0 → 540`, no holes in final board, real Pixi effects/cascade. The same browser harness also verified Color Bomb+Stripe, wrapped phases, Fish and Shuffle real-scene final sprites.
- `pnpm typecheck`, `pnpm lint` and `pnpm build`: passed after the last source edit on this branch.

Remaining presentation discrepancies are tracked in [implementation-discrepancies.md](research/implementation-discrepancies.md): PACE-01 and PACE-02 are addressed by the recording/planner/player boundary; PACE-03 (Striped+Striped cross presentation), PACE-04 (failed-swap motion), MECH-01/MECH-02 and SCOPE-01 remain out of scope for this architecture refactor unless separately approved.
