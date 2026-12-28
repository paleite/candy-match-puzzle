# Implemented architecture

This document describes module ownership and flow confirmed in the committed source tree. It does not claim verified mechanical, visual or device parity.

![Implemented architecture schematic based on committed source](diagrams/implemented-architecture.svg)

The [implemented architecture schematic](diagrams/implemented-architecture.svg) is a source-based flow of the implemented modules, not measured behavior or performance.

## Implemented flow

- `src/main.tsx` mounts `Overworld` by default, `LevelEditor` with `?editor`, or the evidence workbench with `?evidence`. Game/editor screens are wrapped in `ArtPreloadGate`, which waits for every decoded image texture before mounting; the evidence workbench stays ungated. It calls `installPageLifecycle()`, `registerServiceWorker()` and renders `UpdatePrompt`.
- `PixiBoard` captures pointer intent and `referenceAt()` reads authoritative `game.board` and `moving`, not sprite positions or animation timelines. `GameScreen` sends `PRESS`, `SWAP`, `USE_BOOSTER`, `TICK` and `RESTART` intents to the XState `gameMachine`.
- `src/machine/game-machine.ts` owns attempt `resolution`, selection, attempt `generation`, booster inventory, receipts and errors. It validates input against the authoritative board and runs `advanceResolution` with `gameplayRules`; resolution budgets are bounded.
- The domain is authoritative. `core`, `topology`, `event-queue`, `random`, `resolution` and `gameplay-rules` coordinate match resolution, match waves, direct versus adjacent damage, specials, combinations, causality, transport, delayed wrapped effects, dispenser spawning, scoring, bounded shuffle and boosters. Logical events determine outcomes; animation callbacks do not advance domain time. `tests/domain` exercises the domain directly through Vitest (`pnpm test`).
- Domain resolutions append sequenced payloads with `{ sequence, tick }` to a cumulative `PresentationLog` in `src/domain/presentation.ts`. The log lives in `Resolution` inside XState snapshots and is never reset mid-attempt.
- `GameScreen` passes the log, snapshot and attempt generation to `PixiBoard`. `PixiBoard` hosts a `PresentationDriver` that consumes events in sequence order, owns per-occupant GSAP handles, cancels stale work, reconciles to the authoritative snapshot, respects reduced motion and signals `terminalPresented`. `GameScreen` gates the win/loss overlay and sound mapping on terminal presentation.
- `src/assets/manifest.ts` defines typed image and audio inventories. `art-loader.ts` fetches and decodes the active sprite atlas once (WebP primary, PNG fallback, retrying failures), slices Pixi frame textures from the decoded atlas image, loads the standalone `ui-panel` background, and publishes load state; `resolution.ts` selects `standard` half-size frames for DPR <= 2 or `full` masters for higher densities. `SpriteIcon.tsx` renders CSS sprite backgrounds from the same atlas for DOM UI icons. `pixi-art.ts` renders texture-backed `OccupantArt`, `BoardBackdrop` and `CellLayerArt` including circular selection, hint glow behind occupants and Color Bomb target rings. `pixi-effects.ts` plays delayed damage, fish travel/impact, Color Bomb target-tinted beams, stripe traversal and staged wrapped blasts. `AudioManager` manages categorized music and effects, gesture unlock, mute preference and pause/resume; `sound-events.ts` maps presented log events to sound effects. See [runtime sprite atlas](artwork/runtime-sprites.md) for the build pipeline.
- `src/campaign/progress.ts` loads and saves versioned progress v2 in `localStorage` with Zod validation and v1 migration, plus strictly validated `attempt:v1` resumable attempts. `Overworld` presents a viewport-contained winding map of sequential levels with internal map scrolling, resumes a validated attempt, records attempt results and consumed boosters idempotently, and keeps progress in memory when storage fails. `src/ui/` supplies jelly buttons, modal confirmations (required for destructive or resource-spending actions; advancing from a won level is direct), priority HUD and star components.
- `src/main.tsx` attaches `AudioManager` once at the app root and preloads audio; screen components only select music/ambient tracks, so level transitions and remounts do not tear down the `AudioContext` or lose unlocked audio. `GameScreen` fits within `100dvh` with the board as the flexible primary area, compact icon-first objectives/boosters and no page overflow.
- `src/editor/editor-state.ts` owns pure typed editor state, painting operations, undo/redo history and JSON validation. `LevelGrid` renders an accessible 8x8 grid; `LevelEditor` provides graphical authoring, topology editing, JSON import/export, playtest and calibration. `simulation/simulator.ts` and `drain-resolution.ts` share the logical rules headlessly. `simulation/difficulty.ts` adds static match-geometry diagnostics and combined difficulty reports; `LevelEditor` shows structure warnings and attempts per solve, and `tools/difficulty-report.mjs` prints the same report for every campaign level via `pnpm difficulty`. See [level difficulty assessment](research/difficulty-assessment.md) for metric definitions and usage.
- Page lifecycle and PWA controls are implemented. `page-lifecycle.ts` suspends and resumes the active presentation driver and audio on visibility/pagehide/pageshow and tracks attempt activity. `pwa/register.ts` registers `public/sw.js`, queues updates while an attempt is active, and `UpdatePrompt` renders update state. `sw.js` maintains versioned shell and runtime caches; the `precache-manifest` Vite plugin emits `precache-manifest.json` so all content-hashed JS/CSS chunks are precached for offline play, while stable public assets — including `assets/sprites/` — revalidate network-first with cache fallback. `public/manifest.webmanifest` and original files under `public/assets/` provide installable PWA and asset metadata.
- `.github/workflows/pr-validation.yml` runs typecheck, lint and build. `.github/workflows/pages.yml` runs lint and build, verifies PWA build outputs (`dist/index.html`, `dist/sw.js`, `dist/manifest.webmanifest`, `dist/precache-manifest.json`, icons), and deploys `dist` to GitHub Pages.

## Architectural contracts

- Domain state is authoritative. Input identifies expected cell and occupant ID; validate at execution. Moving occupants logically occupy reserved destinations. Arrivals move occupants into a `settling` set; match detection excludes moving and settling occupants. Candidate groups are partitioned against one exact projection of committed transport. A pattern is deferred only when the projected settled board changes that pattern's member positions or classification. The projection repeatedly calls the same `planTransport()` and `applyTransport()` used by execution, so joint arrivals, competing destinations, global edge priority, dynamic diagonal fallback and vacancy propagation share one transport implementation. Projection excludes future random dispenser spawns and future special effects.
- Match eligibility uses one in-flight contract in `src/domain/eligibility.ts`: `inFlightIds()` is `moving ∪ settling`; `isSelectableOccupant()` requires a settled, unlocked, non-armed occupant at the expected identity. Swap validation, special activation snapshots, match detection, delayed Wrapped checks and game-machine selection use that contract. Transport sources exclude the current `moving` set and overlay; arrived occupants in `settling` can be allocated again in the same transport phase, which implements multi-cell falls. Logical blasts still hit the board position, including an occupied moving destination, and cancel the pending arrival.
- Domain time uses integer ticks and the scheduler phase order effect, arrival, match, transport, input, terminal. An arrival only schedules transport; transport settles the arrival set and schedules a post-transport match when arrivals occurred. Earlier-phase same-tick work restarts selection. Resolution and effect budgets are bounded and exhaust to a failed attempt rather than unbounded looping.
- Deferred match context is owned, not global. `src/domain/match-context.ts` defines `MatchContext` with `pendingOwners`, `deferred`, and independent `MatchOwner` claims. A `DeferredMatch` owns stable member occupant IDs and references independent owner claims. Claims merge by owner ID when formations interact and split by member occupant ID when a formation splits. `recordDamage()` removes a deferred formation when any member disappears, releasing its context. Match events are context-free wakeups. `scheduleMatchWakeup()` keeps at most one pending match wakeup at the earliest required tick, so stale events cannot restore expired context.
- Ready match commitment is explicit. `resolveMatches()` classifies ready groups from one settled snapshot, reserves creation anchors and original anchor occupant IDs before executing any ready group, then executes ready plans in deterministic group order. A planned creation is canceled when an earlier ready effect consumed its original anchor occupant. Surviving creations are placed only at empty anchor cells after all ready damage. Each ready group carries its original causes through damage, scoring and chocolate attribution.
- Swap eligibility is identity- and occupancy-based. Two specials always combine; Color Bomb with a non-licorice ordinary candy and Fish with an adjacent ordinary non-licorice, non-armed, non-overlay candy activate without requiring a match. Other single-special swaps require a resulting match, and the special activates only when its destination anchor belongs to a resulting match group. A matched Striped/Wrapped/Fish special is classified and consumed inside the match wave so pre-activation cannot erase the formation that creates another special. Licorice swaps require a match; Color Bomb + licorice remains rejected.
- Damage distinguishes direct hits (occupant removal, overlay, jelly, frosting, chocolate) from adjacent hits (blockers only: licorice, frosting, chocolate), deduplicated per effect. Overlay layers absorb direct hits before occupant removal while direct hits still decrement jelly/frosting; adjacent match hits do not damage jelly or overlay. Multiple distinct match groups in one wave remain separate until per-command causes settle.
- Match waves carry identity, creation protection, activation deduplication and preferred creation anchors across matches, chains and delayed wrapped effects. Deferred formations preserve preferred anchors through owned occupant claims and re-resolve them on the later settled board. Newly created specials are protected against another group and same-wave delayed Wrapped effects; independent later waves do not inherit protection. Wrapped second-blast delay checks the shared in-flight contract. Terminal evaluation clears wave state and match context.
- Transport uses one shared destination contract, `canReceiveCandy`: playable, empty, no frosting and no chocolate; overlay is allowed as a destination because it locks the arriving occupant. Sources require a non-moving, non-overlay occupant. Explicit diagonal edges and dynamic diagonal fallback both defer to vertical supply; overlay cells block vertical supply and dispenser spawn uses the same destination contract. `projectTransport()` derives every dependency prediction from `planTransport()` and `applyTransport()`.
- Chocolate spread causality is per command. A command completes only while a pending effect, a pending arrival destination, a pending match owner, or a member cell of an active deferred formation still carries that command's cause. Unrelated moving candies, completed commands, destroyed formations and stale wakeups do not keep a command pending or suppress completion.
- Logical/presentation separation is enforced. Sequential presentation events are lossless through the cumulative log, `PresentationDriver` validates sequence order, and no animation callback advances domain time or gates pointer input. `src/presentation/timing.ts` owns typed calibration durations in seconds, calibrated from public reference observation rather than exact engine measurements. Wrapped events carry `phase`, `occupantId` and `targetCells`; the second phase and its matching damage receive an inter-blast anticipation delay. Stripe events carry the domain `targetCells` footprint and cause metadata; downstream special presentation and per-cell destruction stagger by propagation distance. Color Bomb combinations emit the bomb event and `conversion` events as the swap completes; reference frames show target-color candies already transformed into striped sprites before the lightning burst. Converted target sprites resync to their new special art and persist until destruction (no transient overlay), while converted-special activations follow the beam and conversion timing in row-major 0.16 s waves. Bomb events render target beams/flashes for both color-target and whole-board bomb combinations. Fish target damage receives the fish travel causal delay. Accepted swaps delay same-command effects until the swap completes; special activation delays propagate to child damage so candies impact after the visual wave reaches them. Failed swap operations still complete when their swapped occupants are removed by the match. Multi-event presentation waves use bounded cascade stagger. `PixiBoard` moves removed occupants to the crush layer immediately, waits until their impact delay, then plays an opaque windup, collapse, white flash and colored shard burst; armed wrapped sprites pulse during anticipation. While any crushed sprite is alive, newly spawned sprites are created hidden, falling movements are paused, and crushes on still-hidden cascade candies are queued; release reveals refill candies and starts falls only after the last crushed sprite is gone. Match resolution emits `creation` events for placed specials; the driver relays the anchored creation effect with the swap/match-clear delay, tracks each created occupant's visible-creation deadline, and delays any later activation or removal of that occupant until the creation burst finishes. `PixiBoard` reveals the created special at its creation timing with a special spawn pop and a dedicated burst (stronger gold/colored burst for Color Bombs), and `createBoardEffect` renders the anchored flash, ring, sparkles and bomb bits. Creation reveal starts with the accepted swap or match-clear delay rather than waiting for crush collapse, matching 60 fps reference frames where the special appears ~0.17–0.20 s after swap motion starts. Explicit causal delays are never stacked with the generic in-update cascade stagger, so Color Bomb conversion/activation waves and multi-event combos keep their ordered timing. Animation callbacks coalesce canvas renders through one microtask-scheduled render per tick, and compact layouts reduce simultaneous decorative sprites. The level screen is fixed to the dynamic viewport and locks page scrolling while mounted.
- Randomness is seeded through `nextRandom` (Mulberry32) with explicit state transitions; logical outcomes do not depend on wall-clock time or animation speed.
- Imported data is validated at boundaries with Zod: level schema, editor JSON import, progress storage/migration and evidence import.

### Architectural invariants

| Invariant | Responsible boundary |
|---|---|
| Each occupant has one authoritative identity and position | `core.ts` board and `transport.ts` `applyTransport()` |
| Each committed destination has one owner | `transport.ts` `planTransport()` disjoint reservations |
| Match eligibility is coherent | `eligibility.ts` `inFlightIds()` and `isSelectableOccupant()`, `specials.ts` `eligibleGroups()` |
| Independent operations retain independent context | `match-context.ts` `MatchOwner` claims attached to `DeferredMatch` records |
| Match classification precedes committed destructive execution | `match-resolution.ts` ready plans and creation-anchor reservation |
| A committed match is consumed at most once | `match-resolution.ts` ready snapshot and `execute-effects.ts` damage accounting |
| Special activation follows its causal lifecycle | `execute-effects.ts`, `match-wave.ts` activation dedup and `match-resolution.ts` wave commitment |
| Completed operations retain no obsolete dependencies | `recordDamage()` pruning, `reconcileContext()` and `gameplay-rules.ts` `completeCommands()` |
| Logical outcomes do not depend on presentation timing | `resolution.ts` integer event queue and `presentation.ts` append-only log |
| Random decisions are reproducible | `random.ts` seeded Mulberry32 transitions |

Evidence remains provisional. The [rule ledger](specification/rule-ledger.md) is not a King parity claim; controlled observations remain deferred; historical proposed paths are not instructions to create duplicate modules. Full provenance constraints are recorded in [implementation-plan.md](implementation-plan.md), and verification or commit evidence belongs in PR #13.

## Implemented module ownership

### Domain

| Path | Ownership |
|---|---|
| src/domain/core.ts | `Game`, `Candy`, `Board`, `createGame`, board size and colors |
| src/domain/topology.ts | `TopologySchema` and validated transport topology; campaign builder emits vertical edges only, while `transport.ts` adds bounded diagonal fallback into pockets with no vertical supply |
| src/domain/event-queue.ts | Integer logical ticks, phase/sequence ordering and bounded `advance` |
| src/domain/random.ts | `nextRandom` seeded Mulberry32 transition |
| src/domain/eligibility.ts | `inFlightIds`, `isInFlight`, `isSelectableOccupant` shared occupancy and selection eligibility |
| src/domain/match-context.ts | `MatchOwner`, `DeferredMatch`, `MatchContext`, owner claims, damage pruning and pending-context causes |
| src/domain/resolution.ts | `Resolution` including `moving`, `settling` and `matchContext`, `MatchRequest`, `createResolution`, `enqueueCommand`, `emitPresentation`, `scheduleMatchWakeup`, `advanceResolution`, `ResolutionRules` |
| src/domain/gameplay-rules.ts | `gameplayRules` assembly, `completeCommands`, `evaluateTerminal`, wave clearing and legal-command re-export |
| src/domain/interaction.ts | `OccupantReference`, `SwapCommand`, `validateCommand` using selectable in-flight eligibility and Fish/Color Bomb rules |
| src/domain/command-resolution.ts | `acceptCommand` execution-side validation, move spend, in-flight match snapshot, pending owner registration and match-wave activation for matched specials |
| src/domain/match-resolution.ts | `resolveMatches`, authoritative transport projection dependency check, owned ready/deferred partition, snapshot ready-plan commitment and anchor cancellation |
| src/domain/match-wave.ts | `WaveState`, `startWave`, `activeWave`, `storeWave`, `activateStoredWave`, `clearWaves`, `protectedIndices`, `chooseCreationAnchor` |
| src/domain/effects.ts | `DamageEffect`, direct/adjacent target normalization via `effectTargets` |
| src/domain/execute-effects.ts | `executeEffects`, chain activation, activation deduplication and damage/special presentation payloads |
| src/domain/damage.ts | `applyDamage` direct versus adjacent layer and occupant accounting |
| src/domain/specials.ts, src/domain/special-effects.ts, src/domain/combinations.ts | Match groups, special footprints, damage effects and combination planning |
| src/domain/causality.ts | Cause attribution, `mergeCauses`, `recordDamage` with deferred-formation pruning |
| src/domain/transport.ts | `canReceiveCandy`, `planTransport`, `applyTransport`, `projectTransport`, transport reservations, vertical-supply priority and logical occupancy application |
| src/domain/delayed-effects.ts | Wrapped effect scheduling, shared in-flight guard and wave-preserving resolution |
| src/domain/spawn.ts | Dispenser spawning through `canReceiveCandy` |
| src/domain/drain-resolution.ts | Headless scheduler drain |
| src/domain/presentation.ts | Sequenced `PresentationEvent`, cumulative `PresentationLog`, `appendPresentation` |
| src/domain/scoring.ts | `scorePoints`, `scoreDamage`, `starsForWin`, `objectiveState`, `finalizeAttempt`, `attemptResult` |
| src/domain/shuffle.ts | `hasLegalCommand` and bounded `shuffleEligible` |
| src/domain/boosters.ts | `BOOSTER_IDS`, `BoosterInventory`, `validateBooster`, `spendBooster`, `submitBooster` |
| tests/domain/fixtures.ts | Deterministic board/topology/blocker fixtures and `Resolution` event builders |
| tests/domain/*.test.ts | Vitest suites labelled `[reference-conformance]`, `[architectural-invariant]` or `[characterization]` |

### Application and presentation

| Path | Ownership |
|---|---|
| src/machine/game-machine.ts | XState `gameMachine` attempt orchestration, selection validation, ticks, swaps, restart and booster commands |
| src/GameScreen.tsx | HUD, objectives, stars, booster controls, busy tick loop, terminal overlay gate, sound mapping and win callback |
| src/PixiBoard.tsx | Retained sprites, pointer capture, `PresentationDriver` host scene, GSAP animation handles, spawn pop/bounce, idle move hints and cascade/special choreography |
| src/presentation/driver.ts | `PresentationDriver` event consumption, per-occupant ownership, cancellation, reconciliation, reduced motion, suspend/resume, terminal signaling and active-driver registration |
| src/assets/manifest.ts, src/assets/art-loader.ts, src/assets/resolution.ts, src/assets/ArtPreloadGate.tsx, src/assets/pixi-art.ts, src/assets/pixi-effects.ts | Typed asset inventory, resolution tiers, blocking preload/decode gate with retry, texture-backed Pixi views and timed board effects |
| src/audio/preferences.ts, src/audio/audio-manager.ts, src/audio/sound-events.ts | Mute preference, app-root audio attachment across screen transitions, categorized audio lifecycle and presentation-log sound mapping |
| src/lifecycle/page-lifecycle.ts | Page visibility suspension, driver/audio resume coordination and attempt activity |
| src/pwa/register.ts, src/pwa/UpdatePrompt.tsx | Service worker registration, safe update state, attempt-aware queueing and update prompt |
| src/campaign/progress.ts, src/campaign/Overworld.tsx, src/ui/ | Progress v2 schema/migration, attempt persistence, rewards, booster consumption, map campaign UI, priority HUD, jelly buttons and hard-coded confirmations |
| src/editor/editor-state.ts, src/editor/LevelGrid.tsx, src/editor/LevelEditor.tsx | Typed editor state, undo/redo, 8x8 grid, JSON validation/import/export, playtest and calibration UI |
| src/levels/schema.ts | Zod `LevelSchema` boundary and level types |
| src/levels/campaign.ts | 20 original 8×8 campaign levels with shaped boards, jelly, frosting and target objectives; Level 3 includes four two-layer turtle blockers as a frosting-style visual variant |
| src/simulation/simulator.ts | Seeded calibration/evaluation splits, move selection, `runCalibration`, attempts-per-win and objective-completion metrics |
| src/simulation/difficulty.ts | `analyzeLevelStructure` match-geometry diagnostics and `assessLevelDifficulty` combined report |
| tools/difficulty-report.mjs | Node/Vite SSR CLI (`pnpm difficulty`) printing or exporting campaign difficulty reports |
| src/evidence.ts | `EvidenceSchema`, `EvidenceListSchema` and coverage-indicator `missingRules` |
| src/main.tsx | Entry routing, lifecycle installation, service worker registration and `UpdatePrompt` mount |

### Platform, assets and workflow

| Path | Ownership |
|---|---|
| public/sw.js | Versioned shell/runtime caching, precache-manifest chunk precaching, public-asset revalidation, navigation fallback and update activation |
| public/manifest.webmanifest | Web app manifest and icon metadata |
| docs/artwork/source/, public/assets/sprites/, public/assets/icons/, public/assets/audio/ | Canonical source artwork, WebP/PNG sprite atlases, icons and audio assets |
| index.html, vite.config.ts | PWA metadata links, Pages-compatible base path and build-time `precache-manifest.json` generation |
| .github/workflows/pr-validation.yml, .github/workflows/pages.yml | Typecheck/lint/build validation; PWA output checks and Pages deployment |

## Evidence constraints

- The 2026-12-25 maintainer decision authorizes implementation from published descriptions, prior art and existing repository code. Controlled King observations remain deferred, and the decision does not establish parity.
- Rules in the [rule ledger](specification/rule-ledger.md) remain provisional. Record them as documented, adopted from prior art or provisional project decisions; never label prior art as observed King behavior.
- `missingRules()` in `src/evidence.ts` is a coverage indicator, not an automatic release gate. No approved controlled observations were collected, and `docs/research/observations.json` was never created.
- Exact proprietary RNG, server experiments and hidden difficulty adjustment remain outside observable parity. Original assets, unlimited retries, earned boosters only and no ads or purchases remain the project constraints.
