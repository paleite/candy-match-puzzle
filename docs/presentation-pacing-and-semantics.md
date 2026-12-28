# Presentation pacing, visual semantics and causal ownership

Status: implemented in `feat/presentation-architecture`. Authoritative gameplay outcomes, booster spending and XState attempt ownership do not depend on presentation animation or wall-clock timing. The earlier `PresentationDriver`, snapshot reconciliation queue, pending-appearance maps and per-cell/per-column hold tokens were removed.

## Why the pipeline changed

The audited `53e8994` presentation layer had these confirmed problems:

1. **Conversion appearance was a renderer side effect.** `PixiBoard` repainted converted sprites during snapshot reconciliation, while the conversion effect had a separate delay. Later snapshots could overwrite the delayed appearance.
2. **Timing was distributed and globally serialized.** A single visual cursor and whole-board update queue prevented unrelated effects and gravity from overlapping, yet later cascades could still overtake delayed effects that were not represented by the cursor.
3. **Color Bomb timing was anchored incorrectly.** Flash sets the first temporary target removal at `15 + 12 = 27` ticks after swap completion, not swap start. The old project added extra pre/post-beam holds around a separate appearance effect.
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
  - creation/conversion/special/damage/clear operations wait for involved-cell occupants and target readiness;
  - a wrapped second blast waits for the temporary wrapped settlement, its source occupant and target readiness, preserving the recorded original wrapped anchor in tests;
  - hammer activate/impact/complete follow the timing profile; bomb conversion feedback, beam and stagger follow the conversion schedule;
  - shuffle activate/move/complete is planned, and the shuffle barrier waits for all prior presentation operations except booster shuffle phase operations so reshuffle does not overlap clear/gravity work;
  - HUD waits for the latest prior operation; terminal HUD/status is not applied early;
  - local gravity depends on the destination clear release and the moving occupant's prior operation. Horizontal/vertical stripes allow early column gravity before distant clear cells finish.
- `src/presentation/timing.ts` owns every planner tail as a `PresentationTiming` field (`stripeTailSeconds`, `bombTailSeconds`, `fishHitSeconds`, `fishMissSeconds`, `shuffleActivateSeconds`, `shuffleCompleteSeconds`, `extraMovesBaseSeconds`, `extraMovesPerMoveSeconds`, and others). No renderer callback invents missing delay.

### 3. Passive player

- `src/presentation/player.ts` exports `PresentationPlayer`, `PresentationRenderer`, `RendererHandle`, `PlaybackClock` and the default GSAP clock adapter.
- `play(plan)`/`replace(plan)` schedule operations at absolute plan times, execute each operation once, and guard callbacks with a playback generation. `pause`, `resume`, `cancel` and `dispose` clean up pending schedules/handles. `onComplete(generation)` fires once at plan end after the final state is applied exactly once. Zero-duration plans complete immediately.
- The player owns playback lifecycle only; it does not import resolution/planning logic, DOM or renderer implementations. `PixiBoard` registers its active player with `page-lifecycle.ts` via `setActivePlayback({ pause, resume })`, so page suspension pauses and resumes the player without a legacy driver registry.

### 4. Passive Pixi renderer and React host

- `src/presentation/pixi-renderer.ts` implements `PixiSceneRenderer` and `mountPixiStage(container, host)`. It receives `setState`, `applyState`, `execute`, `cueSound` and exposes `inspect(): SceneSnapshot`.
- The renderer remains a passive consumer: it only mutates internal occupant/layer/HUD state and actual Pixi containers/sprites/effects when an operation executes or a state milestone is applied. `applyState` cancels active handles and rebuilds the exact final scene once. `inspect()` reads real Pixi containers/sprites, not a shadow model.
- `PixiBoard` is a passive React host. Pointer input emits occupant references only; `canSelect` checks rendered sprite state. Hints come from pure `findHint(game)` in `src/domain/hint.ts` and are passed as props from `GameScreen`. `PixiBoard` no longer imports `validateCommand`, `isTemporaryWrapped` or resolution code.
- `GameScreen` constructs `buildPresentationPlan` with `useMemo` only when the machine provides a `recording`. Reduced motion (`prefers-reduced-motion: reduce`) zeroes every timing field, producing a zero-duration plan that still consumes the recording and final-applies the state once. The win/loss overlay and final persistence are gated by `!presenting` and matching `PRESENTATION_COMPLETE`.

## Visual semantics inventory

| Visual state | Owner | Begins | Ends | Follows occupant? | Notes |
|---|---|---|---|---|---|
| Selection ring | `CellLayerArt` underlay | Selected occupant present | Selection cleared/invalid | Cell | Under sprite; never a bubble |
| Hint pulse | `CellLayerArt` underlay | 5 s idle with legal move | Activity / no move | Cell | Under sprites; disabled by reduced motion |
| Swap participation bubble | Swap operation sprite | Swap tween start | Accepted swap end or rejected return end | Occupant sprite | Only marking that uses the bubble |
| Movement | `move` operation | Destination clear release and occupant prior op | Destination reached or canceled | Occupant identity | No bubble |
| Spawn/upgrade pop | `spawn`/`creation` operation | New/upgraded sprite start; created sprite hidden until reveal | Plan duration | Occupant sprite | Creation reveal follows effect completion |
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
| HUD score/moves/status | `hud` operation | After latest prior operation | Plan end | N/A | Renderer state applies late; see HUD note |

Reduced motion uses zero timing rather than bypassing playback: all operations execute at time zero, handles are immediate, and the player still invokes completion once. Failed swap operations still reach their return end and the failure cue is scheduled at that milestone.

## Timing calibration

Reference evidence remains the Flash decompilation (`Ticks.as`, `Board.as`, `Item.as`, `ItemFactory.as`, `Fx_Mix_ColorLine.as`, `ItemView.as`, `GameView.as`) plus the visible recordings. Flash confirms tick ordering and propagation rates; the values below are project calibration, not exact modern parity.

| Stage | Timing |
|---|---|
| Domain tick (logical) | 0.10 s nominal; presentation does not drive logical ticks |
| Accepted swap | 0.14 s; rejected nudge 0.08 s, return 0.18 s |
| Move | 0.12 s |
| Converted target appearance / conversion feedback | 0.0333 s hold, feedback delay 0, `bombConversionSeconds` 0.22 s |
| Bomb beam/activation | beam 0.14 s, activation hold 0.0833 s |
| First converted activation | ~0.4299 s after swap start (~0.29 s after swap completion) |
| Converted activation stagger | 0.2667 s (8 Flash ticks), row-major over converted anchors |
| Stripe propagation | row 0.7 cells/tick, column 0.5 cells/tick at 30 ticks/s, plus 0.04 s anticipation; tail 0.28 s |
| Wrapped first blast | 0.26 s duration, 0.10 s impact |
| Wrapped second blast | 0.30 s inter-blast anticipation, 0.32 s duration, 0.11 s impact |
| Wrapped + Striped | merge 0.45 s, phase stagger 0.60 s |
| Creation / Color Bomb creation | 0.32 s / 0.42 s |
| Fish | travel 0.50 s, hit 0.45 s, miss 0.05 s |
| Hammer | anticipation 0.32 s, recovery/impact 0.26 s |
| Shuffle | activate 0.22 s, moves 0.42 s, complete 0.24 s |
| Extra Moves | 0.48 s base + 0.055 s per move |
| Hint idle | 5 s |
| Bomb tail / stripe tail | 0.40 s / 0.28 s |

## Booster presentation contract

`src/domain/presentation.ts` emits booster payloads from `submitBooster()`; `recording.ts` projects them into turns and `buildPresentationPlan` schedules them. The machine spends inventory synchronously only for an accepted booster and never waits for animation.

- **Hammer:** `hammer:activate` (target marker), `hammer:impact`, target `damage`, `hammer:complete`. Plan schedules impact/damage after anticipation and completion after recovery. Rejection while presenting returns `busy` without spending inventory.
- **Shuffle:** `shuffle:activate`, `shuffle:move` with explicit `{ occupantId, from, to }[]`, `shuffle:complete`. Moves preserve occupant identities from the recorded before/after states; the plan uses the shuffle barrier described above.
- **Extra Moves:** `extraMoves:complete` with `amount`, `movesBefore`, `movesAfter`; feedback scales base plus per-move timing.

## Audio synchronization

`src/audio/sound-events.ts` remains a pure mapping (`swapSound`, `swapFailureSound`, `effectSound`). `buildPresentationPlan` emits cue records at operation milestones; `PresentationPlayer` calls `renderer.cueSound(sound, eventId)` at the cue time; `PixiBoard` forwards it to `GameScreen`'s failure-isolated audio callback. Swap sound is at swap onset, failure sound at rejected return, conversion/beam sounds at their planned milestones, Fish at hit, wrapped at each phase, hammer at impact and boosters at their activation/complete phases. Audio failure never blocks playback completion or gameplay.

## HUD decision and limitations

- `GameScreen` still renders the authoritative `game` HUD (score, moves, objectives) immediately when a turn resolves, while the board presentation plays over the planned interval. The planner still records `hud` operations and the player applies the final HUD to renderer state at plan end; terminal overlay/status and persistence are gated on `!presenting`. Moving the DOM HUD to presentation-progress state would be a UX refinement; it is not required for correctness and is recorded here as a known decision.

## Verification and evidence

Automated verification on this branch:

- `pnpm test -- --reporter=dot`: **16 files / 184 tests passed** (includes rewritten `tests/domain/presentation-sequencing.test.ts`, `booster-presentation.test.ts` and `turn-recording.test.ts`).
- `pnpm exec vitest run --config acceptance/presentation/vitest.config.ts --reporter=dot`: **8 files / 97 tests passed**. This suite covers recording immutable projection, planner dependencies/cycles/lifetime/track exclusivity, timing profiles, scenarios, player lifecycle, architecture boundaries, negative controls (including wrapped anchor and track overlap) and a real Chromium Pixi browser test.
- `acceptance/presentation/renderer.acceptance.ts` starts a Vite server, launches headless Chrome (`CHROME_PATH` or installed Chrome), runs `browser-harness.html?auto=1&fast=1` and asserts real Pixi scene finals plus a scaled horizontal-stripe intermediate where early local column gravity moves before the distant clear starts. Latest run: **passed** (~10.4 s); harness results: `horizontal`, `bombStripe`, `wrapped12345`, `fish`, `shuffle`, `horizontal-intermediate` = PASS.
- Managed Chromium manual check of the running app: opened Level 1, performed a legal vertical swap creating a yellow match/cascade, observed moves `28 → 27`, red objective `40 → 37`, score `0 → 540`, no holes in final board, real Pixi effects/cascade. The same browser harness also verified Color Bomb+Stripe, wrapped phases, Fish and Shuffle real-scene final sprites.
- `pnpm typecheck`, `pnpm lint` and `pnpm build`: passed after the last source edit on this branch.

Remaining presentation discrepancies are tracked in [implementation-discrepancies.md](research/implementation-discrepancies.md): PACE-01 and PACE-02 are addressed by the recording/planner/player boundary; PACE-03 (Striped+Striped cross presentation), PACE-04 (failed-swap motion), MECH-01/MECH-02 and SCOPE-01 remain out of scope for this architecture refactor unless separately approved.
