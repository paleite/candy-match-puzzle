# Implementation plan: presentation polish and direct-input parity

## Goal

Close the concrete presentation and input gaps found while comparing the current build with Candy Crush Saga, and record the remaining UI-stylization work as an explicit design plan. Authoritative game outcomes remain in the domain engine and are independent of animation callbacks, timers or pointer rendering.

Status: input, selection, crush, fish and Color Bomb targeting fixes are implemented in source in this revision. Broader UI stylization (custom display typography, map-like Overworld, deeper board choreography and celebratory HUD treatment) is planned below and must not be confused with completed parity.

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
| `src/machine/game-machine.ts` | Selection and command submission | `PRESS` only selects/arms or submits the selected pair; no special tap activation. |
| `src/domain/special-effects.ts` | Special cell footprints and helpers | Adds `bombTargetColor()` deterministic target-color selection. |
| `src/domain/execute-effects.ts` | Effect execution and presentation payload creation | Bomb special events include `targetColor`/`targetCells`; fish events unchanged target field. |
| `src/domain/command-resolution.ts` | Accepted swap resolution | Color Bomb + regular emits a `special` presentation event with target color/cells before damage events. |
| `src/domain/presentation.ts` | Sequenced lossless event log | Carries extended special payload through the existing log without changing sequence rules. |
| `src/PixiBoard.tsx` | Retained scene, input capture and host animation | Circular selection comes from cell layers; crush ghosts, fish impact delay, Color Bomb preview and edge-safe drag handling added. |
| `src/assets/pixi-art.ts` | Textured/procedural cell layers and occupants | Selection ring moved to under-layer; Color Bomb target rings added; no overhead selection square. |
| `src/assets/pixi-effects.ts` | GSAP board effect playback | Fish swim/trail sequence, delayed effects and Color Bomb target highlights. |
| `src/assets/manifest.ts` | Typed image asset inventory | Adds `special-fish` for swimming fish travel. |
| `src/GameScreen.tsx` | HUD, status copy and board host props | Color Bomb target status, animated HUD keys. |
| `src/game.css` | Display typography, glossy controls, screen/overlay transitions | Stylization pass and reduced-motion guards. |
| `src/simulation/simulator.ts` | Headless calibration policy | Removes obsolete tap-special candidate command. |

## Implemented invariants

- Domain state remains authoritative: crush, fish travel, target highlights and CSS transitions never decide matches, moves, rewards or terminal status.
- `PresentationLog` remains lossless and sequenced. New payload fields are additive optional fields on the existing `special` event variant.
- `PresentationDriver` still gates terminal overlay on completion of operations and effects; delayed fish effects are tracked as ordinary effect handles, so wins wait for them.
- `prefers-reduced-motion` still suppresses swap/fall/effect playback and CSS transitions; sprites snap to authoritative cells and events are still consumed.
- Fish target crush is delayed only in presentation; the authoritative target is already selected and removed by the same domain resolution. No animation callback changes logic.
- Color Bomb target color selection follows the existing deterministic most-common eligible color rule; partner-color swaps use the partner color.
- Input still rejects stale/moving/armed/overlaid references; edge-drag handling changes only how a valid gesture reaches the existing `onSwap`/`onPress` callbacks.
- No King font, texture, level data or proprietary asset is introduced. Selection/target rings are procedural Pixi graphics; the fish sprite is the repository's original `special-fish.png`.

## Planned UI stylization roadmap (not all implemented in this revision)

These items close the remaining "is our UI as stylized as Candy Crush?" gap without copying King assets or changing mechanics.

1. **Original display type and visual tokens.**
   - Replace the platform-dependent rounded fallback with a locally bundled, original/open-licensed rounded display face (or a generated project wordmark/display treatment), body text face, and explicit type scale.
   - Define shared tokens for candy-jam gradient surfaces, beveled depth (`inset` highlight + solid offset shadow), focus ring, and reduced-motion variants.
2. **Board choreography.**
   - Add spawn-pop/bounce for new candies and newly-created specials; keep swap settle and fall landing distinct.
   - Latch visual feedback to presentation events: cascade wave stagger (not one global barrier), objective counter pulses, score popups anchored to cleared cells and slight screen shake for large blasts.
   - Add valid-move hint glow and blocked/invalid swap wobble matching the existing nudge timing.
3. **Special effects parity pass.**
   - Separate striped beam travel from cell flashes; staged wrapped two-beat explosion; fish sway/trail variants per color; Color Bomb target beams from bomb to each target cell.
   - Keep all timings reactive to `prefers-reduced-motion` and independent of logical tick advancement.
4. **Overworld and campaign framing.**
   - Turn the flat 20-button list into a winding level path/map with alternating node offsets, current-level pulse, completed/locked states, chapter grouping and animated reward/booster chips.
   - Add a screen transition between Overworld and level board; preserve current level keys and progress semantics.
5. **HUD and result screens.**
   - Animated objective icons/capsules, moves low-state warning, star threshold progress, victory star stamping, defeat prompt, and animated Next/Replay controls.
   - Keep `terminalPresented` gating and `onWin` once-per-generation persistence unchanged.
6. **Accessibility and performance checks.**
   - Verify focus order, text contrast, touch target size, 60 fps on mobile viewport, and reduced-motion snap behavior after each polish pass.
   - No canvas re-allocation or per-frame React state; Pixi/GSAP presentation stays in the existing driver ownership boundary.

## Verification for this revision

- `pnpm typecheck`, `pnpm lint`, `pnpm build` must pass after all edits.
- Domain checks: unmatched special + normal rejected; matched special + normal accepted; special + special accepted; Color Bomb + regular accepted; Color Bomb + licorice rejected; single tap special rejected; Color Bomb swap emits `special` event with target color and target cells.
- Browser checks: selection renders as circular ring behind candy; level list still opens; a valid drag from the second-to-last row to the last row commits even when pointer release leaves the canvas; match clear shows crushing sprites; no console errors.
- Fish playback should be manually checked on a board state with a fish special; the target candy remains visible until the fish arrives, then crushes.

## Limits

- The selection observation comes from a 2025 public recording of an unknown client variant, not the 2026 APK bundle used for level research. Frame timings and visual shape are recording-specific evidence.
- King's Tap & Swipe Specials article describes a limited test feature; this project deliberately adopts the classic rule requested by the maintainer. Do not claim the limited feature as universal Candy Crush behavior.
- Full visual parity is not claimed and cannot be verified from source inspection alone. UI styling work planned above is a product direction, not a mechanical parity claim.
- No automated UI test runner exists in the repository; manual browser evidence and typecheck/lint/build are the available gates.
