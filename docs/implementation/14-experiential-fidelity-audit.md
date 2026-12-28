# Implementation Plan: Experiential fidelity audit and Wrapped Candy sequencing

## Goal

Correct the immediate Wrapped Candy two-stage explosion presentation defect without changing authoritative logical outcomes, then use the same presentation contracts to audit and correct the remaining high-priority causal presentation defects in the existing gameplay scope. The plan follows `/Users/patrickeriksson/dev/skills/ste-implementation-plans.md`.

## Current state

Audited `main`: `c4e1d0eeefb74b8167780fdd04bc47745acb244b`.

Validation baseline:

- `pnpm test`: 12 files, 144 tests passed.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm build`: passed.

### Confirmed Wrapped Candy root cause

The logical second blast is already delayed by the domain until the armed occupant is no longer in `moving` or `settling`.

The presentation defect has several source-backed causes:

1. `src/domain/execute-effects.ts` emits a wrapped special event for both activation and `resolveWrappedEffect()`, but the payload has no blast phase or occupant identity. `src/assets/pixi-effects.ts` therefore renders the same two-beat animation for both logical blasts.
2. `src/assets/pixi-effects.ts` renders the wrapped special as two shockwave beats within `0.2 s`. The first logical event already looks like two blasts, and the second logical event repeats the same visual.
3. `src/PixiBoard.tsx` `showEffect()` starts the second blast and damage effects immediately when the second logical update arrives. The first wrapped animation, gravity motion, armed sprite, and second blast can overlap.
4. `src/PixiBoard.tsx` `crushOccupant()` moves the armed occupant into the crush layer when the second damage event arrives. No armed anticipation interval separates settled armed presentation from destruction.
5. Timing constants are scattered across `src/PixiBoard.tsx`, `src/presentation/driver.ts` and `src/assets/pixi-effects.ts`.

### Reference evidence status

- King official `Creating and combining Special Candies` (`211939685`) confirms Wrapped Candy formation and basic 3x3 behavior.
- Fandom Wrapped Candy and King Community corroborate that the second blast waits for falling candies to finish.
- The target durations in the request are calibration values, not measured reference timings. No controlled frame-rate recording was captured in this pass.

## Target design

### 1. Explicit wrapped presentation contract

Modify `src/domain/execute-effects.ts` so wrapped presentation events carry:

```ts
type WrappedBlastEvent = Readonly<{
  kind: 'special'
  special: 'wrapped'
  anchor: number
  occupantId: number
  phase: 'first' | 'second'
  targetCells: readonly number[]
}>
```

- The first event is emitted when activation retains the armed occupant.
- The second event is emitted by `src/domain/delayed-effects.ts` `resolveWrappedEffect()` at the settled anchor.
- `src/domain/command-resolution.ts` emits the first event for a Wrapped + Wrapped combination whose delayed occupant was retained without entering the ordinary activation loop.
- Logical damage, gravity and delayed-effect scheduling remain unchanged.

### 2. Central presentation timing

Create `src/presentation/timing.ts` with `PresentationTiming` and `PRESENTATION_TIMING`.

- Use seconds consistently for GSAP and the presentation driver.
- Move swap, move, cascade, fish, wrapped and main effect durations into the configuration.
- Mark every value as project calibration. Do not label calibration values as measured King timings.
- Keep distance-dependent movement duration separately derived from logical row distance.

### 3. Distinct blast visuals and inter-blast anticipation

Modify `src/assets/pixi-effects.ts` `createBoardEffect()`:

- First wrapped event renders one blast pulse, target-cell flashes and sparks. It does not render a hidden second beat.
- Second wrapped event renders one larger blast pulse, arcs, target-cell flashes and sparks at the event anchor.
- Target cells come from `event.targetCells`, not a hard-coded radius-1 reconstruction in the renderer.

Modify `src/PixiBoard.tsx`:

- Accept a causal delay argument in `PresentationHost.showEffect()`.
- Add the causal delay to cascade delay and fish-impact delay before creating the board effect and crushing removed occupants.
- In `crushOccupant()`, honor the delay before destruction. If the removed sprite is an armed wrapped candy, pulse its scale during the delay so the armed state is visibly recognized before detonation.
- Use `PRESENTATION_TIMING` for swap, invalid-swap, fall, cascade and effect durations.

### 4. Sequential causal delay in the presentation driver

Modify `src/presentation/driver.ts`:

- Accept optional `PresentationTiming` in the constructor for deterministic tests.
- When a wrapped second-phase event is consumed, assign it `wrappedInterBlastAnticipation`.
- Assign the same delay to the immediately matching damage event that removes the armed occupant or includes the second blast anchor.
- Do not delay unrelated events. Independent effects continue to overlap.
- Reset pending causal delay on generation change, suspension, disposal and cancellation.

### 5. Presentation regression coverage

Add deterministic tests under `tests/domain/` (allowed test directory):

- Domain event sequence: exactly two wrapped events per activation, stable occupant ID, first anchor at activation, second anchor at the settled cell, target cells at the correct anchor.
- Intermediate gravity/refill visibility: after the first event the armed occupant remains in the snapshot and logical transport produces an intermediate board before the second event.
- Presentation driver: fake host records delays, first event receives zero causal delay, second event and matching damage receive the configured anticipation delay, unrelated damage receives no wrapped delay.

## File map

| Action | Path | Symbols | Purpose |
|---|---|---|---|
| Create | `src/presentation/timing.ts` | `PresentationTiming`, `PRESENTATION_TIMING` | Central typed timing values |
| Modify | `src/domain/execute-effects.ts` | `DamagePresentationEvent`, `executeEffects` | Wrapped first-phase identity and target cells |
| Modify | `src/domain/delayed-effects.ts` | `resolveWrappedEffect` | Wrapped second-phase identity and settled anchor |
| Modify | `src/domain/command-resolution.ts` | `acceptCommand` | First-phase event for retained combination wrapped candy |
| Modify | `src/presentation/driver.ts` | `PresentationHost.showEffect`, `PresentationDriver` | Causal delay assignment and central move duration |
| Modify | `src/assets/pixi-effects.ts` | `createBoardEffect`, `FISH_TRAVEL_DURATION` | Single blast per wrapped phase and timing configuration |
| Modify | `src/PixiBoard.tsx` | `crushOccupant`, `host.showEffect` | Delayed crush, armed anticipation pulse and timing use |
| Create | `tests/domain/presentation-sequencing.test.ts` | wrapped sequence and driver tests | Deterministic regression coverage |
| Modify | `docs/specification/rule-ledger.md` | S03 | Presentation and logical Wrapped sequence contract |
| Modify | `docs/architecture.md` | presentation timing and causal delay | Architecture contract |
| Modify | `docs/research/mechanical-evidence.md` | reference evidence | Measured versus calibration status |

## Implementation steps

1. Add `src/presentation/timing.ts` with typed calibration values.
2. Add wrapped phase, occupant identity and target cells to domain presentation events and emission sites.
3. Update `PresentationDriver` and `PresentationHost` for optional causal delay.
4. Rewrite the wrapped branch in `src/assets/pixi-effects.ts` into one distinct animation per phase.
5. Update `src/PixiBoard.tsx` crush and effect scheduling to honor causal delay and show armed anticipation.
6. Add deterministic domain and driver tests.
7. Run the four validation commands and a browser visual check.

## Edge cases and failure behavior

- Stationary wrapped candy: second anchor equals first anchor, but the second blast still has a distinct anticipation interval.
- Multi-cell, diagonal and portal falls: the second event uses the settled logical anchor and the same occupant identity.
- Multiple wrapped candies: each occupant ID owns its own phase sequence.
- Wrapped + Wrapped: the retained armed occupant receives a first-phase event while the immediate 5x5 footprint damage resolves.
- Reduced motion: events are consumed and terminal gating still runs, but animations are snapped and no timing callback decides logic.
- Suspension or generation change: pending causal presentation state is cleared and sprites reconcile to the authoritative snapshot.

## Validation

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Browser visual check: run the game, trigger deterministic Wrapped Candy and special-activation scenarios, and confirm two visually separate explosions with a visible armed intermediate state. Capture screenshots where practical.

## Open questions

- Reference footage frame timings for first blast, intermediate gravity and second blast are not captured.
- Exact modern Fish target-priority presentation and Color Bomb conversion-to-activation highlighting remain unresolved pending controlled observation.

## Feature classification (initial audit pass)

| Feature | Classification | Current behavior | Reference evidence | Source | Correction / status | Remaining uncertainty |
|---|---|---|---|---|---|---|
| Wrapped first/second blast logical timing | Implemented and verified | Second blast waits for `moving ∪ settling` and uses settled anchor | Fandom/King Community corroborated; no controlled frame recording | `src/domain/delayed-effects.ts`, `src/domain/execute-effects.ts` | Phase and occupant identity added to presentation events; regression tests cover stationary, falls, diagonal, portal and multiple wrapped candies | Exact reference frame timing unmeasured |
| Wrapped visual inter-blast sequence | Presentation defect; corrected | First event already rendered a two-beat animation and second event overlapped with no anticipation | Request calibration only | `src/assets/pixi-effects.ts`, `src/PixiBoard.tsx`, `src/presentation/driver.ts` | First phase renders one pulse, second phase waits `wrappedInterBlastAnticipationSeconds`, armed sprite pulses before crush; tests and Chromium screenshots verified | Calibration duration not measured |
| Stripe visual footprint and licorice stop | Presentation defect; corrected | Beam always spanned the board and flashed every cell on the line, even beyond licorice | Official blockers page: licorice stops blasts | `src/assets/pixi-effects.ts`, `src/PixiBoard.tsx`, `src/domain/execute-effects.ts` | Stripe event carries domain `targetCells`; renderer draws only arms to those cells; damage crush staggers by distance | Exact reference beam shape and timing unmeasured |
| Downstream special causal order | Presentation defect; corrected for stripe-triggered effects | Downstream special events started at cascade stagger before the stripe visually reached their anchor | Request causal requirement; recording not captured | `src/domain/execute-effects.ts`, `src/presentation/driver.ts` | Presentation `cause` metadata delays stripe-triggered specials by propagation distance; regression test added | Other cause types still use ordering/stagger |
| Color Bomb conversion before activation | Presentation defect; corrected | Converted candies previously activated in the same update without a conversion visual; Color Bomb combination branches also omitted the initial bomb event | Fandom Color Bomb corroborated | `src/domain/command-resolution.ts`, `src/domain/execute-effects.ts`, `src/assets/pixi-effects.ts`, `src/presentation/driver.ts` | Combination branches emit the bomb event and per-cell conversion events before activation. Converted sprites pop as their new special, beams arrive first, then activation and target removal start after `bombConversionSeconds`. Tests and Chromium frames verified | Platform-dependent converted-special activation remains unresolved |
| Fish impact sequencing | Implemented but unverified presentation | Fish travel delays target crush by `FISH_TRAVEL_DURATION`; retarget/cancellation behavior across moving targets not fully audited | Official Fish activation documented; target priorities provisional | `src/domain/execute-effects.ts`, `src/PixiBoard.tsx` | Existing travel/impact delay retained; deeper audit pending | Target priority and retarget presentation unverified |
| Premature terminal presentation | Implemented and verified domain gate | Domain waits for queue, movers and deferred matches; overlay waits for driver operations/effects | Architectural invariant | `src/domain/gameplay-rules.ts`, `src/domain/resolution.ts`, `src/presentation/driver.ts` | Existing tests and architecture retained | No new terminal defect confirmed |
| Continuous multi-cell gravity | Incomplete presentation | One-cell logical transport steps animate separately with easing restart per step | Request P1; no frame-rate measurement | `src/PixiBoard.tsx`, `src/presentation/driver.ts` | Pending P1 design for joined trajectories | Exact reference acceleration unmeasured |

### Implemented-scope completeness matrix

| Area | Logical support | Presentation status | Evidence / tests | Gap or next action |
|---|---|---|---|---|
| Normal matches, cascades, special formation | Implemented: runs, squares, creation anchors, protected creations, bounded resolution | Anchored creation burst and reveal before activation implemented in follow-up pass 4 | Domain/presentation sequencing tests and Chromium captures | Special-creation transition verified; cascade feedback remains P1 |
| Striped Candy | Implemented: line clearing, orientation, combination table; stripe footprint bounded by licorice | Beam, target flashes, distance-staggered impacts and downstream cause delay corrected | Rule ledger S02/S06; `presentation-sequencing.test.ts`; stripe visual evidence | Exact reference beam shape/timing unmeasured |
| Wrapped Candy | Implemented: 3x3 twice, in-flight wait, settled second anchor, stable occupant ID | Distinct phases, armed intermediate pulse, anticipation delay before second blast and crush corrected | `wrapped-timing.test.ts`, `presentation-sequencing.test.ts`; wrapped visual evidence | Reference frame timing unmeasured |
| Color Bomb | Implemented: color clear, same-color conversion, alternating stripes, 15-pair combinations | Bomb beams, conversion morph, then converted activation/removal corrected | `combinations.test.ts`, `presentation-sequencing.test.ts`; Color Bomb visual evidence | Converted-special activation platform variance unresolved |
| Fish | Implemented provisional targeting (objectives → blockers → normal), seeded ties, retargeting; combinations provisional | Fish target damage now receives driver causal delay equal to fish travel time; terminal presentation waits for fish and target effects to finish; moving-target and retarget visual audit pending | `presentation-sequencing.test.ts`; official Fish help only | P1 target/retarget visual audit; modern Fish pair matrix unresolved |
| Blockers and overlays | Implemented jelly, frosting layers, chocolate spread causality, licorice movement/blast stop and overlay absorption | Generic damage/blocker feedback; blocker-specific feedback pending | Rule ledger B01/B02; domain tests; official blocker evidence | P1 blocker-specific feedback; Marmalade/Crystal/Sugar coats unsupported |
| Gravity, portals and transport | Implemented DAG transport, vertical supply, bounded diagonal fallback, explicit portals, reservations | Multi-cell logical steps animate per transport tick; continuous multi-cell trajectory pending | Transport domain tests; architecture contract | P1 continuous trajectory presentation without domain timing dependence |
| Objectives, score, moves and terminal | Implemented collect-color objectives, stars, move budget, win-before-loss, pending-work terminal gate | HUD counters and terminal gating implemented; objective collection feedback pending | Domain and machine tests | P1 objective collection animation; broader objective types in backlog |
| Boosters and inventory | Implemented booster inventory, attempt consumption and receipts for existing boosters | Booster UI present; completeness audit pending | Campaign/progress tests | P1 booster completeness and state/error audit |
| Audio mapping and lifecycle | Implemented sound-event mapping and AudioManager lifecycle | Special/match cue mapping exists; same-batch dedup and conversion cue audit pending | `src/audio/sound-events.ts`, lifecycle docs | P1 audio sync/dedup audit; conversion cue currently silent |
| Editor, schema and runtime consistency | Implemented typed editor, Zod import validation, playtest/headless sharing, unsupported-field rejection | Editor UI and difficulty diagnostics present | Editor tests and docs 05/10 | P2 horizontal slices for backlog mechanics; keep runtime/editor schemas aligned |
| PWA, input and lifecycle | Implemented pointer intent, input gating, resume, service worker, offline shell | Reduced-motion and page-hide pause behavior implemented | Existing lifecycle/PWA tests and architecture docs | No open P0 defect identified |

## Outcome (this pass)

- Added `src/presentation/timing.ts` with typed calibration durations and distance helpers.
- Added wrapped `phase`, `occupantId` and `targetCells` to domain presentation events, including Wrapped + Wrapped retained-occupant first phase.
- Added causal source metadata to effect presentation events and stripe target footprints bounded by licorice.
- Updated `PresentationDriver` to pass causal delays for wrapped second blast/matching damage and stripe-triggered downstream specials.
- Updated `PixiBoard` and `pixi-effects` for single burst per wrapped phase, armed pulse during anticipation, delayed crush, stripe arms bounded to actual targets and distance-staggered impacts.
- Added `tests/domain/presentation-sequencing.test.ts`.
- `pnpm test`: 13 files, 151 tests passed. `pnpm typecheck`, `pnpm lint` and `pnpm build` passed.
- Chromium visual check: deterministic seeded wrapped scenario captured first blast, armed intermediate sprite, and later second blast at the same anchor. Deterministic stripe scenario showed the footprint stopping at licorice with a wrapped candy beyond licorice not being hit by the stripe event. Deterministic Color Bomb + Striped scenario showed bomb beams and converted-special visuals before activation blasts, with no browser errors.
- Next priorities: Fish target/retarget presentation audit, continuous multi-cell gravity, special creation transition, cascade feedback, blocker-specific feedback, objective collection animation, audio mapping audit, booster/schema/editor completeness, and unsupported-mechanics backlog.

## Evidence inventory

| Evidence | Source / location | Used for | Limitation |
|---|---|---|---|
| King official "Creating and combining Special Candies" (article 211939685) | `docs/research/mechanical-evidence.md` | Wrapped formation, 3x3 behavior, Color Bomb conversion/combinations | No frame timing or conversion sequencing detail |
| Fandom Wrapped Candy / King Community | `docs/research/mechanical-evidence.md` | Second wrapped blast waits for falling candies | No controlled frame-rate measurement |
| King official blockers page (article 360000754717) | `docs/research/mechanical-evidence.md` | Licorice stops blasts and movement | Exact beam timing not documented |
| Fandom Colour Bomb | `docs/research/mechanical-evidence.md` | Same-color conversion, converted-special activation uncertainty | Platform-dependent behavior unresolved |
| King official Fish help (25385670407709) | `docs/research/mechanical-evidence.md` | Fish formation and activation concept | Target priority and modern combinations not documented |
| "NEW Striped + Wrapped Candy Combo Animation! - Old vs New Comparison" (King Community channel, YouTube `4ea9s8DbBqs`, 2023-08-24, 30 fps), "Striped and Wrapped" (Candy Crush Saga Official, `RSBGH2-pyJ0`, 2013-11-22), King Community discussions 414875/415382/417003, and third-party clips `utDzDlIbDYE`, `OM98OM0adwM`, `dSfiVKw9mBA`, `G4KxwX2yb0w` | `docs/research/mechanical-evidence.md` | Classic/reverted wrapped+striped: giant merge + single pass of three rows/three columns, sequential orientation phases (order follows striped partner); 2023 test made blasts simultaneous and was reverted | King-published community/official clips support classic structure; third-party clips corroboration only; not engine timing |
| Historical "Wrapped fish" (Candy Crush Saga Official, YouTube `lI-UIbYeRHo`, 2014-02-07); current King Community Fish rework announcement (`discussion/494375`) and Fandom Jelly Fish combinations | `docs/research/mechanical-evidence.md` | 2014 clip shows target conversion before detonation; 2025 current Fish rework changes Fish+Wrapped to a single fish that applies a 5×5 blast at its target without conversion | King-published old-client clip historical; current 2025 behavior implemented in pass 9 |
| "Candy crush saga//Colour bomb and stripped candy combo" (Candy Khiladi, YouTube `yCT_kjS_Tck`, 2022-02-10, 30 fps) | `docs/research/mechanical-evidence.md` | Color Bomb + Striped impact behavior and pacing: lightning burst ~18.8 s, beam/clear waves with visible debris through ~21.8 s, refill ~22.0 s | Community gameplay recording; qualitative impact and approximate durations |
| "A Sweet Throwback to Level 1" (Candy Crush Saga Official, YouTube `cC3EvwKsFvM`, 2017-06-21, 30 fps) | `docs/research/mechanical-evidence.md` | Normal match flash/glow and particles around matched candies before refill (~12.8–13.2 s); also source of the one-off recreated verification board | Official but older 2017 client; not modern exact timing |
| "Candy Crush Saga Gameplay 4k 60fps" (Abhi Game Khelo, YouTube `B-47Lh8ylvs`, 2025-06-11, 60 fps) and package notes in `docs/research/animation-resources.md` | `docs/research/mechanical-evidence.md` | Matched candies pale, special appears at anchor with creation burst, refill settles around it; creation particle envelopes up to 1.1 s, Color Bomb creation timeline 1.417 s (~46.8–48.2 s) | **Third-party upload, not King-published**; single public recording plus static resource metadata; qualitative anchor/visibility only |
| Recreated original Level 1 verification board | One-off manual check; not committed | 8×8 reduction of the official 2017 opening board (6 colors, corners adapted to campaign mask); vertical purple 4-match created a horizontal stripe with anchored burst | Manual verification only; no parity fixture |
| "Candy Crush Saga Android Gameplay #14" (DroidCheat, YouTube `d5Rf0An-jEg`, 2014-11-30, 30 fps) | `docs/research/mechanical-evidence.md` | Special activation bright white burst/popups; candies clear inside the flash | Older Android recording; qualitative impact only |
| "Candy Crush Saga (2024) 1 to 21, Gameplay." (Gaming Tech By RCS, YouTube `G0HZi1xx_4s`, uploaded 2025-12-08, 30 fps) | `docs/research/mechanical-evidence.md` | Recent match/activation white flash, sparkles, then clear/refill | Single vertical community recording; qualitative timing |
| Current source and tests | `src/domain/**`, `src/presentation/**`, `src/assets/pixi-effects.ts`, `tests/domain/**` | Root cause and regression coverage | Project behavior, not reference parity proof |
| Chromium visual captures | `docs/evidence/experiential-fidelity/` | Presentation sequence checks | Single seeded scenarios; no reference video overlay |

## Discrepancy report

| ID | Feature | Previous behavior | Reference / requested behavior | Status |
|---|---|---|---|---|
| D01 | Wrapped first/second blast | One logical phase already looked like two beats; second logical event repeated it and overlapped gravity | One visible blast per phase, armed intermediate state, settled anchor for second blast | Corrected in `e84b52df9a`/predecessor; calibrated timing, no measured reference |
| D02 | Wrapped second destruction timing | Armed candy was crushed immediately when second logical damage arrived | Removed occupant remains visibly armed through anticipation before destruction | Corrected via driver/damage delay |
| D03 | Stripe beam extent | Beam visual spanned board and flashed cells beyond licorice | Footprint stops at licorice and matches domain target cells | Corrected; domain target cells now carried in presentation |
| D04 | Stripe downstream special order | Downstream special started before stripe visually reached its anchor | Downstream special waits for propagation distance | Corrected for stripe causes; other causal chains still pending |
| D05 | Color Bomb combination presentation | Combination branch omitted initial bomb event; conversion and activation collapsed into one update | Bomb beams, visible conversion morph, then activation/removal | Corrected; deterministic and visual checks added |
| D06 | Fish impact presentation | Target crush used a host-only delay while driver effect timing and terminal gating did not wait for target impact | Fish travel should visibly reach target before impact; destroyed target should retarget | Driver causal delay and terminal gate regression added; moving-target/retarget visual audit remains P1 |
| D07 | Continuous multi-cell gravity | Per-cell transport steps restart easing individually | Continuous trajectory across logical steps; no timing dependency in domain | Open P1 |
| D08 | Audio batch deduplication | Same sound deduplicated per presentation log batch | Distinct causal events should remain audibly distinguishable where appropriate | Open P1; conversion currently intentionally silent |
| D09 | Unsupported mechanics | Not implemented | Must not be represented as parity | Documented in [unsupported-mechanics-backlog](../research/unsupported-mechanics-backlog.md) |
| D10 | Normal match crush visibility | Match effects started during the swap; the crushed sprite later alpha-faded into falling candies, producing a muddy ghost instead of a readable crush | Reference normal matches flash bright white and burst into particles/debris before/while cells clear | Corrected: accepted swaps finish first; opaque candy pulses 1.2× then collapses with spin over 0.10 + 0.24 s, triggers a white flash and 4–8 colored shard fragments (0.34 s); refill sprites and falls are held hidden/paused until all crushed sprites are gone, with cascades queued behind the hold; regression tests assert swap delay |
| D11 | Bomb impact | Color Bomb + Color Bomb rendered no target beams/flashes; bomb target candies lacked a distinct impact reaction | Reference Color Bomb + Striped shows beams striking targeted candies with visible fragments | Corrected: target beams/flashes render for all bomb target sets; bomb damage gets a 1.35× pulse and colored shards after beam delay; refill is held until every target crush finishes; Chromium frames show beams, shrunken purple targets, then empty cleared cells with shards before refill and whole-board shrink/debris |
| D12 | Special creation clarity and activation order | Match-created specials had no presentation event; the new special was hidden or popped in after the clear without a dedicated anchor burst, and a fast cascade could activate/remove a striped candy before it visibly spawned | Reference creation shows matched candies clearing, the special appearing at the anchor with a bright creation burst, and refill settling around it before any cascade reacts | Corrected: domain emits `creation` events; driver reveals the special at the swap/match-clear delay (follow-up pass 5 removed the extra crush-collapse wait), renders a dedicated burst (stronger gold/colored burst for Color Bombs), and delays cascade activation/removal until the creation burst completes; regression tests and Chromium captures added |

## Timing analysis

All values are project calibration in `src/presentation/timing.ts`, not measured King timings.

| Presentation step | Value | Used by |
|---|---|---|
| Move / swap step | 0.16 / 0.18 s | `moveDurationForSteps`, driver movement and swap; accepted swap delays same-command effects by `swapSeconds` |
| Crush windup / collapse / debris | 0.10 / 0.24 / 0.34 s | opaque candy pop, white flash and colored shatter debris after swap/beam/blast delay |
| Cascade stagger / max delay | 0.26 / 1.6 s | multi-event combination wave pacing |
| Wrapped first blast | 0.30 s | wrapped first phase visual |
| Wrapped inter-blast anticipation | 0.34 s | second wrapped event and matching damage delay |
| Wrapped second blast | 0.38 s | wrapped second phase visual |
| Wrapped + Striped merge / phase stagger | 0.50 s / 0.42 s | giant merged candy reveal; sequential 3-row/3-column beam phases ordered by striped partner, with distance-staggered impacts |
| Stripe anticipation / full-line travel | 0.10 s / 0.48 s | stripe event beams; distance-staggered downstream delay |
| Bomb anticipation / beam | 0.06 s / 0.34 s | Color Bomb beams; target sprites convert at swap completion and converted activation waits for beam + conversion timing |
| Color Bomb conversion | 0.28 s | converted-special flash/ring interval; resident sprite becomes and stays transformed special art |
| Converted activation stagger | 0.16 s | row-major converted-special activation pacing |
| Fish travel | 0.62 s | target impact and crush delay |
| Special creation (stripe/wrapped/fish) / Color Bomb creation | 0.42 / 0.62 s | anchored creation burst; reveal starts with swap/match clear (reference ~0.17–0.20 s after swap motion) and burst completion gates activation |
| Damage / blocker / objective / reshuffle / completion | 0.55 / 0.28 / 0.32 / 0.42 / 0.44 s | effect and UI transitions |

Reference observation (corrected in follow-up pass 7): frame-by-frame review shows the classic/reverted striped+wrapped combo is a single pass — giant merged candy, burst, three row beams and three column beams clearing three rows and three columns once, with the two orientations sequential in striped-partner order. The 2023 King test made the blasts simultaneous; discussion 414875 confirms that test change and discussions 415382/417003 report the old sequential combo returned. The 18.9–19.9 s action in the comparison clip is a separate cascade/action, not a second combo phase; earlier pass notes describing a 3.4 s two-phase combo were incorrect.

## Prioritized plan

| Priority | Work | Status |
|---|---|---|
| P0 | Wrapped two-stage visual sequencing, armed intermediate state, settled anchor, causal delay | Done and verified |
| P0 | Stripe target footprint, licorice stop and downstream causal order | Done and verified |
| P0 | Color Bomb conversion visibility and ordering before activation | Done and verified |
| P1 | Fish moving-target/retarget presentation and blocker/objective impact audit | Pending |
| P1 | Continuous multi-cell gravity | Pending |
| P1 | Special-creation transition: anchored burst, visible spawn before activation | Done and verified |
| P1 | Cascade progression, blocker-specific and objective-collection feedback | Pending |
| P1 | Audio event mapping/sync audit, including same-batch cue dedup | Pending |
| P1 | Booster completeness and schema/editor/runtime consistency audit | Pending |
| P2 | Level-feature support expansion from the backlog, one horizontal slice at a time | Backlog documented |

## Visual scenarios and evidence

| Scenario | Seeded setup | Captured evidence | Observed result |
|---|---|---|---|
| Wrapped stationary blast | Purple wrapped at bottom row; swap to activate | `docs/evidence/experiential-fidelity/wrapped-first-blast.png`, `wrapped-armed-intermediate.png`, `wrapped-second-blast.png` | First burst, armed sprite visible during intermediate interval, later second blast at same anchor |
| Horizontal stripe + licorice | Licorice column adjacent to purple candies and wrapped beyond | `stripe-beam-with-licorice.png`, `stripe-impact.png` | Beam footprint bounded before licorice; wrapped beyond licorice not hit by stripe visual |
| Color Bomb + Striped | Purple bomb swapped with purple horizontal stripe on bottom row | `color-bomb-conversion.png`, `color-bomb-activation.png` | Bomb beam phase, converted-special visual phase, then activation beams/blasts; no browser errors |
| Color Bomb creation | Five red candies in a row after swapping a red down into the gap | `special-creation-bomb.png` | Matched candies clear, Color Bomb appears at the anchor with a bright gold/white burst and colored bits, then refill settles around it |
| Striped creation then cascade activation | Horizontal four-match creates a vertical stripe; refill forces a row match using that new stripe | `special-creation-stripe.png` | Stripe spawns at the anchor with a creation ring and stays visible for several frames before its vertical activation beam begins |
| Recreated original Level 1 board | 8×8 reduction of official 2017 opening board (6 colors, corners adapted); swap creates a vertical purple four-match | `original-board-special-creation.png` | Original-style dense board produces the striped special at the match anchor with a visible creation burst; manual check only |

Pre-fix frames were not captured. Before/after evidence for the presentation defect is source-level (described in the root-cause section) plus the new deterministic captures.

## Validation results

After the final code edits:

- `pnpm test`: 13 files, 157 tests passed.
- `pnpm typecheck`: passed.
- `pnpm lint`: passed with zero warnings.
- `pnpm build`: passed; existing chunk-size advisory only.
- Chromium visual scenarios above ran with no page errors.
- Mobile 390x844 Chromium check: `.game-screen` is fixed to the dynamic viewport, `html.game-active` locks page overflow, document scrollHeight equals innerHeight, wheel scroll leaves `scrollY = 0`, and the victory panel fits with `scrollHeight = clientHeight = 367` (no internal scroll).
- Normal match board-frame capture shows swap completion, matched-candy windup/impact highlight, then collapse/refill. Color Bomb + regular capture shows target beams, glowing purple targets, impact sparkles at impact delay, then removal.
- Follow-up special-creation checks: seeded five-match shows a clear anchored Color Bomb creation burst; seeded four-match + cascade shows the striped special spawn with its burst and remain visible before activation; the recreated original Level 1 board shows anchored striped creation with no page errors.
- Final checks after follow-up edits: `pnpm test` 13 files / 157 tests passed, `pnpm typecheck` passed, `pnpm lint` passed with zero warnings, `pnpm build` passed.
- 60 fps frame-by-frame reference comparison (follow-up pass 5): fixed app Color Bomb reveal at ~0.22 s after swap motion, cascade stripe activation ~0.42 s after reveal, and Color Bomb + Striped/Striped + Wrapped combos no longer add a 1.6 s generic cascade-stagger prefix; capture sets used `/tmp/fps2-bomb-create`, `/tmp/fps2-stripe-create`, `/tmp/fps2-bomb-stripe`, `/tmp/fps2-stripe-wrapped`.

## Follow-up pass: mobile scroll lock, combo pacing and performance

### Mobile scroll

- `GameScreen` adds `game-active` to `<html>` while mounted; CSS locks `html`/`body`/`#root` overflow and overscroll behavior. `.game-screen` is fixed to the dynamic viewport with safe-area padding and `.victory` uses `overscroll-behavior: contain`.
- Compact `@media (max-height: 900px)` victory sizing makes the completion panel fit inside the board shell at phone sizes instead of overflowing and creating an internal scroll region.
- Verified in Chromium at 390x844 after winning level 1: `scrollY` remains 0 after wheel input, document height equals viewport height, and the victory modal has no scroll overflow.

### Combination pacing

- Slowed calibration values for stripe, wrapped, bomb/conversion, fish and multi-event waves (see timing table above).
- Added row-major conversion and activation stagger for Color Bomb combinations in `PresentationDriver`; converted specials morph and activate in deterministic order rather than all at once.
- Calibrated against the public King Community striped+wrapped old/new comparison video; text documentation confirms the blast presentation change. Exact per-frame timings remain recording-derived estimates, not engine timings.

### Performance investigation and fixes

Source causes of lag under combos:

1. Every GSAP timeline called `app.render()` directly in `onUpdate`; overlapping combo timelines could render the Pixi canvas multiple times per animation tick.
2. Each damage effect created up to 12 cells × 4 sprites (ring, sparkle, 2 fragments) plus per-cell ring/sparkle/fragment tweens; Color Bomb conversions could create many special and damage events in one batch, producing hundreds of simultaneous sprites/tweens.
3. Compact/mobile devices used the same decorative counts as desktop.

Fixes:

- Coalesced all animation updates through one microtask-scheduled `scheduleRender()` per tick in `PixiBoard`; direct reconciles still render once.
- Added compact effect budget on mobile/low-core devices: 7 damage cells, 1 fragment for first 4 cells, sparkles every second cell, 12 bomb-target visuals, 2 fish bubbles; desktop retains fuller decoration.
- Added row-major conversion/activation stagger so converted-special effects spread across time.
- Measured stress scenario (Color Bomb + Striped with 10 converted specials, 390x844 Chromium):
  - Before: 139 frames over 2.2 s, max frame 183.4 ms, 2 frames >33 ms, 1 long task totaling 202 ms.
  - After: 188 frames over 3.0 s, avg 16.7 ms, p95 16.8 ms, max 33.4 ms, 0 frames >50 ms, 0 long tasks.
- Striped + wrapped seeded combo after fixes: 0 long tasks, max frame 33.3 ms, no browser errors.

## Follow-up pass: bomb impacts, crushing animation and stronger references

### Additional reference evidence

- **Candy Khiladi, "Candy crush saga//Colour bomb and stripped candy combo"** (`https://www.youtube.com/watch?v=yCT_kjS_Tck`, uploaded 2022-02-10, 30 fps): sampled frames 18.2–22.0 s. Lightning burst begins around 18.8 s; beam/clear waves with visible candy fragments/debris continue through ~21.8 s; refill completes around 22.0 s. Targeted candies visibly react to the beams before disappearing; they do not simply blink out.
- **Candy Crush Saga Official, "A Sweet Throwback to Level 1"** (`https://www.youtube.com/watch?v=cC3EvwKsFvM`, uploaded 2017-06-21, 30 fps): sampled frames 12.5–13.6 s. A normal match shows a bright glow/flash and particles on matched candies for ~0.3–0.4 s before cleared cells fall/refill. This is an older official client, so it supports qualitative impact visibility rather than modern exact timing.
- Existing **King Community striped + wrapped old/new comparison** (`4ea9s8DbBqs`), **Candy Crush Saga Official "Striped and Wrapped"** (`RSBGH2-pyJ0`, 2013), King Community discussions `414875`/`415382`/`417003`, and third-party gameplay clips (`dSfiVKw9mBA`, `OM98OM0adwM`) are the calibration basis for the single-pass sequential merge/blast structure; the 2023 simultaneous test is documented as reverted.

### Root causes of the missing crush animation

1. Effects were presented immediately in the same update as an accepted swap, so matched sprites crushed while the swap was still in progress.
2. The crush scale tween collapsed over only 0.055 + 0.18 s with `back.in`/accelerating easing, leaving the candy visually intact until it almost instantly vanished.
3. The first attempt to defer crush used `gsap.killTweensOf(container)` inside the same timeline that owned the crush tweens, which could kill the collapse tweens and leave the candy stuck or skip the animation.

### Fixes

- `PresentationDriver` records an accepted-swap base delay (`swapSeconds = 0.18 s`) for all effects emitted in that update, and allows a swap operation to finish when its swapped occupants are removed by the resulting match.
- `PresentationDriver` tracks activation delays per special anchor and propagates them to child damage: wrapped first-blast damage waits for the blast impact (`wrappedFirstBlastSeconds × 0.4`), bomb damage waits for beam arrival, stripe damage inherits upstream activation delay, and wrapped second-blast damage waits `anticipation + secondBlast × 0.35`.
- `PixiBoard` crush animation waits in a separate wait timeline, then starts a new crush timeline that kills prior swap/pulse tweens, resets transforms, winds up and collapses into debris (final tuning: 0.10 s windup, 0.24 s opaque collapse with rotation, 0.34 s flash/colored shard debris). Bomb impacts use 1.35× scale; wrapped impacts use 1.22×.
- Bomb presentation now renders target beams, flashes and rings for every bomb target set, including whole-board Color Bomb + Color Bomb (previously skipped when `targetColor` was absent).
- Regression tests added for accepted-swap effect delay, wrapped/bomb impact delays and wrapped second-blast impact delay.
- Browser verification: seeded normal match shows matched candies flashing/pulsing before collapsing/refilling; seeded Color Bomb + regular candy shows lightning beams, glowing purple targets and impact sparkles before target candies crush. Evidence frames: `docs/evidence/experiential-fidelity/crush-impact.png`, `bomb-impact-beams.png`, `bomb-impact-crush.png`, `bomb-bomb-impact.png`.

## Follow-up pass 2: reference-style burst crushing

Frame-sampling additional public recordings changed the diagnosis. The official 2017 match (`cC3EvwKsFvM`), DroidCheat's Android gameplay (`d5Rf0An-jEg`, 29.8–31.5 s), and Gaming Tech By RCS's recent gameplay (`G0HZi1xx_4s`, 13.0–15.5 s) all show cleared candies **flashing bright white and clearing into particles/debris**, not slowly fading with reduced alpha. The previous 0.32 s alpha fade caused matched candies to blend into falling refill candies, producing a brown/ghost blob that read as no crushing animation, especially on a phone. The crush sprite now stays opaque, pops outward, collapses with rotation, and leaves a white flash and colored candy shards that travel into the refill area while the old sprite is gone. The final timing is 0.10 s windup, 0.24 s opaque collapse with `power1.in`, and 0.34 s flash/shard debris; compact layouts emit four shards per candy, desktop emits six (eight for bomb impacts). Evidence frames were refreshed from the final code, including `crush-impact.png`, `bomb-impact-beams.png`, `bomb-impact-crush.png`, and `bomb-bomb-impact.png`.

## Follow-up pass 3: refill must wait for crushed sprites

The reference samples do not place replacement candies in cleared cells while the old candy is still being cleared: the clear flash/pop finishes, cells are empty, and then falling/refill begins. `PixiBoard` now holds refill during crushes:

- New sprites created while any crush block is active are hidden and revealed with their spawn/fall only after the last crushed sprite is destroyed.
- Existing movement animations into cleared cells are created paused and resumed by `releaseCrushHold()`; no faller moves into a cleared cell early.
- Cascade damage that targets still-hidden candies queues its crush behind current crushes instead of revealing and crushing during the hold.
- Reduced-motion, suspend/resume and unmount paths clear crush blocks, queued crushes and held movements so no sprite remains hidden.
- Chromium traces: normal match shows matched reds shrinking, then empty cleared cells with red shards, then refill; Color Bomb + regular shows shrunken purple targets, then empty cleared target cells, then refill; Color Bomb + Color Bomb shows the entire old board shrinking/bursting with no replacement candy until the crush pass ends.

## Follow-up pass 4: special creation visibility and activation order

### Root cause

Match resolution placed a new special at its anchor but emitted no presentation event for the creation. The host only noticed the new occupant during snapshot reconciliation, so the special either appeared late with the generic spawn pop after the refill hold or stayed hidden while a fast next-wave cascade hit it. Because domain ticks advance every 140 ms independently of presentation, a newly created striped candy could be activated by a follow-up cascade in a later update before its sprite had ever been revealed; `crushOccupant` then moved the hidden sprite to the crush layer and played its destruction without a visible spawn.

### Fixes

- `src/domain/execute-effects.ts`, `match-resolution.ts`, `presentation.ts`: added a `creation` presentation event (`anchor`, new `occupantId`, `color`, `special`) emitted after the clearing damage when a match-created special is placed. Stripe/bomb/fish activation events also carry the activating `occupantId` so presentation can associate them with a creation.
- `src/presentation/driver.ts`: creation effects are initially scheduled after the accepted swap and anchored crush (`swapSeconds + crushWindupSeconds + crushCollapseSeconds`); follow-up pass 5 shortened this to the swap/match-clear delay after frame-by-frame reference comparison. The driver tracks each created occupant's ready time (`creationDelay + specialCreationSeconds` or `bombCreationSeconds`); any later activation or damage of that occupant waits for the remaining creation time. The clock is injectable for deterministic tests.
- `src/PixiBoard.tsx`: new specials are created hidden and revealed by a scheduled timeline at the creation effect delay with a stronger special spawn pop; the reveal remains valid if the special falls in the same transport tick. Pending reveals are cleaned up safely on motion change, snapshot removal, snap, unmount and crush.
- `src/assets/pixi-effects.ts`: added an anchored creation effect: white core flash, expanding shockwave ring, tinted sparkle burst and, for Color Bombs, multicolored candy bits plus stronger/longer timing (`specialCreationSeconds = 0.42 s`, `bombCreationSeconds = 0.62 s`).
- Regression tests in `tests/domain/presentation-sequencing.test.ts` assert the emitted creation event for four- and five-matches and that activation/damage of a freshly created special waits until its creation finishes.

### Verification

- Color Bomb creation (seeded five-match): matched candies clear, then the Color Bomb appears at the swapped anchor with a gold/white burst and colored bits; refill settles around it (`special-creation-bomb.png`).
- Striped creation + forced cascade activation: the striped candy spawns at the match anchor with a creation ring, remains visible for several frames, then its vertical activation beam starts; it is not consumed before spawning (`special-creation-stripe.png`).
- Recreated original Level 1 board: a one-off 8×8 reduction of the official 2017 opening frame (6-color mix, corners adapted to the campaign mask, not committed as a level) was loaded into a saved attempt. Swapping to form a vertical purple four-match produced the horizontal striped special at the match anchor with the creation burst (`original-board-special-creation.png`). No page errors.
- Final checks: `pnpm test` 13 files / 157 tests passed; `pnpm typecheck` passed; `pnpm lint` passed; `pnpm build` passed.

## Follow-up pass 5: 60 fps reference pacing, chained boosters and combined boosters

### Frame-by-frame reference measurements

- **Color Bomb creation (`B-47Lh8ylvs`, 60 fps, 46.8–48.02 s):** first swap/selection motion 46.850 s; matched row pale/ghosted 46.967 s; Color Bomb visible at anchor 47.017 s (solid 47.050 s, +0.167–0.20 s from motion start); creation flash 47.067 s; burst peak 47.233–47.267 s; refill/particles through ~47.85 s; settled 48.017 s (~1.17 s total). The special appears while the matched candies are still clearing, not after crush collapse.
- **Wrapped creation (`B-47Lh8ylvs`, 60 fps, 49.5–50.10 s):** swap 49.50–49.60 s; ghost 49.633 s; creation flash 49.683–49.70 s (+0.18–0.20 s from swap start); settled ~50.10 s (~0.60 s total).
- **Color Bomb + Striped (`ref-cb-stripe`, 30 fps, 18.6–22.0 s):** lightning onset 18.700–18.733 s; peak white 18.867–18.900 s; overlapping converted-stripe beam waves 18.93–20.60 s; refill/cleanup to ~21.9–22.0 s (~3.2 s total). There is no idle prefix before conversion/activation waves; cadence is ~0.1–0.2 s.
- **Striped + Wrapped (`ref-striped-wrapped`, 30 fps; 2013–2022 clips):** old 9.6–12.3 s: giant blue/white merge 9.7–9.9 s, burst 10.0 s, three horizontal row beams 10.1–10.6 s, three vertical column beams 10.7–11.2 s, settle ~11.4 s, later cascade 12.0 s. 2023 test 16.6–18.3 s: adjacent orange striped+wrapped merge into giant orange wrapped 16.7–16.9 s, burst 17.0 s, simultaneous three-column + three-row bands 17.1–17.5 s, refill/settle 17.6–18.2 s. The 18.9–19.9 s action is a separate cascade/action, not a second combo phase. 2022 `dSfiVKw9mBA`: giant merge 8.53–9.33 s, burst 9.33 s, vertical columns 9.73–10.4 s, horizontal rows 10.47–10.8 s, refill 10.8–11.3 s.
- **Chained boosters (`7NMXDtCgv0Y` YouTube Short, 30 fps, 5.0–8.0 s):** chain starts 5.933 s; burst/cascade peaks at 5.967, 6.167, 6.333, 6.633, 6.933, 7.133 and 7.400 s (~0.17–0.30 s apart), overlapping to ~8.0 s; next cascade at 8.70 s.

### Fixes from the comparison

1. **Creation reveal timing:** `PresentationDriver` now uses the swap/match-clear delay (`updateBaseDelay`) for `creation` instead of adding `crushWindupSeconds + crushCollapseSeconds`. Reference reveal is ~0.17–0.20 s after swap motion; fixed app capture shows Color Bomb first visible/burst around 0.22 s after swap motion (previously ~0.59 s). Creation bursts still overlap the crush and refill remains held until crush completion.
2. **No stacked cascade stagger on causal combo events:** `PixiBoard.showEffect` previously used `max(cascadeDelay, causalDelay)` with an in-update cascade cursor of 0.26 s per event. Color Bomb + Striped emits one bomb event plus many conversion/special/damage events in one update, so the cursor capped at 1.6 s and delayed all conversions/early activations into a late cluster (app capture showed first major conversion/activation motion only at ~1.7 s). Now explicit `causalDelay > 0` wins without stacking; generic stagger still orders simultaneous causeless events (e.g. independent match damage), and `cascadeStaggerSeconds = 0.26 s` remains inside the observed ~0.17–0.30 s chain cadence.
3. **Bomb combination base delay:** Color Bomb conversion/activation/damage causal delays now include `updateBaseDelay`; follow-up pass 6 then moved conversions to swap completion after frame-by-frame inspection showed targets already striped before the lightning burst.

### Verification and remaining gaps

- 60 fps CDP captures after fixes: Color Bomb creation reveal ~0.22 s after swap motion, settled ~0.9–1.0 s; striped creation reveal before activation and activation ~0.42 s after reveal; Color Bomb + Striped combo starts conversions and target flashes/beams at swap completion, activations proceed in 0.16 s waves without the 1.6 s dead prefix; Striped + Wrapped clear begins around 0.5 s after swap and refills/settles by ~1.5–2.0 s.
- `pnpm test` 13 files / 157 tests passed after updating the creation-delay assertion; `pnpm typecheck` and `pnpm lint` passed.
- Superseded by follow-up pass 7: the earlier two-phase interpretation was a misread of a separate cascade/action in the comparison clip. The current reference-backed implementation is a single pass with a giant merge and sequential 3-line phases; see pass 7.
- Converted Color Bomb + Striped wave count depends on the number of target-color candies; timing per wave is calibrated, absolute duration scales with board color count.

## Follow-up pass 6: persistent Color Bomb conversion sprites

### Reference finding

Frame-by-frame inspection of `ref-cb-stripe.mp4` (30 fps): at 18.600 s target green candies are plain; by 18.700 s (one frame before the 18.733 s lightning burst) every target green candy has visibly become an alternating horizontal/vertical striped sprite. Those transformed sprites remain visible until their activation waves and explosions. The earlier app implementation instead rendered a transient conversion overlay sprite on the effect layer for `bombConversionSeconds` (0.28 s) while the resident candy sprite stayed its original color and was scheduled in the crush layer; later conversions reverted to the plain candy before exploding, and conversion did not start until after the bomb beam.

### Fix

- `src/PixiBoard.tsx`: conversion events now call `OccupantArt.sync` on the resident sprite (tracked through `crushSprites` while awaiting impact), update its appearance key to the converted special, spawn-pop it, and keep that converted art through the delayed crush. The resident sprite no longer relies on a disappearing effect-layer overlay.
- `src/assets/pixi-effects.ts`: the conversion effect now only renders the ring/flash and invokes the resident-sprite conversion callback at effect start.
- `src/presentation/driver.ts`: Color Bomb conversion delays start at `updateBaseDelay` (swap completion), matching reference frames where all targets are striped before lightning; converted activations still wait for the beam + conversion interval and remain row-major staggered. Removed the now-unused `bombConversionStaggerSeconds` calibration.
- `tests/domain/presentation-sequencing.test.ts`: updated expectations so conversions start at swap completion while converted activations retain beam + conversion + 0.16 s row-major delays.

### Verification

- 60 fps Chromium capture (`/tmp/fps4-bomb-stripe`, seeded Color Bomb + horizontal red stripe swap): all target red candies are converted to horizontal/vertical striped sprites by ~407–507 ms (at swap completion), before the bomb burst is visually dominant, and they remain striped through beams/activations until cleared; no reversion to plain red before explosion.
  - Final checks after this pass: `pnpm test` 13 files / 157 tests passed, `pnpm typecheck` passed, `pnpm lint` passed, `pnpm build` passed.

## Follow-up pass 7: Wrapped + Striped merge and sequential line blasts

### Reference correction and finding

Re-checking the comparison video and adding 2013–2022 references (`utDzDlIbDYE`, `AcafEi5GyQ4`, `OM98OM0adwM`, `dSfiVKw9mBA`, `G4KxwX2yb0w`) plus the King Community announcements (414875, 415382, 417003) corrected the earlier misread:

- Classic/reverted behavior: the swapped wrapped and striped candies **merge into a giant candy**, flash, then three line beams clear **three rows and three columns once**. The two orientations run **sequentially**; order follows the striped partner orientation (2022 `dSfiVKw9mBA` vertical columns 9.73–10.4 s then horizontal rows 10.47–10.8 s; old `4ea9s8DbBqs` horizontal rows 10.1–10.6 s then vertical columns 10.7–11.2 s).
- 2023 live test (`4ea9s8DbBqs` new segment 16.6–18.3 s): adjacent orange striped+wrapped merge into a giant orange wrapped candy 16.7–16.9 s, burst 17.0 s, then **simultaneous** three-column + three-row bands 17.1–17.5 s and refill/settle 17.6–18.2 s. King's 414875 announcement confirms the test changed sequential blasts to simultaneous; 415382/417003 report the old sequential behavior returned.
- The 18.9–19.9 s action in the comparison clip is a separate cascade/action; it is not a second combo phase. Earlier audit notes treating the clip as a 3.4 s two-phase combo were wrong.

### Implementation

- `src/domain/combinations.ts`: `planCombination` now returns an explicit `wrappedStripe` plan for wrapped+stripe pairs with the wrapped/striped colors, striped orientation, affected rows/columns, ordered footprints, and per-line cause anchors; footprint shape remains direct-hit cell lists.
- `src/domain/command-resolution.ts` and `execute-effects.ts`: emit a `combo` presentation event (`wrapped-stripe`) before damage and tag each row/column damage footprint with its orientation-anchored cause so impacts propagate along each beam.
- `src/presentation/driver.ts` and `timing.ts`: schedule the giant merge at swap completion, then phase 1/phase 2 at `wrappedStripeMergeSeconds` (0.50 s) + `wrappedStripePhaseStaggerSeconds` (0.42 s), ordered horizontal-first for a horizontal striped partner and vertical-first for a vertical striped partner; line causes add `stripeImpactSeconds` propagation and remain unstacked with generic cascade stagger.
- `src/assets/pixi-effects.ts`: new combo effect renders the giant wrapped candy merge/halo, white burst and sparkles, then broad tinted/white bands and beam sprites across the three rows or columns in the correct sequence.
- `src/PixiBoard.tsx`: damage crush delays use the resolved effect delay directly (no `max(cascadeDelay, causalDelay)` override) and add per-cell stripe propagation, so beam phases and crush timing stay aligned.
- `src/audio/sound-events.ts`: combo events trigger the wrapped special sound.
- `tests/domain/combinations.test.ts`: existing wrapped+stripe characterization now also checks the emitted combo event and six line-caused damage footprints.

### Verification

- 60 fps Chromium capture (`/tmp/ws-h2`, horizontal stripe + wrapped): giant wrapped merge at ~0.3–0.9 s, burst ~1.0 s, three horizontal row bands ~1.1–1.3 s, three vertical column bands ~1.3–1.6 s, cleared cross, then refill. Vertical-partner order verified by capture `/tmp/ws-v` and code path. No page errors.
- Final checks after this pass: `pnpm test` 13 files / 157 tests passed, `pnpm typecheck` passed, `pnpm lint` passed, `pnpm build` passed.
- Remaining differences: giant art is the wrapped candy sprite scaled up (no bespoke striped-wrapped composite); combo popup/audio timing is generic; exact per-client beam order may vary by build.

## Follow-up pass 8: Reference provenance and Fish + Wrapped target transformation

> Historical/superseded: pass 8 implemented the 2014 Fish+Wrapped target-conversion behavior. Current 2025 King Community rework says Fish+Wrapped is a single fish with a 5×5 blast and no target conversion; pass 9 replaces the old behavior. The provenance correction in pass 8 remains valid.

### Reference provenance correction

Channel metadata was re-verified for the cited videos:

- King-published: **Candy Crush Saga Official** `RSBGH2-pyJ0` ("Striped and Wrapped", 2013) and `lI-UIbYeRHo` ("Wrapped fish", 2014); **EO - King Community** `4ea9s8DbBqs` (2023 old/new striped+wrapped comparison, King Community channel). King Community discussions 414875/415382/417003 are community/official-announcement pages.
- Third-party gameplay uploads (not King-published): `B-47Lh8ylvs` (Abhi Game Khelo), `utDzDlIbDYE`/`AcafEi5GyQ4` (edepot), `OM98OM0adwM` (Saga Fan), `dSfiVKw9mBA` (Naftrix Gaming), `G4KxwX2yb0w` (IceCreamJunkie), plus the Shorts channels used only for noisy corroboration. These are Candy Crush Saga footage but are corroboration only, not King-published sources; docs now label them that way. `docs/research/mechanical-evidence.md` and `docs/research/animation-resources.md` updated accordingly.
- Official 2014 "Wrapped fish" frames: fish reaches an ordinary orange candy; the target visibly becomes an orange wrapped candy (~7.37–7.47 s) before detonating. Fandom records this as the old rule (three wrapped fish turn landed candies into wrapped candies and detonate them) and the modern current rule as one wrapped fish with a single 5x5 blast.

### Fish + Wrapped target transformation fix

- `src/domain/execute-effects.ts`: when a wrapped fish converts an eligible ordinary target into a wrapped candy, push an explicit `conversion` presentation event (`special: 'wrapped'`) for the target occupant before the wrapped activation event. Domain outcomes and old 3-fish provisional matrix are unchanged.
- `src/presentation/driver.ts`: apply the pending fish impact delay to the target `conversion` and first wrapped phase so they occur when the fish arrives rather than at swap time; remember the wrapped second-blast ready time so a delayed fish-converted wrapped second blast does not fire before its first phase.
- `src/PixiBoard.tsx`: track delayed conversion occupants so reconciliation keeps the old plain sprite until the conversion effect fires; `convertOccupant` then syncs the resident target sprite to the wrapped art, pops it, and leaves it visible through its wrapped phases until crushed. Pending conversions are cleared on motion change, generation changes and unmount.
- `tests/domain/combinations.test.ts`: existing fish+wrapped characterization now asserts three emitted wrapped conversion events and that a wrapped first-phase event for each anchor follows its conversion.

### Verification

- Seeded fish+wrapped Chromium capture (`/tmp/ws-fish-wrapped`, `/tmp/fw-500/760/840/920/1050/1200.png`): conversion events fire at ~806 ms after the swap click; target candies at the three fish targets visibly change into red wrapped sprites by ~840 ms and remain wrapped through ~1.2 s before detonation/refill; no page errors. Official 2014 reference comparison confirms target-before-detonation transformation.
- Final checks after this pass: `pnpm test` 13 files / 157 tests passed, `pnpm typecheck` passed, `pnpm lint` passed, `pnpm build` passed.

## Follow-up pass 9: Current Fish combos and current combo reference matching

### Current references

- King Community Announcements **"You Asked, We Listened – The Fish Just Got Better!"** (`discussion/494375`, posted Apr 14, 2025; updated Jun 6, 2025 by Community Manager QueenB): Fish matched with Striped or Wrapped swims to more helpful spots and targets blockers; **Fish + Wrapped produces a bigger 5×5 blast**; updates rolled out gradually.
- King Community Announcements **"Let's Dive into the World of Jelly Fish"** (`discussion/488193`, comment `3282075`, Feb 2025): 2×2 creates a Fish; **only one Fish appears at a time instead of three**; targeting is faster/smarter.
- King Community player observations (`discussion/490397`, Mar 2025 updated May 2025; `discussion/492861`, Apr 2025): Fish+Striped targets blockers and clears one row/column like a striped candy; Fish+Wrapped clears one blocker and surroundings like a wrapped candy; Fish+Fish creates 3 fish; Fish+Colour Bomb useful; Fish+Striped/Wrapped give only one striped/wrapped explosion.
- King-published **Candy Crush Saga Official** "The Comeback of the Fish | Crush & Tell Ep. 4" (`youtube.com/watch?v=gXUGBIezRV4`, 2025-12-04) and PocketGamer interview (2025-12-04): Fish 3.0 evaluates the board, uses multi-tier targeting, and retargets destroyed targets; current 2025/2026 behavior.
- King official current help: **"Learn all about the Fish"** confirms 2×2 Fish creation and swapping to activate; **"Creating and combining Special Candies"** lists Super Candy (Wrapped+Striped) and Color Bomb+Striped/Wrapped/Bomb; **"Learn all about the Wrapped Candy"** confirms 3×3 and Color Bomb/Striped combinations.
- Current Fandom (retrieved 2026-12-28) records the current matrix: Fish+Striped = single striped fish, stripe effect at target, no target conversion; Fish+Wrapped = single wrapped fish, single 5×5 blast; Fish+Fish = 3 fish; Fish+Colour Bomb = same-color candies become fish and activate once; Colour Bomb+Striped = alternating H/V stripes including specials; Colour Bomb+Wrapped (new effect) converts same-color candies to wrapped and activates; Colour Bomb+Colour Bomb clears all cells; Wrapped+Wrapped = both 5×5 twice; Striped+Striped = H+V cross; Striped+Wrapped = giant 3×3 clears 3 rows then 3 columns.
- 2025 current-client third-party corroboration: `5q0MmXsQBdo` (Suzy Fuller, 2025-02-27; one fish and one striped/wrapped fish after rework), `egQF7d_Acjs` (2025-05-02; Color Bomb+Striped compilation), `bUb5HpdQUFA` (2025-08-13; two wrapped candies). These are **not King-published**; corroboration only.

### Changes

- `src/domain/combinations.ts`: fish combos now produce one fish effect for Fish+Striped and Fish+Wrapped, while Fish+Fish remains three fish effects.
- `src/domain/execute-effects.ts`: removed old Fish+Wrapped conversion path. Fish+Striped carries `impact` orientation and target stripe cells; Fish+Wrapped carries `impact: 'wrapped'` and a playable 5×5 area (radius 2) around the target; fish-impact effects carry a fish cause so downstream special/damage events inherit the fish-target delay. Fish effects carry `origin` so the fish travels from its post-swap cell.
- `src/domain/command-resolution.ts`: passes the fish post-swap origin into combination fish effects.
- `src/presentation/driver.ts`: delays events caused by fish impact until `fishTravelSeconds`; wrapped first phases hit by a fish impact schedule their second-blast anticipation correctly.
- `src/assets/pixi-effects.ts`: fish event supports impact visuals—single full-line striped beam with cell flashes for Fish+Striped, and a single 5×5 shockwave/flash burst for Fish+Wrapped; no target conversion is rendered.
- `tests/domain/combinations.test.ts`: updated existing characterization for one-fish Fish+Striped/Fish+Wrapped, three fish for Fish+Fish, fish impact data, and absence of wrapped target conversion.

### Verification

- Seeded Chromium capture `/tmp/cc-current-fish-wrapped`: swap completion followed by one fish travel; single 5×5 clear at target (~0.9 s after click); no target-changing-to-wrapped sprite before the blast. Capture sheet `/tmp/cc-current-fish-wrapped-sheet.png`.
- Seeded Chromium capture `/tmp/cc-current-fish-striped`: swap completion followed by one fish travel; single horizontal row clear at target (~1.1 s after click); no multiple stripe fish. Capture sheet `/tmp/cc-current-fish-striped-sheet.png`.
- Existing wrapped+striped, Color Bomb+Striped/Wrapped/Fish/Bomb, Wrapped+Wrapped, Striped+Striped, and Fish+Fish behavior was compared against current Fandom/King sources; no code change was needed for those pair mechanics in this pass.
- Final checks after this pass: `pnpm test` 13 files / 157 tests passed, `pnpm typecheck` passed, `pnpm lint` passed, `pnpm build` passed.
- Remaining differences: exact Fish 3.0 targeting/retargeting weighting is approximate; Color Bomb+Striped existing-stripe handling has web/mobile platform differences; giant wrapped+striped art remains a scaled wrapped sprite; combo popup/audio timing is generic.

## Follow-up pass 10: Fish combo presentation order and visual states

### Defined order

- **Fish + Striped:** swap completes and both partners are consumed; a single striped fish (fish color with white stripe bars matching the striped partner's orientation) travels from the post-swap fish cell to the target; on arrival the stripe effect activates along the target row/column and target damage follows. The target is not converted into a striped candy.
- **Fish + Wrapped:** swap completes and both partners are consumed; a single wrapped fish (fish color with white wrapper cross/ring) travels to the target; on arrival one 5×5 blast applies. No target conversion and no second wrapped phase.
- **Fish + Color Bomb:** swap completes; Color Bomb event and simultaneous conversion events make all other same-color candies visible as fish sprites at swap completion; Color Bomb beam/conversion interval follows; converted fish activate in row-major order after the beam, each choosing a distinct target and launching once (no three-way split); target damage arrives after fish travel.
- **Fish + Fish:** three fish launch from the combination origin to distinct targets; each target takes damage after fish travel.

### Changes

- `src/domain/execute-effects.ts`: fish effects/events carry `color` for combo fish art; converted fish activated by a Color Bomb inherit the bomb cause, share a target-reservation set with sibling converted fish, and no longer launch at swap time before the bomb beam.
- `src/domain/command-resolution.ts`: passes the fish color into combination fish effects.
- `src/assets/pixi-effects.ts`: fish flight uses the colored fish art and renders a striped fish (white bars oriented by partner stripe) for Fish+Striped and a wrapped fish (white cross and golden ring) for Fish+Wrapped; normal fish use the colored fish art.
- `src/presentation/driver.ts`: existing bomb-cause timing now applies to converted fish events because they carry the bomb cause; converted fish launch after the beam/conversion interval in row-major stagger and target damage waits for fish travel.
- `tests/domain/combinations.test.ts`: added reference-conformance tests for Fish+Striped (both orientations), Fish+Wrapped, and Fish+Color Bomb order, conversion count, no-split behavior, single activation per fish and distinct targets.
- `tests/domain/presentation-sequencing.test.ts`: added driver timing regression tests for Fish+Striped/Wrapped partner clear → fish travel → impact damage, and Fish+Color Bomb conversion → beam/conversion delay → row-major fish activation → target damage.

### Verification

- Seeded Chromium Fish+Striped capture (`/tmp/fish-striped-180.png`, `/tmp/fish-striped-280.png`): swap shows a green fish with white stripe bars at the post-swap fish cell; fish travels to the top-row red target; horizontal row beam and target damage follow; no target conversion.
- Seeded Chromium Fish+Color Bomb capture (`/tmp/fish-bomb-100.png` through `/tmp/fish-bomb-2000.png`): blue candies become visible fish sprites first; Color Bomb burst follows; converted fish launch one-by-one after the beam; target cells clear after each fish travels.
- Focused regression run after this pass: `pnpm test -- tests/domain/combinations.test.ts tests/domain/presentation-sequencing.test.ts` 13 files / 165 tests passed; `pnpm typecheck` passed; `pnpm lint` passed.
- Final full checks after the last edit: `pnpm test` 13 files / 165 tests passed; `pnpm typecheck` passed; `pnpm lint` passed; `pnpm build` passed.
- Remaining differences: exact Fish 3.0 target/retarget weighting remains approximate; Color Bomb+Striped existing-stripe handling has web/mobile differences; combo popup/audio timing is generic.

## Follow-up pass 11: Frame-by-frame timing and visual-intensity retry

### Reference comparison method

Extracted 60 fps crops from `/private/tmp/ref-create.mp4` (Color Bomb creation ~2.85-4.0 s, Wrapped creation ~5.3-6.0 s), ordinary match gameplay (`/private/tmp/candy-crush-research/gameplay-2025-1080.mp4`, ~277.65-279.1 s), Color Bomb+Striped (`/private/tmp/ref-cb-stripe.mp4`, ~18.5-22.0 s), and the wrapped+striped reference sheet (`/private/tmp/wrapped-stripe-ref/sw-new-sheet.png`). Captured the current app at CDP screencast frame rate for seeded normal match, Color Bomb creation, pure Wrapped creation, and debug Color Bomb, Wrapped+Striped, and Fish combos, then aligned sheets on the drag-release timestamp.

### Identified mismatches

- **Clear lingering and refill dead time:** matched sprites and white rings stayed visible for ~0.4-0.6 s while `crushBlocks` held refill movement until the full crush/debris timeline ended. Reference matched cells vanish in ~0.1 s, refill starts while the creation burst is still active, and cascades overlap earlier falling motion.
- **Creation burst peaked late and refill waited for the burst:** `specialCreationSeconds`/`bombCreationSeconds` stretched the bright core and ring while refill was blocked; reference peaks ~0.1-0.25 s after swap and lets the particle tail overlap refill.
- **Color Bomb + Striped activation gap:** converted stripes were visible at the swap, but converted activations waited through `bombAnticipation + bombBeam + bombConversion` (~0.86 s after click). Reference conversion is complete before lightning, the beam peaks ~0.17-0.2 s after the click, and converted beams start shortly after the beam tail with no separate conversion pause.
- **Fish travel:** `fishTravelSeconds = 0.62` exceeded the resource's `fish_traveling` lane (~0.52 s) and reference fish travel (~0.5 s).
- **Cascade cadence:** the 140 ms `GameScreen` tick spaced chained waves and falls slower than reference (~0.2-0.3 s between waves, ~0.1 s per fall row).
- **Effect intensity:** reference clear/creation/combo frames use bright white star flashes and broad white beams; current frames were dominated by thin tinted beams and many small shockwave rings.

### Changes

- `src/presentation/timing.ts`: added `domainTickMilliseconds: 100` and retuned movement/clear/creation/special timing (`swapSeconds = 0.15`, `damageSeconds = 0.38`, `crushWindupSeconds = 0.04`, `crushCollapseSeconds = 0.09`, `specialCreationSeconds = 0.34`, `bombCreationSeconds = 0.50`, `stripeAnticipationSeconds = 0.04`, `stripeTravelSeconds = 0.34`, `wrappedFirstBlastSeconds = 0.26`, `wrappedInterBlastAnticipationSeconds = 0.30`, `wrappedSecondBlastSeconds = 0.32`, `bombAnticipationSeconds = 0.02`, `bombBeamSeconds = 0.18`, `fishTravelSeconds = 0.50`, `cascadeStaggerSeconds = 0.20`).
- `src/presentation/driver.ts`: removed `bombConversionSeconds` from the converted activation/damage delay; conversions still appear at swap completion, converted beams now start at `updateBaseDelay + bombAnticipation + bombBeam + order * convertedActivationStaggerSeconds` with no dead pause.
- `src/GameScreen.tsx`: the domain `TICK` interval now reads `PRESENTATION_TIMING.domainTickMilliseconds` (100 ms) instead of hard-coded 140 ms.
- `src/PixiBoard.tsx`: shortened spawn pop, crush collapse and debris emission; matched sprites collapse and fade over ~0.13 s so refill releases and overlaps the clear burst.
- `src/assets/pixi-effects.ts`: split creation effects into an early white core/star flash (`duration * 0.44`) with a longer sparkle/bit tail; reduced ring size/alpha/duration; added central burst stars and flares for creation, Color Bomb lightning, wrapped blasts, and wrapped+striped merge; widened combo/special beams and white band highlights.
- `tests/domain/presentation-sequencing.test.ts`: updated the three Color Bomb converted-activation assertions to the new no-separate-conversion-pause contract.
- Active architecture docs and diagram: tick references updated from 140 ms to the 100 ms constant.

### Verification

- After the final visual edit, Chromium screencast captures (all aligned to drag release) show:
  - Color Bomb creation: ghosts/rings at ~0.12-0.39 s, refill entering at ~0.42 s, board settled ~0.55 s, creation star/sparkle tail overlaps refill.
  - Pure Wrapped creation: matched ghosts ~0.11-0.38 s, bright blast star at ~0.32 s, refill overlap at ~0.42-0.48 s, settled ~0.56-0.65 s.
  - Color Bomb + Striped (debug level): converted stripes visible by ~0.13 s, lightning burst at ~0.23-0.33 s, first converted row/column beams at ~0.43-0.53 s, overlapping waves every ~0.15-0.2 s; the previous ~0.5 s dead gap is gone.
  - Wrapped + Striped: giant merge, horizontal phases (~0.80-1.05 s), vertical phases (~1.21-1.48 s), refill/debris through ~1.7 s.
  - Fish combo: swap, travel, row impact around ~0.8-0.9 s after release, settled ~1.0-1.1 s.
  - Normal fixture: four cascade waves starting at ~0.15/0.30/0.50/0.80 s with refill movement between them instead of holding until the debris tail.
- No page/app errors during captures; only a pre-existing dev manifest fetch error from the local dev route. Reduced-motion load/swap produced no errors and completed state updates promptly.
- Final checks after the last edit: `pnpm test` 13 files / 165 tests passed; `pnpm typecheck` passed; `pnpm lint` passed; `pnpm build` passed.

### Remaining differences

- Burst, star, lightning, and ring art remain procedural Pixi sprites built from the existing effect atlas, so their shapes are still simpler than the reference's dense raster star/burst frames and screen-wide flash.
- Exact per-client timings differ by recording and board cascade; the values above are calibration against the local clips, not a claim of King parity.
- Combo popup/audio timing and giant wrapped+striped composite art remain unchanged generic approximations.

## Follow-up pass 12: Reference visual-vocabulary correction (bubbles, stars, chunks — not rings)

### What the high-resolution reference actually shows

Re-inspected zoomed consecutive frames from the 60 fps ordinary-match crop (`/private/tmp/audit-ref/match-60`), Color Bomb creation (`/private/tmp/audit-ref/create-bomb-60`), Wrapped creation (`/private/tmp/audit-ref/create-wrapped-60`), and the combo sheets (`/private/tmp/audit-ref/cb-sheet.png`, `/private/tmp/wrapped-stripe-ref/sw-new-sheet.png`). The earlier passes had matched timings and roughly matched "bright burst" intensity, but used the wrong visual vocabulary:

- **Ordinary clears:** matched candies show small white four-point glints, then split into colored candy chunks/halves that fly apart with white sparkle glints and short white wisps. There are **no expanding hollow shockwave rings** around cleared cells. Refill candies fall with acceleration and squash/bounce on landing.
- **Creation anchors:** the matched cells clear into a **translucent white/cream glowing bubble/orb** at the special anchor. Candy bits swirl inside the orb, the new special materializes inside it, and the orb pops into a white star/beam flash plus colored candy chunks. The orb is at the anchor only — not around every cleared cell.
- **Wrapped blasts, Color Bomb bursts, and combos:** these are large white/cream **star flares with radial/axis beams and dense colored chunks**, not concentric rings or soap-bubble outlines. Striped activations are bright white/color-glowing beams with star glints and chunks along the row/column; the wrapped+striped combo is a giant wrapped merge followed by horizontal then vertical white/pink light bands and debris.

### Changes

- `src/assets/pixi-effects.ts`:
  - Removed every `effect-shockwave` ring use from the effects layer (damage, conversion, creation, stripes, wrapped, bomb, combo, fish impact).
  - Added shared primitives: white star glints/flares (`effect-sparkle`), procedural translucent white/cream bubble orbs (filled center, white rim, specular highlights), tinted `effect-fragment` chunk bursts with gravity/spin/fade, and soft `effect-beam` flash/beam helpers.
  - Creation now forms a filled bubble orb at the anchor, swirls candy bits inside it, inserts a central star/bubble pulse, then pops into star flares, horizontal/vertical beam flashes, and colored chunks.
  - Wrapped blasts, Color Bomb bursts, stripe activations, wrapped+striped combo, and fish impacts use star flares, bright white-core beams, and chunk bursts; removed per-cell rings and removed blast bubbles after capture showed huge outlined soap bubbles in cascades.
  - Damage now shows early match glints, then pop glints plus one tinted fragment per visible cell; PixiBoard supplies the larger colored candy chunks.
- `src/PixiBoard.tsx`:
  - `spawnCrushDebris` now emits `effect-sparkle` stars and tinted `effect-fragment` chunks (larger, 5–8 per cell) instead of white circles and tiny polygon dots.
  - Crush windup is a short squeeze/preserve phase (`crushWindupSeconds = 0.10`), collapse/fade is `crushCollapseSeconds = 0.08`, and debris lingers `crushDebrisSeconds = 0.48`.
  - Falling sprites use accelerating `power2.in` motion and a squash/bounce landing; the `colorAt` geometry lookup provides actual candy colors to effect chunks.
- `src/presentation/timing.ts`: updated crush timing values to `0.10 / 0.08 / 0.48`; domain tick and special/combo timings remain from pass 11.

### Verification

- `pnpm typecheck`, `pnpm lint`, and focused sequencing/wrapped tests passed after the visual rewrite.
- Chromium CDP screencast captures after the final edits:
  - Color Bomb creation (`/tmp/audit-current/vis3-bomb-sheet.png`, `vis2-bomb-zoom.png`): white/cream anchor bubble with swirling colored bits at ~0.28–0.47 s, star/beam burst and multicolored chunks ~0.48–0.75 s, refill overlapping burst, board settled ~0.9 s.
  - Normal match (`/tmp/audit-current/vis3-normal-sheet.png`, `vis3-normal-33.png`): matched cells show white glints and colored chunks (green/cream chunks visible), no rings; fish creation anchor shows the bubble orb; refill falls/lands through ~1.4 s.
  - Pure Wrapped creation (`/tmp/audit-current/vis4-wrapped-sheet.png`): matched ghost/glints ~0.15–0.24 s, anchor bubble with wrapped materializing ~0.27–0.37 s, star/beam burst and chunks ~0.41–0.53 s, refill ~0.54–0.67 s, settled ~0.68 s.
  - Color Bomb + Striped (`/tmp/audit-current/vis4-cb-stripe-sheet.png`): converted stripes, multi-bomb white star/ray bursts with chunks, sequential beam waves; no ring or soap-bubble artifacts.
  - Wrapped + Striped (`/tmp/audit-current/vis4-ws-sheet.png`): giant wrapped merge, horizontal white/pink bands ~0.79–1.04 s, vertical bands ~1.16–1.35 s, stars/chunks/refill; no bubble outlines in the combo.
- Final full checks after the last edit: `pnpm test` 13 files / 165 tests passed; `pnpm typecheck` passed; `pnpm lint` passed; `pnpm build` passed.

### Remaining differences

- Our clear chunks are tinted procedural/atlas fragments rather than exact candy halves sliced from the matching sprite art; ordinary matches therefore read as chunks + glints rather than literal split candy sprites.
- Bubble orbs are procedural Graphics circles (filled translucent center, rim, highlights) rather than the reference's raster orb/burst animation.
- Exact per-client burst shape, chunk scatter, and combo cascade order vary by recording and board; timings remain calibration against the local clips, not King parity.

## Follow-up pass 13: Movement bubbles, smooth falls, landing bounce, and creation/combo pacing

### Further reference findings

Re-inspected the 60 fps modern references (`/private/tmp/ref-modern2.mp4` around 17.2-19.6 s, 45.5-47.1 s, and 47.3-49.5 s) alongside the classic 60 fps creation/match crops. The remaining visible differences were in movement and feedback, not just burst sprites:

- **Swap:** both swapped candies are wrapped in thin glossy white bubble shells during a fast (~0.1 s) straight-line swap. The candies themselves do not rotate; the bubble shell is the emphasis. The app had a 0.15 s swap with rotation/scale but no bubble shell.
- **Refill/gravity:** moving candies are enclosed in translucent bubbles while they fall; matched clears use small glints and vanish quickly; newly refilled candies enter from above and fall smoothly into place. Classic references show matched candies ghosted inside bubble highlights before the burst.
- **Landing:** candies squash/bounce only when they reach their final cell, not after every row of a multi-row fall. The app previously applied a squash at the end of every one-row animation step, and its 0.12 s fall easing overlapped the 0.1 s domain tick.
- **Creation pacing split:** Color Bomb creation pops quickly after its orb forms (burst ~0.17 s after swap in the 60 fps clip); Wrapped creation holds the materializing orb longer (~0.3 s) before the burst. Both used the same `duration * 0.34-0.36` burst offset.
- **Wrapped+Striped merge:** the giant wrapped candy wobbles/pulses with stripe bands during the merge before exploding; the app's giant was a static scaled wrapped sprite.

### Changes

- `src/PixiBoard.tsx`:
  - Added a reusable glossy bubble-shell overlay (white rim, inner cyan rim, specular highlights) with GSAP fade/scale and cleanup.
  - **Swap:** both swapped candies get bubble shells during a shorter `0.10 s` straight-line swap (rotation removed, subtle 1.03 scale); bubbles fade out at swap completion. Invalid swaps also show the shells during the nudge/return.
  - **Falling:** moving candies get persistent bubble shells while falling; the shell resets its pop timer on each row so it stays steady through multi-row falls, then pops and triggers a single landing squash/bounce when the candy actually lands (`moveSeconds = 0.10` matching the tick, linear fall ease instead of overlapping eased steps). Held refill falls show bubbles when released.
  - **Normal match windup:** matched candies get bubble shells during the 0.10 s clear windup and fade/pop with the collapse; special-caused clears (stripes/wrapped/bomb/fish) skip per-cell windup bubbles to avoid clutter in combo phases.
  - Normal (cause-less) damage now uses impact scale 1.0 so it is distinguished from special-caused damage.
- `src/presentation/timing.ts`: `swapSeconds = 0.10`, `moveSeconds = 0.10`, `specialCreationSeconds = 0.40`.
- `src/assets/pixi-effects.ts`:
  - Creation burst split: Color Bomb `burst = duration * 0.22`; Wrapped/special `burst = duration * 0.62` with a longer orb hold.
  - Wrapped+Striped giant: scale squash/stretch pulses, rotation wobble, and a translucent dark/white stripe overlay during the merge before the star/band burst.

### Verification

- Chromium CDP screencast `/tmp/audit-current/motion-normal-sheet.png` and `motion-normal-late.png`: swap bubbles visible on both swapped candies; matched/refill candies show bubble shells; falling candies move smoothly row-to-row, bubbles pop around landing, and no bubble timers stuck; no app errors.
- Color Bomb creation (`/tmp/audit-current/motion2-bomb-sheet.png`): quick orb -> burst with chunks, refill bubbles, settled under ~0.9 s.
- Wrapped creation (`/tmp/audit-current/motion2-wrapped-sheet.png`): longer anchor orb/bubble materialization then burst/chunks/refill.
- Wrapped+Striped (`/tmp/audit-current/motion3-ws-sheet.png`) and Color Bomb+Striped (`/tmp/audit-current/motion3-cb-stripe-sheet.png`): merge wobble/stripe overlay, horizontal then vertical phases, star/beam/chunk bursts; fewer per-cell bubbles in special phases; no page errors.
- Focused tests and static checks after edits: `pnpm test -- tests/domain/presentation-sequencing.test.ts tests/domain/wrapped-timing.test.ts` 13 files / 165 tests passed; `pnpm typecheck` passed; `pnpm lint` passed.
- Final full checks after last edit: `pnpm test` 13 files / 165 tests passed; `pnpm typecheck` passed; `pnpm lint` passed; `pnpm build` passed.

### Remaining differences

- Cascade callout text ("Sweet!", "Delicious!", "Sugar Crush!") and per-cell score popups are still absent; the HUD retains its CSS score-delta animation. References show those as UI flourishes outside the board effect layer.
- Matched clear chunks are tinted atlas fragments, not literal halves sliced from the matched candy sprites.
- Bubble shells, star flares, beams, and the giant wrapped+striped stripe overlay are procedural Pixi graphics rather than the reference raster animations.
