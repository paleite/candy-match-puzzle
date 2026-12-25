# Implementation Plan: strict-fidelity match-three campaign

## Current implementation authorization

User decision (2026-12-25): published descriptions and existing repository implementations are sufficient for the initial implementation. Controlled observations are deferred. Historical evidence gates below describe parity uncertainty, not implementation blockers. Record each rule as documented, adopted from prior art, or a provisional design decision. Never label prior art as observed King behavior. Resolve conflicts explicitly before coding the affected rule. Strict observable fidelity remains the target, not a verified claim.


## Goal

Create a runnable evidence workbench first. Implement the game only after the mechanical rules are approved for a selected client variant.

## Current state

No target repository has been inspected or created. Assume greenfield. Earlier selected source inspection established the following reference patterns:

- Water Sort: `src/lib/water-sort/machine/game-machine.ts`, `animation/presentation-scheduler.ts` and `animation/timelines.ts` under the same directory tree separate XState orchestration and GSAP presentation dependencies.
- Cake Slice: `src/game/random.ts` uses explicit seeded randomness. `src/store/placement-queue.ts` separates queued commands and visible state. `src/lib/page-lifecycle.ts` handles page visibility. `src/lib/persistence.ts` validates versioned storage. `vite.config.ts` configures GitHub Pages and prompt-based PWA updates.
- Reference inspection was selective. Do not claim that the proposed foundation reproduces the full lint policy or CI configuration.

## Target design

Use the canonical target contract in `docs/specification/target-contract.md`. All target paths are proposed. Copy the supplied `foundation/` contents to the repository root. The foundation is an evidence workbench, not a playable game.

## File map

| Action | Path | Symbols | Purpose |
|---|---|---|---|
| Create | `package.json` | scripts | Dependencies and validation |
| Create | `tsconfig.json` | compilerOptions | Strict TypeScript |
| Create | `vite.config.ts` | default config | Vite and Pages base |
| Create | `eslint.config.mjs` | default config | Initial lint policy |
| Create | `index.html` | root | Browser entry |
| Create | `src/evidence.ts` | EvidenceSchema, missingRules | Evidence validation and coverage |
| Create | `src/main.tsx` | App | Import and inspect evidence |
| Create | `docs/research/mechanical-evidence.md` | — | Copy research document |
| Create | `docs/specification/target-contract.md` | — | Copy target contract |

## Implementation steps

### 1. Establish the workbench

**Files:** Create the seven foundation files listed above. Their complete contents are supplied in `foundation/`.

**Changes:** Copy files without changing gameplay assumptions. Run `pnpm install` and commit the generated `pnpm-lock.yaml`. Record the resolved Node and pnpm versions. If dependency resolution fails, resolve compatible versions before continuing. Do not silently downgrade the agreed runtime libraries.

**Validation:** Run `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm dev`. Confirm that the evidence workbench renders. The supplied code has not been built in this environment.

### 2. Establish the evidence gate

**Files:** Create `docs/research/mechanical-evidence.md` and `docs/specification/target-contract.md` from the supplied documents. Create `docs/research/observations.json` with `[]`.

**Changes:** Collect the cases in the research matrix. Record observations using `EvidenceSchema`. Approval requires review of every discriminating case, not just one record per rule ID. `missingRules` is a coverage indicator only. Do not treat it as an automatic release gate.

**Validation:** Import `[]` and confirm all 18 rule groups are missing. Import malformed JSON and confirm an error appears. Confirm an approved observation for a different variant does not reduce missing coverage.

### 3. Resolve the mechanical gate (blocked)

**Files:** Proposed `docs/specification/{matching,special-candies,blockers,gravity,interaction-contract,resolution-contract,randomness}.md`.

**Changes:** Translate reviewed evidence into complete rule tables. Specify equal-time event priority, command acceptance, effect footprints, transport reservations, cancellation, terminal ordering and randomness limitations. Resolve contradictory observations by variant. Do not implement from hypotheses.

**Validation:** Each rule references evidence and has an explicit outcome for each discriminating case. Human reviewer approves the selected variant and all unresolved limitations.

### 4. Domain and scheduler (blocked by step 3)

**Files:** Proposed `src/domain/{board,topology,random,resolution,scheduler}.ts`, `src/machine/game-machine.ts`.

**Changes:** Implement the verified rule tables using stable identities, explicit RNG and a logical event queue. Define event priority from evidence before writing resolution code. Keep the engine independent of DOM, PixiJS and GSAP.

**Validation:** Replay the same recorded commands and seed at different presentation speeds. Confirm identical authoritative outcomes. Verify every approved mechanical observation manually.

### 5. Presentation (blocked by step 4)

**Files:** Proposed `src/presentation/driver.ts`, `src/rendering/pixi-board.ts`, `src/components/game/GameScreen.tsx`.

**Changes:** Use PixiJS retained sprites and GSAP timelines. Cancel obsolete operations by stable identity. Keep logical time independent of animation callbacks. Freeze on suspension and reconcile on resume. Adopt reference repository PWA and lint conventions after inspecting their complete configurations.

**Validation:** Confirm independent local input, conflicting input, resize, suspension and cancellation against the approved rules. Confirm no continuous application rendering when idle.

### 6. Authoring and campaign (blocked by step 4)

**Files:** Proposed `src/levels/schema.ts`, `src/editor/LevelEditor.tsx`, `src/simulation/simulator.ts`, `src/campaign/progress.ts`, `src/components/campaign/Overworld.tsx`.

**Changes:** Build a Zod-validated level format and editor. Run headless simulations without exposing future RNG. Author ten original levels after the mechanics stabilize. Add sequential unlocks, stars, replay, earned boosters and versioned persistence. Tune reward amounts and difficulty with simulation and playtesting. Add original candy artwork and audio.

**Validation:** Import and reject malformed levels. Confirm reproducible simulation. Complete, replay and reload levels. Confirm no duplicate rewards, no ads, no purchases and unlimited retries.

## Edge cases and failure behavior

- Invalid evidence imports preserve the previous evidence list.
- Unapproved and inconclusive evidence cannot satisfy coverage.
- Contradictory evidence blocks the relevant rule.
- Missing gameplay evidence blocks engine implementation, not workbench development.
- Do not invent exact King RNG behavior.

## Acceptance criteria

The unblocked milestone is complete when the workbench builds, validates evidence imports and reports variant-specific coverage. No gameplay is enabled. The full game milestone remains blocked until step 3 is complete. No automated tests are added.

## Open questions

Which current client variant is the reference? What observable outcomes resolve the evidence matrix? Can strict fidelity accept statistical rather than exact parity for hidden random behavior? These are empirical or scope gates, not permission to invent mechanics.

## Delivery limitations

Complete code is supplied for the unblocked evidence workbench only. The game engine, presentation, editor and campaign do not have complete implementation code because their contracts depend on unresolved mechanics. Dependencies, lint and build have not been executed. The foundation does not yet include PWA registration, CI or the full reference lint policy.