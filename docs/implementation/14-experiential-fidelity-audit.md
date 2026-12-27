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
