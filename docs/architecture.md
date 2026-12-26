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
