# Presentation architecture acceptance tests

Production-bound acceptance coverage for the presentation pipeline:

`domain resolution → immutable TurnRecording → pure PresentationPlan → passive PresentationPlayer → passive PixiSceneRenderer`

The normal test discovery excludes `*.acceptance.ts`. These tests bind to production entry points through `repository-adapter.ts`; the adapter only normalizes names/time units and never infers events, repairs plans, schedules work or reconstructs renderer state.

## Run

```sh
pnpm exec vitest run --config acceptance/presentation/vitest.config.ts --reporter=dot
```

Targeted negative controls:

```sh
pnpm exec vitest run --config acceptance/presentation/vitest.config.ts negative-controls
```

The browser test (`renderer.acceptance.ts`) starts a Vite server and launches headless Chrome automatically. It checks `CHROME_PATH` and standard macOS/Linux Chrome/Chromium locations; if no browser executable is installed, that test is skipped explicitly rather than replaced with a fake renderer. No new CI workflow or browser dependency is required.

## Coverage

- `recording.acceptance.ts` — immutable `TurnRecording` projection, initial/final state, structural event reconstruction and cause links.
- `plan.acceptance.ts` — operation/event, dependency, milestone, lifetime, track exclusivity, cycle and causal readiness invariants; independent and local tasks can overlap while dependent work waits.
- `timing.acceptance.ts` — timing-profile invariance and every planner tail driven by `PresentationTiming` fields, including zeroed reduced-motion timing.
- `scenarios.acceptance.ts` — legal swaps/boosters, local column gravity, Color Bomb conversion/beam/stagger, wrapped second blast, Fish, hammer, shuffle, Extra Moves and terminal HUD gating.
- `player.acceptance.ts` — `play`/`replace`, pause/resume, cancellation/generation guards, one-shot completion and final-state application at plan duration (including zero duration).
- `architecture.acceptance.ts` — transitive source import boundaries: planner/timing purity, player isolation, renderer passivity, passive `PixiBoard`, synchronous machine resolution with no `TICK`, and removal of the legacy driver/hold-token/pending-map patterns.
- `negative-controls.acceptance.ts` — intentional bad plans/recordings fail validation: overlapping tracks, cycles, unknown dependencies, missing wrapped second-blast anchor, invalid destinations/availability and unobserved operations.
- `renderer.acceptance.ts` — real browser/Pixi verification using `browser-harness.html?auto=1&fast=1`: fixtures `horizontal`, `bombStripe`, `wrapped12345`, `fish`, `shuffle`, `blockers` and `zero-timing` final real-scene state, `horizontal-intermediate` early local column gravity before the distant clear starts, Level 1 seed 1 `3->11`/`4->12` creation reveal rules, pause/resume, cancel/replace and restart/rapid-navigation lifecycle scenarios. It asserts `SceneSnapshot` sprites, cells/layers and renderer cleanliness (no effect/crush containers, busy occupants or active handles) from actual Pixi containers and operation completion evidence.

The harness imports production `resolveFixture`/domain resolution, `buildPresentationPlan`, `PresentationPlayer` and `mountPixiStage`; it does not substitute a mock renderer. The Node `chrome-harness.mjs` helper launches Chrome with CDP, waits for `document.body.dataset.harnessResult`, and always destroys its temporary profile.

## Contract details

- Operation IDs are `op-${event.id}`; one operation is planned per recorded event. Audio cues are separate `PresentationPlan.cues`.
- Milestones are offsets in seconds from operation start. Dependencies reference an operation's start, end or named milestone plus an offset.
- Structural `move`/`remove`/`spawn`/`layer`/`hud` events are canonical for reconstruction; damage compatibility fields are retained.
- The player applies recorded final state once at plan duration, signals completion once with its generation, and ignores cancelled generations.
- Recorded wrapped second-blast anchors must resolve to real cells/occupants; track exclusivity forbids overlapping positional ownership.
- Existing gameplay and Flash conformance tests remain unchanged and must stay green.

## Failure evidence

Negative controls are meaningful against the bound adapter and production planner/player: each case is a deliberately invalid recording/plan/constraint that must fail validation. The harness also records real timing/intermediate evidence for the Horizontal Striped regression (`docs/evidence/debug-horizontal-striped-combo.*`). Full verification commands and latest observed counts are recorded in [docs/presentation-pacing-and-semantics.md](../../docs/presentation-pacing-and-semantics.md#verification-and-evidence).

![Production presentation boundaries](../../docs/diagrams/presentation-acceptance-contract.svg)
