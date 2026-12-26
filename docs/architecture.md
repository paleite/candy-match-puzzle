# Existing architecture

The following describes the current implementation, not a claim of verified parity.

| Path | Ownership |
|---|---|
| src/domain/core.ts | Game, Candy, Board, createGame |
| src/domain/topology.ts | Validated transport DAG |
| src/domain/event-queue.ts | Integer logical ticks, phase and sequence ordering |
| src/domain/resolution.ts | Resolution, advanceResolution, presentation events |
| src/domain/interaction.ts | OccupantReference, SwapCommand, validateCommand |
| src/domain/match-resolution.ts | resolveMatches, special creation |
| src/domain/execute-effects.ts | executeEffects, chain activation and damage events |
| src/domain/damage.ts | applyDamage, layers and occupant removal |
| src/domain/transport.ts | Transport reservations |
| src/domain/delayed-effects.ts | Armed wrapped lifecycle |
| src/machine/game-machine.ts | Attempt orchestration |
| src/GameScreen.tsx | Tick interval, HUD and attempt screen |
| src/PixiBoard.tsx | Retained sprites, GSAP timelines and pointer capture |
| src/levels/schema.ts | Zod level boundary |
| src/editor/LevelEditor.tsx | JSON authoring and playtest |
| src/simulation/simulator.ts | Headless play |
| src/campaign/progress.ts | Versioned progress |
| src/campaign/Overworld.tsx | Unlocks and replay |

Domain state is authoritative. Input identifies expected cell and occupant ID; validate at execution. Moving occupants logically occupy reserved destinations. Scheduler phase order is effect, arrival, match, transport, input, terminal. Earlier-phase same-tick work restarts selection. Domain does not depend on rendering.

Presentation currently emits per-advance event arrays; Pixi consumes them and reconciles retained sprites. This is not yet a guaranteed lossless event stream. A global swap timeline can delay unrelated input; correcting this requires an explicit presentation ownership plan. Do not let animation callbacks advance domain time.

Damage currently treats adjacent match hits as direct hits, which can incorrectly remove jelly beneath a blocker. See the first mechanical correction plan. Match groups are currently processed individually; wave-wide protection requires further specification.

See the rule ledger for intended mechanics. Historical proposed paths in the target contract are not instructions to create duplicate modules.

## Planned module ownership (target, not implemented)

These paths are proposed by the linked [work packages](implementation-plan.md). They do not exist in the current source tree. Apply the plans in numeric order and extend the existing modules above.

| Plan | Proposed path | Ownership |
|---|---|---|
| [02](implementation/02-match-wave-protection.md) | `src/domain/match-wave.ts` | Match-wave identity, creation protection, activation deduplication and creation anchors |
| [03](implementation/03-presentation-and-input.md) | `src/domain/presentation.ts` | Sequenced presentation events and cumulative attempt log |
| [03](implementation/03-presentation-and-input.md) | `src/presentation/driver.ts` | Presentation event consumption, per-occupant animation ownership, cancellation, suspension, reconciliation and terminal signaling |
| [04](implementation/04-scoring-and-objectives.md) | `src/domain/scoring.ts` | Score attribution, objective summary, stars, terminal result accounting and `AttemptResult` |
| [05](implementation/05-editor-and-calibration.md) | `src/editor/editor-state.ts` | Pure typed editor state, operations, undo/redo and JSON validation |
| [05](implementation/05-editor-and-calibration.md) | `src/editor/LevelGrid.tsx` | 8x8 graphical level grid |
| [06](implementation/06-campaign-and-boosters.md) | `src/domain/shuffle.ts` | Shared bounded shuffle and legal-command helper |
| [06](implementation/06-campaign-and-boosters.md) | `src/domain/boosters.ts` | Booster command validation, inventory spend and deterministic booster execution |
| [07](implementation/07-artwork-and-audio.md) | `src/assets/manifest.ts`, `src/assets/art-loader.ts`, `src/assets/pixi-art.ts` | Typed asset inventory, preload state and texture-backed Pixi views with procedural fallback |
| [07](implementation/07-artwork-and-audio.md) | `src/audio/preferences.ts`, `src/audio/audio-manager.ts`, `src/audio/sound-events.ts` | Mute preference, categorized audio lifecycle and presentation-event sound mapping |
| [07](implementation/07-artwork-and-audio.md) | `public/assets/images/`, `public/assets/icons/`, `public/assets/audio/` | Original image, icon and audio asset files |
| [08](implementation/08-pwa-and-lifecycle.md) | `src/lifecycle/page-lifecycle.ts` | Page visibility, suspension, attempt activity and reload coordination |
| [08](implementation/08-pwa-and-lifecycle.md) | `src/pwa/register.ts`, `src/pwa/UpdatePrompt.tsx` | Service worker registration, safe update state and update prompt |
| [08](implementation/08-pwa-and-lifecycle.md) | `public/manifest.webmanifest`, `public/sw.js` | Web app manifest and versioned service worker |
