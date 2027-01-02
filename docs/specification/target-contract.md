# Canonical target contract: candy-match-puzzle

## Current implementation authorization

User decision (2026-12-25): published descriptions and existing repository implementations are sufficient for the initial implementation. Controlled observations are deferred. Historical evidence gates below describe parity uncertainty, not implementation blockers. Record each rule as documented, adopted from prior art, or a provisional design decision. Never label prior art as observed King behavior. Resolve conflicts explicitly before coding the affected rule. Strict observable fidelity remains the target, not a verified claim.


## Purpose and scope

Target, not implemented. Original candy art and handcrafted levels. Modern local interaction, logical-time resolution, unlimited retries, earned boosters, no ads or purchases. Strict fidelity applies to observable gameplay rules. Unverified mechanics remain gated.

## Implementation status note (2027-01-02)

The canonical engine and presentation pipeline now implement the reference-level schema surface that is explicitly reported as supported: dynamic 8×8/9×9/11×9 shaped geometry, all ten reference game modes, explicit ORDER/JELLY/INGREDIENTS/RAINBOW_RAPIDS objectives, three-element star thresholds, and the feature/blocker/modifier/order-item mechanics listed in [level feature parity research](../research/level-feature-parity.md#canonical-engine-and-adapter-2027-01-02). `src/levels/reference-adapter.ts` validates reference-shaped input and reports supported, approximate, unsupported and excluded fields/tokens; excluded legacy fields are ignored without claiming semantics. `src/levels/debug.ts` exposes one canonical debug level per mode/feature plus the existing power-up levels, and `acceptance/debug-levels` smoke-tests them through the real `GameScreen`/`PixiBoard` browser surface. The local reference audit has no all-levels coverage target: current support is 289 directly supported and 40 approximate supported rows out of 23,765, with 0 adaptation errors; remaining gaps are reported explicitly rather than hidden behind silent conversion.

## File map (all proposed)

| Path | Responsibility |
|---|---|
| `src/domain/board.ts` | Geometry, layered cells, stable occupant IDs |
| `src/domain/topology.ts` | Separate swap, match and transport relations |
| `src/domain/resolution.ts` | Verified rule execution |
| `src/domain/scheduler.ts` | Logical event order |
| `src/domain/random.ts` | Explicit seeded randomness |
| `src/machine/game-machine.ts` | Attempt lifecycle |
| `src/presentation/driver.ts` | Visual operation ownership and cancellation |
| `src/rendering/pixi-board.ts` | Retained sprites |
| `src/levels/schema.ts` | Versioned level definitions |
| `src/editor/LevelEditor.tsx` | Handcrafted level authoring |
| `src/simulation/simulator.ts` | Headless playtesting |
| `src/campaign/progress.ts` | Progress and idempotent rewards |

## Interfaces and contracts

A cell is either void or playable. A playable cell contains at most one occupant, an optional compatible overlay and an optional underlay. An occupant ID is unique within an attempt. Transport connections do not imply swap or match adjacency. A renderer cannot mutate domain state.

Commands identify occupants and expected cells. The engine validates both at execution. Rejected commands do not spend moves or consume randomness. This is a target safety invariant, not a claim about King internals.

Logical events carry an integer timestamp and a unique sequence number. The domain owns event scheduling. GSAP consumes visual operations. XState owns attempt lifecycle. React owns screens and HUD. PixiJS owns retained scene objects. No animation callback decides a match or a reward.

The equal-time gameplay priority, transport eligibility, blast interaction with moving occupants, match precedence and special activation matrix remain blocked by evidence IDs M03–C03. Do not substitute earlier proposed rules.

## Data and control flow

1. Capture pointer intent and expected occupant identity.
2. Validate the command against the current logical state.
3. Apply an accepted command and schedule verified rule events.
4. Emit presentation operations with stable identities.
5. Advance logical time independently of animation frame rate.
6. Reconcile visual state after cancellation or suspension.
7. Evaluate completion at the verified terminal boundary.

The same engine must run without PixiJS or GSAP. A replay records the ruleset version, level version, seed and accepted command sequence with logical timestamps. The exact random distribution is not claimed to match King.

## Campaign and economy

Sequential unlocks, replay, best score and stars. Unlimited retries. Rewards are earned through gameplay. First-completion and star rewards must be idempotent. Exact reward amounts, booster pricing and difficulty bands are provisional product tuning, not parity requirements. Use original artwork and level layouts.

## Level tooling

Validate imported JSON with Zod. Reject invalid references and incompatible layers. The editor and simulator use the same domain engine as gameplay. Simulated agents receive visible state only, not future RNG. Use separate calibration and evaluation seeds. Report win rate, move usage, score, shuffles and objective shortfall. No automated layout changes without designer approval.

## Failure behavior and validation

Reject unsupported rulesets and malformed levels before starting an attempt. Bound generation and shuffle attempts. Report an explicit failure instead of looping indefinitely. Suspend logical time when the page is hidden. Dispose timelines and renderer resources on exit. Persist versioned progress under a game-specific namespace. Storage failure must be visible and must not corrupt in-memory progress.

Validate with the proposed `pnpm typecheck`, `pnpm lint`, `pnpm build` commands once the foundation exists. No new automated tests are requested. Manual verification must include replay equivalence, invalid input, suspension, resize and reward idempotency.

## Known limits

This contract defines architecture and product constraints. It does not resolve the mechanical evidence gate. Exact gameplay implementation must wait for approved observations.