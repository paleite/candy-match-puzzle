# Implementation plan: presentation polish and direct-input parity

## Goal

Close the concrete presentation and input gaps found while comparing the current build with Candy Crush Saga, and record the remaining UI-stylization work as an explicit design plan. Authoritative game outcomes remain in the domain engine and are independent of animation callbacks, timers or pointer rendering.

Status: input, selection, crush, fish and Color Bomb targeting, artwork preload/resolution delivery, jelly button feedback, confirmations, persistence, map-style Overworld, HUD/result motion, board spawn/cascade/hint motion, special-effect choreography and the campaign gravity correction are implemented in source in this revision. These are original product-direction improvements, not a claim of visual or mechanical parity.

## Reference findings

### Selection indicator (observed in public 2025 recording)

Frame 277.75 s of the analyzed `gameplay-2025-1080.mp4` recording (see [animation-resources.md](../research/animation-resources.md) for provenance and limits) shows the selected candy during a vertical swap:

- The indicator is a **circular white/cyan ring**, not a square or rounded-square tile outline.
- The ring is drawn **behind the candy sprite**, on the board/tile side of the stack. The moving candy visibly passes in front of the ring.
- The ring is larger than the candy body and leaves a clear gap around it. The recording is a public third-party capture of an unknown client build; this is a visual observation for that recording, not a version-pinned King rule.

### Direct controls and special activation (published documentation)

- King's [Controls: how to switch and match candies](https://candycrush.zendesk.com/hc/en-us/articles/360000750278-Controls-how-to-switch-and-match-candies) describes selecting and dragging a candy to swap it; a move pops candies when it creates a match.
- King's [Color Bomb article](https://candycrush.zendesk.com/hc/en-us/articles/13940218109469-Learn-all-about-the-Color-Bomb) describes combining a Color Bomb with a regular candy to clear all candies of that color and combining it with another special for stronger effects.
- King's [Tap & Swipe Special Candies article](https://candycrush.zendesk.com/hc/en-us/articles/36873468198429-New-ways-to-tap-and-swipe-Special-Candies) documents tap-to-activate and swipe-to-activate specials as a **limited test feature** alongside the classic swipe-and-swap move. The project's chosen classic rule is recorded in [rule-ledger.md](../specification/rule-ledger.md) under `S01`: a normal special swap must create a match, a special-plus-special swap combines, and a Color Bomb plus regular candy targets the regular candy's color. A single tap/click only arms/selects a candy; it never activates a special by itself.

### Presentation gap audit

| Question / issue | Reference behavior | Current repository before this revision | Decision / work |
|---|---|---|---|
| Is the UI as stylized as Candy Crush? | Distinct chunky rounded display lettering, glossy beveled controls, bright map-style level progression, rich layered board and animated HUD/overlays | Functional original theme with system/rounded system font, pastel page gradient, pill/card controls, flat list Overworld, basic overlay entrance | **No, not yet at parity.** This revision improves typography weight, glossy button depth, board frame, HUD pop, screen entrance and victory/stars motion. Planned deeper work is listed below. |
| Selection shape and z-order | Circular ring behind the candy | Rounded-square `board-selection` sprite rendered in `overLayer` above occupants | Changed to a procedural double circular ring in the cell under-layer behind occupants (`CellLayerArt`), plus target ring separately for Color Bomb preview. |
| Drag between the last two rows/columns | A drag should commit when the gesture crosses the swap threshold | `PixiBoard` only resolved the swap on `pointerup`; dragging toward the last row/column could leave the stage and hit `pointerupoutside`, which discarded `origin` | Changed to pointer capture plus commit on `pointermove` once the drag threshold is crossed; `pointerup`/`pointerupoutside` also finish a pending drag. |
| Fish animation and crushed target visibility | Fish specials visibly travel as fish toward a specific target; impact is legible | Used a bubble (`effect-fish-trail`) as a linear projectile while the target damage event applied immediately | Added `special-fish` travel sprite with curved path, waggle/bob, bubbles, target pulse, and delayed target crush/impact by `FISH_TRAVEL_DURATION` (0.48 s). |
| Match crushing animation | Matched candies visibly pop/shrink/flash before/while shards fly | Occupant sprites were destroyed during `reconcile` before damage particle effects started; only shockwave/sparkle/fragment graphics remained | Added `crushOccupant()`: removed occupants are detached into a top crush layer and animate scale-pop, shrink, rotation and fade while damage particles run. |
| Color Bomb target visibility | The cleared color should be visible to the player | Color Bomb special presentation events carried only `special` and `anchor`; no target color/cells | Added optional `targetColor` and `targetCells` to special presentation events. Selected Color Bombs show a target-color halo on eligible candies and a status line; bomb activation rings/sparkles are tinted to the target color. |
| Special drag without a match | Classic rule does not freely activate normal specials; only combinations and Color Bomb + regular are inherently valid | `validateCommand()` returned true for any `left.special || right.special`; `PRESS` auto-submitted a special on single tap | Changed validation: unmatched special + normal is rejected, special + special combines, Color Bomb + non-licorice regular targets its color, single tap only arms/selects. Simulator tap-special command removed. |
| General animation/transition parity | Continuous polished motion across board, HUD, level map and result screens | Swap/fall/particles existed; screen changes were instant; no crush, no selection ring at all, minimal HUD/overlay motion | This revision adds the core gameplay motion and CSS transitions; deeper staged polish is planned below. |

## Current code map

| Path | Current responsibility | Effect of this revision |
|---|---|---|
| `src/domain/interaction.ts` | `validateCommand()` input authority | Classic special-swap rule; tap/self commands rejected. |
| `src/machine/game-machine.ts` | Selection and command submission | `PRESS` only selects/arms or submits the selected pair; no special tap activation. Optional validated `Game` input restores a persisted attempt. |
| `src/domain/special-effects.ts` | Special cell footprints and helpers | Adds `bombTargetColor()` deterministic target-color selection. |
| `src/domain/execute-effects.ts` | Effect execution and presentation payload creation | Bomb special events include `targetColor`/`targetCells`; fish events unchanged target field. |
| `src/domain/command-resolution.ts` | Accepted swap resolution | Color Bomb + regular emits a `special` presentation event with target color/cells before damage events. |
| `src/domain/presentation.ts` | Sequenced lossless event log | Carries extended special payload through the existing log without changing sequence rules. |
| `src/PixiBoard.tsx` | Retained scene, input capture and host animation | Circular selection comes from cell layers; crush ghosts, fish impact delay, Color Bomb preview, edge-safe drag, spawn pop/bounce, idle hint glow, cascade stagger and effect choreography. |
| `src/assets/pixi-art.ts` | Textured/procedural cell layers and occupants | Selection ring and hint glow in under-layer; Color Bomb target rings added; no overhead selection square. |
| `src/assets/pixi-effects.ts` | GSAP board effect playback | Fish swim/trail sequence, delayed effects, Color Bomb target beams, stripe beam traversal and staged wrapped blasts. |
| `src/assets/manifest.ts` | Typed image asset inventory | `special-fish`; resolution-tier variants and resolved-URL pinning for decoded assets. |
| `src/assets/art-loader.ts` | Artwork preload and texture creation | Decodes every asset once, reports progress, retries failures, reuses settled textures. |
| `src/assets/ArtPreloadGate.tsx` | Blocking artwork gate | Mounts game/editor screens only after all artwork is ready; accessible loading/progress/error/retry UI. |
| `src/assets/resolution.ts` | Resolution-tier selection | `standard` (half-size derivatives, DPR <= 2) vs `full` (masters, DPR > 2), selected once per page load. |
| `src/levels/campaign.ts` | Campaign level topology builder | Emits vertical transport edges only; `transport.ts` adds vertical-first diagonal fallback into pockets with no straight-down supply. |
| `src/GameScreen.tsx` | HUD, status copy and board host props | Color Bomb target status, animated HUD keys, jelly buttons, confirmations, attempt persistence. |
| `src/campaign/Overworld.tsx` | Campaign progression UI | Winding map-style 20-level path with unlocked/completed markers and resume support. |
| `src/campaign/progress.ts` | Progress validation and storage | Existing v2 progress retained; adds strict `attempt:v1` resumable attempt schema. |
| `src/ui/` | Reusable interaction components | `JellyButton`, `ConfirmDialog`, `GameHud`, `StarRating`. |
| `src/game.css` | Display typography, glossy controls, screen/overlay transitions | Jelly press/release motion, map, HUD, confirmation and result styling with reduced-motion guards. |
| `src/simulation/simulator.ts` | Headless calibration policy | Removes obsolete tap-special candidate command. |

## Implemented invariants

- Domain state remains authoritative: crush, fish travel, target highlights and CSS transitions never decide matches, moves, rewards or terminal status.
- `PresentationLog` remains lossless and sequenced. New payload fields are additive optional fields on the existing `special` event variant.
- `PresentationDriver` still gates terminal overlay on completion of operations and effects; delayed fish effects are tracked as ordinary effect handles, so wins wait for them.
- `prefers-reduced-motion` still suppresses swap/fall/effect playback and CSS transitions; sprites snap to authoritative cells and events are still consumed.
- Fish target crush is delayed only in presentation; the authoritative target is already selected and removed by the same domain resolution. No animation callback changes logic.
- Color Bomb target color selection follows the existing deterministic most-common eligible color rule; partner-color swaps use the partner color.
- Input still rejects stale/moving/armed/overlaid references; edge-drag handling changes only how a valid gesture reaches the existing `onSwap`/`onPress` callbacks.
- No King font, texture, level data or proprietary asset is introduced. Selection/target rings are procedural Pixi graphics; the fish sprite is the repository's original `special-fish.png`. Standard-resolution artwork is generated solely as half-size derivatives of repository-owned originals.
- Artwork consumers never mount before the preload gate reports `ready`; a failed asset shows an error/retry state instead of exposing procedural fallbacks. The evidence workbench remains independent and makes no artwork requests.
- Confirmations are presentation-only: authoritative machine actions and booster inventory writes run only after the dialog is confirmed. Persisted attempt records are validated with Zod and checked against campaign levels before the machine accepts them.
- Campaign gravity uses vertical one-row edges plus a vertical-first diagonal fallback in `planTransport`: only an empty pocket with no straight-down source (typically below a blocker) can receive a candy diagonally from an adjacent upper cell whose own downward path is blocked. Explicit diagonal/portal edges remain valid editor topology and are never auto-generated in campaign topology.

## Implemented UI stylization roadmap

These items close the UI-stylization gap without copying King assets or changing mechanics.

1. **Display typography and visual tokens.** Rounded display treatment and shared candy-jam/bevel/focus/reduced-motion CSS tokens are applied across the map, HUD, controls, dialogs and result screens. Fonts remain platform-safe system stacks rather than bundled third-party files, keeping the repository free of copied assets.
2. **Board choreography.** Spawn-pop/bounce is applied to new non-moving candies and upgraded specials while spawned falling candies keep the fall/landing animation; cascade effects stagger in presentation order; blocked/invalid swaps retain the nudge; an idle valid-move hint glow appears after 2.5 s and clears on activity. Initial board load stays settled.
3. **Special-effect pass.** Striped specials travel outward along their axis with timed cell flashes and residual sparkles; wrapped specials use a staged two-beat blast; Color Bomb uses tinted anchor-to-target beams and target rings/flashes (target visuals capped for performance). Fish travel/impact delay remains preserved.
4. **Overworld and campaign framing.** The flat list is replaced with a viewport-contained winding 20-node map trail with alternating lanes, unlocked/completed/locked states, best score/stars, current-level emphasis, accessible labels and internal map scrolling. Confirmation-before-action is now a hard-coded product decision rather than a preference. Progress keys and reward semantics are unchanged.
5. **HUD and result screens.** Score deltas, move/objective cues, low-moves warning, objective-complete state, victory star stamping and defeat/result transitions use presentation-only animations. `terminalPresented` gating and once-per-generation reward persistence remain unchanged.
6. **Accessibility and performance guardrails.** Jelly feedback, hint pulse, spawn/effect timelines and CSS transitions snap or disable under `prefers-reduced-motion`; focus-visible outlines and keyboard dialog handling remain; GSAP handles/timers/layers are cleaned up on unmount; no per-frame React state is introduced. No automated frame-rate benchmark exists in the repository, so 60 fps is not claimed as measured evidence.

## Additional implementation in this revision

### Blocking artwork preload and resolution delivery

- `ArtPreloadGate` wraps the game campaign and editor screens in `src/main.tsx`; the mechanical evidence workbench stays outside the gate and makes zero artwork requests.
- `preloadArt()` fetches and `decode()`s the active sprite atlas once (WebP primary, PNG fallback), slices Pixi frame textures from the decoded atlas, loads the standalone `ui-panel` background, tracks progress and keeps settled textures across remounts. `retryFailedArt()` retries only failures.
- `src/assets/resolution.ts` selects `standard` for `devicePixelRatio <= 2` and `full` for higher densities once per page load. `public/assets/sprites/standard.{webp,png}` contains half-size frames of original repository artwork; five assets displayed larger than a 2x half-size frame keep their full source dimensions. `SpriteIcon` renders DOM UI icons from the same atlas while `pixi-art.ts` uses frame textures from the decoded atlas.
- Loading/error screens expose `role="status"`/`role="alert"`, progressbar semantics and a retry action; animations respect `prefers-reduced-motion`.

### Jelly controls, confirmations and persistence

- `JellyButton` provides pointer/keyboard press squash and release bounce through CSS; reduced-motion disables the transform animation. All GameScreen/Overworld controls, result actions and dialog buttons use it where practical.
- `ConfirmDialog` is a native modal `<dialog>` with focus restoration, Escape/backdrop cancel, default focus on Cancel and a ref guard against duplicate confirmation. Confirmation is unconditional (hard-coded, no preference toggle) and gates Campaign/leave, Restart/Replay, Shuffle, +3 Moves and Hammer placement; Next level advances directly once the level is won because nothing destructive remains, and sound mute/evidence navigation do not prompt.
- `candy-match-puzzle:attempt:v1` persists a settled playing attempt (`board`, blockers, seed, ids, moves, counters). `loadAttempt()` validates with Zod, verifies the pending objective count and resolves the campaign level before the machine restores it; terminal/exit/restart paths clear it. Existing v2 progress schema/migration/reward idempotency are unchanged.
- `AudioManager` is attached once at the app root (`src/main.tsx`), and Overworld/GameScreen only select music/ambient tracks. Mounting a new level therefore never detaches/closes the `AudioContext` or drops the unlocked state; UI controls also play the original `sfx-ui-click` cue.
- `GameScreen` uses a `100dvh` flex shell with the square board as the only flexible region (`container-type: size` sizing). The topbar/boosters are compact icon-first controls; readouts use priority sizing and artwork (target candy, jelly, frosting, stars) rather than matching pill buttons; default status is a slim footer; no page overflow is allowed at mobile or short viewports.
- Deferred follow-up: [full-Pixi game application](10-pixi-full-application.md) records the future replacement of HTML presentation with a persistent Pixi scene graph for unrestricted level transitions.

### Campaign gravity correction

- An earlier change added deterministic `diagonal` edges to campaign topology for every cell. That let candies slide sideways even when a straight-down path or refill stream existed, producing irregular, jumpy falls (notably on Level 3).
- `buildTopology()` in `src/levels/campaign.ts` therefore emits vertical one-row-down edges only. Each playable column segment refills straight down from its top dispenser, and primary vertical supply always wins.
- Closer review of Candy Crush level 2 gameplay (1:40.2–1:41.0 local reference recording) shows a green candy falling down column 3, then sliding diagonally left into an empty pocket below a blocker in column 2; a second stream later fills the right-hand pocket. This is the standard fallback where a pocket has no straight-down source. `planTransport` now permits a one-cell diagonal move only when (a) the destination is empty and has no straight-down source from a candy or unblocked dispenser above, and (b) the source candy is blocked directly below and is not already moving or reserved. Destination scanning is row-major for determinism; exact competing-source tie-breaks remain provisional because the King implementation chooses a stream side in ways not established by the recording.
- Deterministic headless verification after the change: all 20 campaign topologies still contain zero non-vertical edges; 1,896 simulated moves across 140 seed runs produced 1,473 diagonal fallback moves, every one a one-row adjacent-column move, every run settled and max row step remained one. Targeted probes confirm vertical fall/dispenser supply suppresses diagonal moves and a source with an empty cell below falls straight down. Pockets under unresolved frostings remain empty while no adjacent source exists.

## Verification for this revision

- `pnpm typecheck`, `pnpm lint`, `pnpm build` pass after integration (Vite reports only the existing large-chunk advisory).
- Domain checks: unmatched special + normal rejected; matched special + normal accepted; special + special accepted; Color Bomb + regular accepted; Color Bomb + licorice rejected; single tap special rejected; Color Bomb swap emits `special` event with target color and target cells.
- Campaign gravity: all campaign topology edges remain vertical one-row steps; the deterministic probe reports one-row maximum steps, bounded fallback settlement with zero unsettled runs, and targeted vertical-priority checks pass.
- Browser checks: artwork gate blocks screen mount until ready and resolves standard/full URLs; map renders 20 nodes; Level 2 opens; Campaign confirmation dialog appears and Cancel preserves the board; reload restores the same Level 2 attempt; standard derivative images load in `<img>`; reduced-motion and failure/retry behavior were checked with headless Chromium during the slice implementations.
- Prior input/motion checks: circular selection ring behind candy, edge-to-edge drag release outside canvas, crush ghosts, fish travel delay and Color Bomb target rings; fish/swing/stripe/wrapped choreography is driven by presentation events and needs no domain changes.

## Limits

- The selection observation comes from a 2025 public recording of an unknown client variant, not the 2026 APK bundle used for level research. Frame timings and visual shape are recording-specific evidence.
- King's Tap & Swipe Specials article describes a limited test feature; this project deliberately adopts the classic rule requested by the maintainer. Do not claim the limited feature as universal Candy Crush behavior.
- Full visual parity is not claimed and cannot be verified from source inspection alone. The UI styling above is a product direction, not a mechanical parity claim. A bundled custom font, chapter grouping, anchored per-cell score popups and mobile frame-rate measurement remain optional future enhancements, not blockers for this revision.
- No automated UI test runner exists in the repository; manual browser evidence, deterministic domain probes and typecheck/lint/build are the available gates.
