# Implementation Plan: original artwork and audio

## Goal

Add original artwork and audio to the cumulative game after packages 01 through 06 without replacing the domain engine, package 03 presentation ownership, package 04 scoring, package 06 boosters, or the procedural presentation fallback. The board renders original textures when assets load. When one or more textures are missing or invalid, each affected visual falls back to the existing Pixi `Graphics` drawing. Audio plays only after an explicit user gesture. Music, sound effects, and UI sounds use explicit categories. Audio pauses when the page is hidden, resumes when the page is visible, stops and releases its context on `GameScreen` unmount, and restarts cleanly on attempt restart. Mute preference persists locally. No proprietary King assets and no remote resources are used.

> Later changes: [package 09](09-presentation-polish-and-input.md) moves selection from the rounded-square `board-selection` overlay to a procedural circular ring behind candy, adds Color Bomb target preview, crush ghosts, fish travel/impact timing and a CSS stylization pass. Original assets remain the only committed media.

## Current state (repository-confirmed facts)

- `src/domain/core.ts` defines `size` (8), `colors` (`red`, `blue`, `green`, `yellow`, `purple`, `orange`), `Color`, `Candy`, `Board`, and `Game`. `Candy` carries `id`, `color`, optional `special`, optional `licorice`, and optional `armed`.
- `src/domain/specials.ts` defines `Special = 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'`. A `Candy` with `special` still has a `color`.
- `src/levels/schema.ts` allows `jelly` layers 0 to 2, `frosting` layers 0 to 5, and `overlay` layers 0 to 2. `chocolate` is boolean. `licorice` is boolean.
- `src/domain/resolution.ts` defines `PresentationEvent` as a swap event plus `DamagePresentationEvent` from `src/domain/execute-effects.ts`. Damage events are `{ kind: 'damage', cells, removedIds }`. Special events are `{ kind: 'special', special, anchor, target? }`.
- `src/PixiBoard.tsx` uses a fixed `cellSize = 64` and `extent = size * cellSize` (512). It creates an `Application`, `background` `Graphics`, and `blockers` `Graphics`. It stores occupants in `sprites: Map<number, { graphic: Graphics; appearance: string; destination: number; tween?: gsap.core.Tween }>` keyed by stable occupant `candy.id`. It draws candies and layers procedurally with `Graphics`. It checks `prefers-reduced-motion` before effects and uses `document.hidden` to pause tweens. The component cleans up timelines and calls `app.destroy(true, { children: true })` on unmount.
- `src/GameScreen.tsx` renders HUD text, `PixiBoard`, the victory panel, and restart controls. It mounts `PixiBoard` with `key={generation}`. Restart sends `RESTART` and increments `generation` in `src/machine/game-machine.ts`. `GameScreen` has no audio integration and no mute control.
- `src/campaign/progress.ts` owns localStorage key `candy-match-puzzle:progress:v1` with a strict Zod schema. No audio preference storage exists.
- `src/game.css` defines `.game`, `.hud`, `.board-shell`, `.victory`, and button styles. No audio control styles exist.
- `vite.config.ts` sets `base: '/candy-match-puzzle/'`. `index.html` has no asset links. `package.json` has React, PixiJS, GSAP, XState, Zod, Vite, and ESLint scripts `typecheck`, `lint`, `build`, `dev`, and `preview`. No audio library and no test runner are installed.
- `public/` does not exist in the repository. No image or audio assets exist.
- `src/main.tsx` renders `Overworld` by default, `LevelEditor` with `?editor`, and the evidence workbench with `?evidence`.

This plan executes after packages 01 through 06. Package 03 replaces `src/domain/resolution.ts` presentation arrays with `PresentationLog` in `src/domain/presentation.ts`, adds `src/presentation/driver.ts`, and replaces `src/PixiBoard.tsx` with a `PresentationHost`-based component. Package 04 adds `src/domain/scoring.ts`, `AttemptResult`, `objectiveState()`, `attemptResult()`, score fields, and `onWin(result)` delivery. Package 06 adds `src/domain/boosters.ts`, booster machine state, booster UI, and progress v2. Package 08 later adds page-lifecycle integration and calls `suspendActivePresentation()`, `resumeActivePresentation()`, `audioManager.pause()`, and `audioManager.resume()`. This plan adds art and audio to those cumulative files instead of replacing them with pre-package code.

## Target design

### Asset URL contract

All original assets live under `public/assets/`. Vite copies files under `public/` to the deployment base. `assetUrl()` uses `import.meta.env.BASE_URL` so `/candy-match-puzzle/` works in development, preview, and production. No code uses a leading `/assets/` URL and no code uses an absolute remote URL.

### Original asset inventory (all actions: Create, Proposed binary files)

All artwork is original project artwork. Do not copy, trace, or sample King assets, logos, characters, sounds, music, or UI frames.

#### Image assets: `public/assets/images/`

| Path | Dimensions | Format | Display size | Purpose |
|---|---|---|---|---|
| `public/assets/images/candy-red.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Red candy base |
| `public/assets/images/candy-blue.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Blue candy base |
| `public/assets/images/candy-green.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Green candy base |
| `public/assets/images/candy-yellow.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Yellow candy base |
| `public/assets/images/candy-purple.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Purple candy base |
| `public/assets/images/candy-orange.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Orange candy base |
| `public/assets/images/candy-licorice.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Licorice-covered candy base, opaque dark body with ring |
| `public/assets/images/special-horizontal.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Horizontal stripe overlay |
| `public/assets/images/special-vertical.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Vertical stripe overlay |
| `public/assets/images/special-wrapped.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Wrapped special overlay, cross ribbon |
| `public/assets/images/special-bomb.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Bomb special, opaque complete bomb sphere that covers the base candy |
| `public/assets/images/special-fish.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Fish special overlay |
| `public/assets/images/armed-marker.png` | 128x128 | PNG RGBA, transparent background | 48x48 centered in cell | Armed wrapped marker ring |
| `public/assets/images/layer-jelly.png` | 128x128 | PNG RGBA, transparent tile with rounded corners | 64x64 covering cell | Jelly layer |
| `public/assets/images/layer-chocolate.png` | 128x128 | PNG RGBA, opaque rounded tile | 64x64 covering cell | Chocolate blocker layer |
| `public/assets/images/layer-frosting.png` | 128x128 | PNG RGBA, rounded tile with border | 64x64 covering cell | Frosting layer, alpha increases with layer count |
| `public/assets/images/layer-overlay.png` | 128x128 | PNG RGBA, rounded outline tile | 64x64 covering cell | Protective overlay ring, alpha increases with layer count |
| `public/assets/images/layer-selection.png` | 128x128 | PNG RGBA, rounded outline tile | 64x64 covering cell | Selection highlight |
| `public/assets/images/board-background.png` | 512x512 | PNG RGB or RGBA, opaque | 512x512 at stage origin | Board surface below cells, must not bake in candies, blockers, or selection |
| `public/assets/images/ui-panel.png` | 512x512 | PNG RGBA, opaque center | Stretch cover in victory panel | Victory panel background, must keep text legible |
| `public/assets/images/ui-sound-on.png` | 64x64 | PNG RGBA, transparent background | 20x20 | Sound enabled icon |
| `public/assets/images/ui-sound-off.png` | 64x64 | PNG RGBA, transparent background | 20x20 | Sound muted icon |

#### PWA icon assets: `public/assets/icons/`

These paths are agreed with package 08.

| Path | Dimensions | Format | Purpose |
|---|---|---|---|
| `public/assets/icons/icon-192.png` | 192x192 | PNG RGB or RGBA, opaque, sRGB | PWA regular icon |
| `public/assets/icons/icon-512.png` | 512x512 | PNG RGB or RGBA, opaque, sRGB | PWA regular icon |
| `public/assets/icons/maskable-512.png` | 512x512 | PNG RGB or RGBA, opaque, sRGB | Maskable icon, solid background to all edges, critical artwork inside central 80 percent circle |

#### Audio assets: `public/assets/audio/`

All audio is original. Compose or synthesize each asset from scratch. Do not sample existing game audio.

| Path | Category | Semantics | Duration | Format | Production |
|---|---|---|---|---|---|
| `public/assets/audio/music-gameplay.mp3` | music | Seamless loop | 75 s | MP3 stereo, 44.1 kHz, 128 kbps | -16 LUFS integrated, peak at or below -1 dBFS, loop point at zero crossing |
| `public/assets/audio/sfx-swap.mp3` | effects | One-shot | 0.15 s | MP3 mono, 44.1 kHz, 128 kbps | Short soft pop, peak at or below -1 dBFS |
| `public/assets/audio/sfx-invalid-swap.mp3` | effects | One-shot | 0.2 s | MP3 mono, 44.1 kHz, 128 kbps | Short downward tone, peak at or below -1 dBFS |
| `public/assets/audio/sfx-match.mp3` | effects | One-shot | 0.3 s | MP3 mono, 44.1 kHz, 128 kbps | Bright chime, peak at or below -1 dBFS |
| `public/assets/audio/sfx-special-stripe.mp3` | effects | One-shot | 0.35 s | MP3 mono, 44.1 kHz, 128 kbps | Short sweep, peak at or below -1 dBFS |
| `public/assets/audio/sfx-special-wrapped.mp3` | effects | One-shot | 0.4 s | MP3 mono, 44.1 kHz, 128 kbps | Layered burst, peak at or below -1 dBFS |
| `public/assets/audio/sfx-special-bomb.mp3` | effects | One-shot | 0.7 s | MP3 mono, 44.1 kHz, 128 kbps | Low boom, peak at or below -1 dBFS |
| `public/assets/audio/sfx-special-fish.mp3` | effects | One-shot | 0.45 s | MP3 mono, 44.1 kHz, 128 kbps | Rising chirp, peak at or below -1 dBFS |
| `public/assets/audio/sfx-win.mp3` | effects | One-shot | 1.5 s | MP3 mono, 44.1 kHz, 128 kbps | Ascending completion phrase, peak at or below -1 dBFS |
| `public/assets/audio/sfx-lose.mp3` | effects | One-shot | 1.2 s | MP3 mono, 44.1 kHz, 128 kbps | Descending completion phrase, peak at or below -1 dBFS |
| `public/assets/audio/sfx-ui-click.mp3` | ui | One-shot | 0.08 s | MP3 mono, 44.1 kHz, 128 kbps | Quiet click, peak at or below -1 dBFS |

Image production rules:

- Draw original shapes at 4x the 128x128 master or as vectors, then export at the specified dimensions.
- Keep a transparent margin of at least 12 pixels around candy bodies inside 128x128 images. Candy artwork fills the central 96x96 box.
- Use sRGB color. Do not use embedded text, watermarks, remote links, or third-party logos.
- Special overlays align to the same 96x96 box as the candy bases.
- `special-bomb.png` must be visually opaque over the base candy.
- `board-background.png` must remain low contrast so candies, layers, and selection stay readable.
- PWA icons must contain only original artwork and no text.

### Rendering integration

`OccupantArt` owns one Pixi `Container` per stable occupant ID. Occupants remain keyed by `candy.id` in `PixiBoard`. The `Container` contains three reusable `Sprite` slots and one fallback `Graphics`. When every texture required for the current appearance exists, the component shows aligned `Sprite` objects and clears the fallback. When any required texture is absent or failed, the component hides the sprites and calls `drawProceduralCandy` to reproduce the current procedural drawing exactly.

`CellLayerArt` owns one under-layer `Container` (jelly) and one over-layer `Container` (chocolate, frosting, overlay, selection) per cell. Each layer independently uses its texture when available and its existing procedural shape otherwise. `BoardBackdrop` shows `board-background.png` behind the cell layer. When the background texture is missing, the existing `0x79577e` stage background remains visible.

The art loader runs `Assets.load<Texture>()` once per manifest entry. It publishes a new `ArtState` after all loads settle. `PixiBoard` implements package 03's `PresentationHost` and keeps `sprites` keyed by stable occupant ID. Each `sprites` entry holds an `OccupantArt` instead of a bare `Graphics`. Package 03 owns event consumption, per-occupant animation handles, swap animations, cancellation, suspension, reduced motion, and terminal presentation. `PixiBoard` owns scene reconciliation, `CellLayerArt` instances, `BoardBackdrop`, sprite views, input capture, and driver registration. `subscribeArt()` calls the same `PresentationDriver.update()` path with the current log and snapshot so art arrival triggers reconciliation without changing event consumption. Do not restore a global `swapTimeline` or `pendingPresentation` array comparison.

### Audio manager

`src/audio/audio-manager.ts` exports the singleton `audioManager` and the getter `getAudioManager()`. Package 08 calls `audioManager.pause()` when the page is hidden and `audioManager.resume()` when the page is visible. Both methods are idempotent and safe before unlock. The manager also listens to `visibilitychange` while at least one consumer is attached.

Audio rules:

- No `AudioContext` exists before `attach()` and a user gesture. `attach()` registers `pointerdown` and `keydown` unlock listeners. `unlock()` creates the context and resumes it. `playMusic()` only records a requested track before unlock.
- Explicit categories are `music`, `effects`, and `ui`. Category gains are `0.35`, `0.8`, and `0.7` relative to a master gain of `1`.
- Music uses one looped `AudioBufferSourceNode`. Effects use one-shot `AudioBufferSourceNode` instances tracked in a `Set`.
- Missing or undecodable audio marks the sound unavailable and never throws into gameplay. Effects are skipped when their buffer is not ready or when muted.
- `pause()` suspends the `AudioContext`. `resume()` resumes it only after unlock, when the document is visible.
- `detach()` stops music and effects, closes the `AudioContext`, and clears decoded buffers when the last consumer releases. `GameScreen` calls `restartMusic('music-gameplay')` on restart.
- Mute preference persists under `candy-match-puzzle:audio:v1` with a strict Zod schema. Storage failure keeps the in-memory mute value and the UI shows `Audio preference could not be saved.`
- `playPresentationSounds()` consumes cumulative package 03 `PresentationLog` events by sequence. `GameScreen` stores the last consumed sequence in a ref, resets the ref when `generation` changes, and plays each new event once. Sound playback never depends on whether `PresentationDriver` created an animation, so reduced motion still consumes sequences while audio remains controlled by unlock and mute.
- Terminal sound effects play when `terminalPresented` becomes true for the current attempt. This preserves package 03 terminal gating and avoids playing win or lose sounds before active animations finish. Package 04 authoritative `onWin(attemptResult(game))` stays independent from audio.

### Decisions and unresolved questions

Provisional project decisions:

- Use original PNG images under `public/assets/images/` and original MP3 audio under `public/assets/audio/`. Use MP3 because the target browsers decode it with Web Audio without extra dependencies.
- Use Web Audio API directly. Do not add an audio dependency to `package.json`.
- Keep `vite.config.ts`, `index.html`, and `package.json` unchanged. `assetUrl()` resolves the existing `/candy-match-puzzle/` base.
- Load textures with Pixi `Assets.load<Texture>()` and retain the loaded textures for the application lifetime. Do not destroy shared textures on board unmount. Destroy occupant and layer `Container` objects, not textures.
- Use `OCCUPANT_ART_SIZE = 48` so textured and procedural candies occupy the same visual footprint.
- Modulate `layer-frosting` alpha by layer count with `min(1, 0.55 + layers * 0.09)` and `layer-overlay` alpha with `min(1, 0.4 + layers * 0.3)` when textures load. Procedural fallback keeps the existing stroke widths and fills.
- Play audio only after a user gesture. Do not autoplay music when `GameScreen` mounts, even when the mount follows a click on another screen.
- `prefers-reduced-motion` continues to suppress GSAP animation in `PixiBoard`. It does not disable audio. Audio remains controlled by unlock and the explicit mute toggle.
- Mute applies to all categories through the master gain. The mute control is a text button with an optional icon background and `aria-pressed`.
- Preserve package 03 `PresentationLog`, `attempt`, `onTerminalPresented`, terminal gating, and `Resolving...` status. Preserve package 04 score, stars, objective HUD, `AttemptResult`, and once-per-generation `onWin(result)`. Preserve package 06 boosters, hammer targeting, booster receipts, rejection messages, and restart handling. Preserve package 08 lifecycle hooks where package 08 has landed.
- PWA icon paths are exactly `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, and `public/assets/icons/maskable-512.png`. Package 08 owns manifest and service worker references. This package owns the files and production specs.

Historical or parity evidence:

- Artwork and audio have no King parity requirement in `docs/specification/target-contract.md`. The target contract requires original artwork and audio. No controlled observations are relevant to this package. There are no unresolved questions that block implementation.

## File map

| Action | Path | Symbols | Purpose |
|---|---|---|---|
| Create | `src/assets/manifest.ts` | `IMAGE_ASSETS`, `ImageId`, `AUDIO_ASSETS`, `SoundId`, `MusicId`, `EffectId`, `assetUrl`, `imageUrl`, `audioUrl` | Typed asset manifest and base-aware URLs |
| Create | `src/assets/art-loader.ts` | `ArtState`, `getArtState`, `subscribeArt`, `preloadArt` | Preload textures, publish per-asset success and failure |
| Create | `src/assets/pixi-art.ts` | `OccupantArt`, `CellLayerArt`, `BoardBackdrop`, `EMPTY_CELL_LAYERS`, `resolveCandyArt` | Texture sprites with procedural `Graphics` fallback |
| Modify | `src/PixiBoard.tsx` | `PixiBoard`, package 03 `PresentationHost` implementation | Replace each occupant `Graphics` with `OccupantArt`, replace blocker `Graphics` with `CellLayerArt`, add `BoardBackdrop`, and subscribe to art state inside the package 03 driver model |
| Create | `src/audio/preferences.ts` | `loadMuted`, `saveMuted` | Persist mute preference with strict Zod validation |
| Create | `src/audio/audio-manager.ts` | `AudioManager`, `audioManager`, `getAudioManager` | Categorized Web Audio playback, gesture unlock, visibility pause and resume, disposal |
| Create | `src/audio/sound-events.ts` | `playPresentationSounds` | Consume new package 03 `PresentationLog` events by sequence and map them to one-shot effects with per-batch deduplication |
| Modify | `src/GameScreen.tsx` | `GameScreen` | Add audio lifecycle, log-driven sounds, terminal-gated win and lose sounds, mute toggle, and UI artwork on top of the cumulative package 03, 04, and 06 component |
| Modify | `src/game.css` | `.top-actions`, `.mute-toggle`, `.sound-icon`, `.victory` | Audio control styles and panel artwork fallback |
| Create | `public/assets/images/candy-red.png`, `public/assets/images/candy-blue.png`, `public/assets/images/candy-green.png`, `public/assets/images/candy-yellow.png`, `public/assets/images/candy-purple.png`, `public/assets/images/candy-orange.png`, `public/assets/images/candy-licorice.png`, `public/assets/images/special-horizontal.png`, `public/assets/images/special-vertical.png`, `public/assets/images/special-wrapped.png`, `public/assets/images/special-bomb.png`, `public/assets/images/special-fish.png`, `public/assets/images/armed-marker.png`, `public/assets/images/layer-jelly.png`, `public/assets/images/layer-chocolate.png`, `public/assets/images/layer-frosting.png`, `public/assets/images/layer-overlay.png`, `public/assets/images/layer-selection.png`, `public/assets/images/board-background.png`, `public/assets/images/ui-panel.png`, `public/assets/images/ui-sound-on.png`, `public/assets/images/ui-sound-off.png` | Manifest image IDs | Original image assets listed in the inventory |
| Create | `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, `public/assets/icons/maskable-512.png` | PWA icon paths | Original PWA icons agreed with package 08 |
| Create | `public/assets/audio/music-gameplay.mp3`, `public/assets/audio/sfx-swap.mp3`, `public/assets/audio/sfx-invalid-swap.mp3`, `public/assets/audio/sfx-match.mp3`, `public/assets/audio/sfx-special-stripe.mp3`, `public/assets/audio/sfx-special-wrapped.mp3`, `public/assets/audio/sfx-special-bomb.mp3`, `public/assets/audio/sfx-special-fish.mp3`, `public/assets/audio/sfx-win.mp3`, `public/assets/audio/sfx-lose.mp3`, `public/assets/audio/sfx-ui-click.mp3` | Manifest sound IDs | Original audio assets listed in the inventory |
| Unchanged | `vite.config.ts`, `index.html`, `package.json` | existing | Base path, HTML entry, and dependencies already support this plan |
| Unchanged | `src/campaign/progress.ts` | `loadProgress`, `saveProgress` | Progress schema and key stay independent from audio preferences |

## Dependencies

- Earlier work packages:
  - `docs/implementation/03-presentation-and-input.md` is required. It provides `src/domain/presentation.ts` (`PresentationLog`, `PresentationEvent`, `PresentationEffectEvent`, `PresentationSwapEvent`) and `src/presentation/driver.ts` (`PresentationDriver`, `PresentationHost`, `PresentationSnapshot`, `PresentationUpdate`, `AnimationHandle`, `setActivePresentationDriver`, `getActivePresentationDriver`, `suspendActivePresentation`, `resumeActivePresentation`). Step 4 modifies package 03's `src/PixiBoard.tsx`, not the pre-package component.
  - `docs/implementation/04-scoring-and-objectives.md` is required. It provides `src/domain/scoring.ts` (`AttemptResult`, `attemptResult`, `objectiveState`), `Game.score`, `level.starThresholds`, and `onWin(result)` delivery. Step 8 preserves these fields and callbacks.
  - `docs/implementation/06-campaign-and-boosters.md` is required. It provides `src/domain/boosters.ts` (`BOOSTER_IDS`, `BoosterId`, `BoosterInventory`, `BoosterRejection`, `emptyBoosterInventory`), machine input `{ level, boosters }`, and context fields `boosters`, `boosterReceipt`, and `boosterError`. Step 8 is additive to the cumulative package 06 `GameScreen` while restoring package 03 terminal gating and package 04 scoring that package 06's snippet lists as pre-existing context.
  - Packages 01 and 02 change domain mechanics and preservation rules. Package 07 does not import their symbols. Execute this plan on a branch that already contains packages 01 through 06.
  - Package 08 executes after package 07. It calls `getAudioManager().pause()` and `getAudioManager().resume()` and needs the agreed PWA icon paths. Package 08 also adds `setAttemptActive(true)` and `setAttemptActive(false)` plus the `!isPageSuspended()` tick guard to `GameScreen`. Step 8 shows the exact preservation lines.
- Current source dependencies:
  - `src/PixiBoard.tsx` depends on `gsap`, `pixi.js`, `src/domain/core.ts` (`Game`, `size`), `src/domain/interaction.ts` (`OccupantReference`, `SwapCommand`), `src/domain/presentation.ts` (`PresentationEffectEvent`, `PresentationLog`, `PresentationSwapEvent`), and `src/presentation/driver.ts` (`AnimationHandle`, `getActivePresentationDriver`, `PresentationDriver`, `PresentationHost`, `PresentationSnapshot`, `setActivePresentationDriver`).
  - `src/GameScreen.tsx` depends on `@xstate/react`, React, `src/domain/boosters.ts`, `src/domain/core.ts` (`Game`), `src/domain/scoring.ts` (`AttemptResult`, `attemptResult`, `objectiveState`), `src/levels/schema.ts` (`Level`), `src/machine/game-machine.ts` (`gameMachine`), `src/PixiBoard.tsx` (`PixiBoard`), and package 08's `src/lifecycle/page-lifecycle.ts` (`isPageSuspended`, `setAttemptActive`) when package 08 is present.
  - `src/audio/sound-events.ts` depends on `src/assets/manifest.ts` (`EffectId`), `src/domain/presentation.ts` (`PresentationEvent`, `PresentationLog`), `src/domain/specials.ts` (`Special`), and `src/audio/audio-manager.ts` (`audioManager`).
  - `src/assets/pixi-art.ts` depends on `src/domain/core.ts` (`Candy`, `Color`), `src/domain/specials.ts` (`Special`), `src/assets/art-loader.ts` (`ArtState`, `getArtState`), and `src/assets/manifest.ts` (`ImageId`).
  - `zod` already exists in `package.json`.

## Implementation steps

### 1. Define the typed asset manifest and base-aware URLs

**Files**

- Create: `src/assets/manifest.ts`

**Changes**

- Define `IMAGE_ASSETS` keyed by `ImageId`.
- Define `AUDIO_ASSETS` keyed by `SoundId`.
- Derive `MusicId` from entries whose `category` is `'music'` and `EffectId` as the remaining sound IDs.
- Define `assetUrl(file)` using `import.meta.env.BASE_URL` and return paths relative to the deployment base.

**Code shape**

```ts
export type ImageAssetSpec = {
  readonly file: string
  readonly width: number
  readonly height: number
  readonly purpose: string
}

export const IMAGE_ASSETS = {
  'candy-red': { file: 'images/candy-red.png', width: 128, height: 128, purpose: 'Red candy base' },
  'candy-blue': { file: 'images/candy-blue.png', width: 128, height: 128, purpose: 'Blue candy base' },
  'candy-green': { file: 'images/candy-green.png', width: 128, height: 128, purpose: 'Green candy base' },
  'candy-yellow': { file: 'images/candy-yellow.png', width: 128, height: 128, purpose: 'Yellow candy base' },
  'candy-purple': { file: 'images/candy-purple.png', width: 128, height: 128, purpose: 'Purple candy base' },
  'candy-orange': { file: 'images/candy-orange.png', width: 128, height: 128, purpose: 'Orange candy base' },
  'candy-licorice': { file: 'images/candy-licorice.png', width: 128, height: 128, purpose: 'Licorice-covered candy base' },
  'special-horizontal': { file: 'images/special-horizontal.png', width: 128, height: 128, purpose: 'Horizontal stripe overlay' },
  'special-vertical': { file: 'images/special-vertical.png', width: 128, height: 128, purpose: 'Vertical stripe overlay' },
  'special-wrapped': { file: 'images/special-wrapped.png', width: 128, height: 128, purpose: 'Wrapped special overlay' },
  'special-bomb': { file: 'images/special-bomb.png', width: 128, height: 128, purpose: 'Bomb special overlay' },
  'special-fish': { file: 'images/special-fish.png', width: 128, height: 128, purpose: 'Fish special overlay' },
  'armed-marker': { file: 'images/armed-marker.png', width: 128, height: 128, purpose: 'Armed wrapped marker' },
  'layer-jelly': { file: 'images/layer-jelly.png', width: 128, height: 128, purpose: 'Jelly layer tile' },
  'layer-chocolate': { file: 'images/layer-chocolate.png', width: 128, height: 128, purpose: 'Chocolate blocker tile' },
  'layer-frosting': { file: 'images/layer-frosting.png', width: 128, height: 128, purpose: 'Frosting layer tile' },
  'layer-overlay': { file: 'images/layer-overlay.png', width: 128, height: 128, purpose: 'Protective overlay tile' },
  'layer-selection': { file: 'images/layer-selection.png', width: 128, height: 128, purpose: 'Selection highlight tile' },
  'board-background': { file: 'images/board-background.png', width: 512, height: 512, purpose: 'Board surface art' },
  'ui-panel': { file: 'images/ui-panel.png', width: 512, height: 512, purpose: 'Victory panel background' },
  'ui-sound-on': { file: 'images/ui-sound-on.png', width: 64, height: 64, purpose: 'Sound enabled icon' },
  'ui-sound-off': { file: 'images/ui-sound-off.png', width: 64, height: 64, purpose: 'Sound muted icon' },
} as const satisfies Record<string, ImageAssetSpec>

export type ImageId = keyof typeof IMAGE_ASSETS

export type AudioCategory = 'music' | 'effects' | 'ui'

export type AudioAssetSpec = {
  readonly file: string
  readonly category: AudioCategory
  readonly loop: boolean
  readonly durationSeconds: number
  readonly purpose: string
}

export const AUDIO_ASSETS = {
  'music-gameplay': { file: 'audio/music-gameplay.mp3', category: 'music', loop: true, durationSeconds: 75, purpose: 'Gameplay music loop' },
  'sfx-swap': { file: 'audio/sfx-swap.mp3', category: 'effects', loop: false, durationSeconds: 0.15, purpose: 'Accepted swap' },
  'sfx-invalid-swap': { file: 'audio/sfx-invalid-swap.mp3', category: 'effects', loop: false, durationSeconds: 0.2, purpose: 'Rejected swap' },
  'sfx-match': { file: 'audio/sfx-match.mp3', category: 'effects', loop: false, durationSeconds: 0.3, purpose: 'Damage or match resolution' },
  'sfx-special-stripe': { file: 'audio/sfx-special-stripe.mp3', category: 'effects', loop: false, durationSeconds: 0.35, purpose: 'Stripe special activation' },
  'sfx-special-wrapped': { file: 'audio/sfx-special-wrapped.mp3', category: 'effects', loop: false, durationSeconds: 0.4, purpose: 'Wrapped special activation' },
  'sfx-special-bomb': { file: 'audio/sfx-special-bomb.mp3', category: 'effects', loop: false, durationSeconds: 0.7, purpose: 'Bomb special activation' },
  'sfx-special-fish': { file: 'audio/sfx-special-fish.mp3', category: 'effects', loop: false, durationSeconds: 0.45, purpose: 'Fish special activation' },
  'sfx-win': { file: 'audio/sfx-win.mp3', category: 'effects', loop: false, durationSeconds: 1.5, purpose: 'Attempt won' },
  'sfx-lose': { file: 'audio/sfx-lose.mp3', category: 'effects', loop: false, durationSeconds: 1.2, purpose: 'Attempt lost or failed' },
  'sfx-ui-click': { file: 'audio/sfx-ui-click.mp3', category: 'ui', loop: false, durationSeconds: 0.08, purpose: 'UI control activation' },
} as const satisfies Record<string, AudioAssetSpec>

export type SoundId = keyof typeof AUDIO_ASSETS
export type MusicId = { [K in SoundId]: (typeof AUDIO_ASSETS)[K]['category'] extends 'music' ? K : never }[SoundId]
export type EffectId = Exclude<SoundId, MusicId>

export function assetUrl(file: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`
  return `${base}assets/${file}`
}

export function imageUrl(id: ImageId): string {
  return assetUrl(IMAGE_ASSETS[id].file)
}

export function audioUrl(id: SoundId): string {
  return assetUrl(AUDIO_ASSETS[id].file)
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "export (type (ImageAssetSpec|ImageId|AudioCategory|AudioAssetSpec|SoundId|MusicId|EffectId)|const (IMAGE_ASSETS|AUDIO_ASSETS)|function (assetUrl|imageUrl|audioUrl))" src/assets/manifest.ts`. Expected result: one line for each named export, including `assetUrl`, `imageUrl`, and `audioUrl`.
- Run `grep -n "assetUrl(file: string): string" src/assets/manifest.ts`. Expected result: one line. Confirm the function body uses `import.meta.env.BASE_URL` and no leading `/assets/` literal.

### 2. Preload image textures and publish fallback state

**Files**

- Create: `src/assets/art-loader.ts`

**Changes**

- Preload every `IMAGE_ASSETS` entry with `Assets.load<Texture>()`.
- Catch per-asset failures so one missing file never rejects the whole load.
- Publish `'ready'`, `'partial'`, or `'failed'` with a `textures` map and a `failed` list.
- Subscribe callbacks so `PixiBoard` can resync after textures arrive.
- Return the same in-flight promise for concurrent callers.

**Code shape**

```ts
import { Assets, type Texture } from 'pixi.js'

import { type ImageId, IMAGE_ASSETS, imageUrl } from './manifest'

export type ArtState = {
  readonly status: 'idle' | 'loading' | 'ready' | 'partial' | 'failed'
  readonly textures: ReadonlyMap<ImageId, Texture>
  readonly failed: readonly ImageId[]
}

const imageIds = Object.keys(IMAGE_ASSETS) as ImageId[]
let state: ArtState = { status: 'idle', textures: new Map(), failed: [] }
const listeners = new Set<() => void>()
let loading: Promise<ArtState> | null = null

export function getArtState(): ArtState {
  return state
}

export function subscribeArt(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function publish(next: ArtState): void {
  state = next
  for (const listener of listeners) listener()
}

export function preloadArt(): Promise<ArtState> {
  if (loading) return loading
  publish({ ...state, status: 'loading' })
  loading = Promise.all(imageIds.map(async id => {
    try {
      const texture = await Assets.load<Texture>(imageUrl(id))
      return [id, texture] as const
    } catch {
      return [id, null] as const
    }
  })).then(results => {
    const textures = new Map<ImageId, Texture>()
    const failed: ImageId[] = []
    for (const [id, texture] of results) {
      if (texture) textures.set(id, texture)
      else failed.push(id)
    }
    const status: ArtState['status'] = failed.length === 0 ? 'ready' : textures.size === 0 ? 'failed' : 'partial'
    publish({ status, textures, failed })
    loading = null
    return state
  })
  return loading
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "export (type ArtState|function (getArtState|subscribeArt|preloadArt))" src/assets/art-loader.ts`. Expected result: one line for each named export.
- Run `grep -n "'ready' | 'partial' | 'failed'" src/assets/art-loader.ts`. Expected result: one line showing the `ArtState['status']` union includes loading, ready, partial, and failed states.

### 3. Add texture-backed Pixi views with procedural fallback

**Files**

- Create: `src/assets/pixi-art.ts`

**Changes**

- Add `resolveCandyArt` to map a candy appearance to ordered image IDs.
- Add `OccupantArt` with three reusable sprite slots and one procedural `Graphics` fallback that reproduces the current drawing.
- Add `BoardBackdrop` for `board-background`.
- Add `CellLayerArt` with separate under-layer and over-layer containers. Each active layer chooses its texture or its existing procedural shape.
- Do not destroy textures in `destroy()`.

**Code shape**

```ts
import { Container, Graphics, Sprite, type Texture } from 'pixi.js'

import type { Candy, Color } from '../domain/core'
import type { Special } from '../domain/specials'
import { type ArtState, getArtState } from './art-loader'
import type { ImageId } from './manifest'

const OCCUPANT_ART_SIZE = 48
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
const SPECIAL_ART: Record<Special, ImageId> = {
  horizontal: 'special-horizontal',
  vertical: 'special-vertical',
  wrapped: 'special-wrapped',
  bomb: 'special-bomb',
  fish: 'special-fish',
}

export type CandyAppearance = Pick<Candy, 'color' | 'special' | 'licorice' | 'armed'>

export function resolveCandyArt(candy: CandyAppearance): readonly ImageId[] {
  const base: ImageId = candy.licorice ? 'candy-licorice' : `candy-${candy.color}`
  const ids: ImageId[] = [base]
  if (candy.special) ids.push(SPECIAL_ART[candy.special])
  if (candy.armed) ids.push('armed-marker')
  return ids
}

function drawProceduralCandy(graphic: Graphics, candy: CandyAppearance): void {
  graphic.clear().roundRect(-24, -24, 48, 48, 14).fill(candy.licorice ? 0x24202b : palette[candy.color])
  if (candy.licorice) graphic.circle(0, 0, 15).stroke({ color: 0x777777, width: 5 })
  if (candy.special === 'horizontal' || candy.special === 'vertical') {
    for (const offset of [-12, 0, 12]) {
      if (candy.special === 'horizontal') graphic.rect(-21, offset - 3, 42, 6).fill(0xffffff)
      else graphic.rect(offset - 3, -21, 6, 42).fill(0xffffff)
    }
  }
  if (candy.armed) graphic.circle(0, 0, 20).stroke({ color: 0xffdd44, width: 4 })
  if (candy.special === 'wrapped' || candy.armed) graphic.rect(-5, -24, 10, 48).fill(0xffffff).rect(-24, -5, 48, 10).fill(0xffffff)
  if (candy.special === 'bomb') graphic.circle(0, 0, 23).fill(0x51311e).circle(-8, -8, 4).fill(0xffdd44).circle(9, 6, 4).fill(0x55ccff)
  if (candy.special === 'fish') graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
}

export class OccupantArt {
  readonly container = new Container()
  private readonly fallback = new Graphics()
  private readonly sprites = [new Sprite(), new Sprite(), new Sprite()] as const
  private appearance = ''
  private artState: ArtState | null = null

  constructor() {
    for (const sprite of this.sprites) {
      sprite.anchor.set(0.5)
      sprite.visible = false
      this.container.addChild(sprite)
    }
    this.fallback.visible = false
    this.container.addChild(this.fallback)
  }

  sync(candy: CandyAppearance, state: ArtState = getArtState()): void {
    const appearance = `${candy.color}:${candy.special}:${candy.licorice}:${candy.armed}`
    if (appearance === this.appearance && state === this.artState) return
    this.appearance = appearance
    this.artState = state
    const textures = resolveCandyArt(candy).map(id => state.textures.get(id))
    const complete = textures.every((texture): texture is Texture => texture !== undefined)
    if (complete) {
      this.fallback.clear()
      this.fallback.visible = false
      this.sprites.forEach((sprite, index) => {
        const texture = textures[index]
        if (!texture) {
          sprite.visible = false
          return
        }
        sprite.texture = texture
        sprite.width = OCCUPANT_ART_SIZE
        sprite.height = OCCUPANT_ART_SIZE
        sprite.visible = true
      })
    } else {
      for (const sprite of this.sprites) sprite.visible = false
      drawProceduralCandy(this.fallback, candy)
      this.fallback.visible = true
    }
  }

  destroy(): void {
    this.container.destroy({ children: true })
  }
}

export class BoardBackdrop {
  readonly container = new Container()
  private readonly sprite = new Sprite()
  private artState: ArtState | null = null

  constructor(private readonly extent: number) {
    this.sprite.visible = false
    this.container.addChild(this.sprite)
  }

  sync(state: ArtState = getArtState()): void {
    if (state === this.artState) return
    this.artState = state
    const texture = state.textures.get('board-background')
    if (texture) {
      this.sprite.texture = texture
      this.sprite.width = this.extent
      this.sprite.height = this.extent
      this.sprite.visible = true
    } else {
      this.sprite.visible = false
    }
  }

  destroy(): void {
    this.container.destroy({ children: true })
  }
}

export type CellLayerState = {
  readonly jelly: number
  readonly chocolate: boolean
  readonly frosting: number
  readonly overlay: number
  readonly selected: boolean
}

export const EMPTY_CELL_LAYERS: CellLayerState = { jelly: 0, chocolate: false, frosting: 0, overlay: 0, selected: false }

export class CellLayerArt {
  readonly under = new Container()
  readonly over = new Container()
  private readonly underFallback = new Graphics()
  private readonly overFallback = new Graphics()
  private readonly jellySprite = new Sprite()
  private readonly overSprites = {
    chocolate: new Sprite(),
    frosting: new Sprite(),
    overlay: new Sprite(),
    selection: new Sprite(),
  }
  private layersKey = ''
  private artState: ArtState | null = null

  constructor(x: number, y: number, private readonly cellSize: number) {
    this.under.position.set(x, y)
    this.over.position.set(x, y)
    const center = cellSize / 2
    this.prepareSprite(this.jellySprite, center)
    this.underFallback.visible = false
    this.under.addChild(this.underFallback, this.jellySprite)
    this.overFallback.visible = false
    this.over.addChild(this.overFallback)
    for (const sprite of Object.values(this.overSprites)) {
      this.prepareSprite(sprite, center)
      this.over.addChild(sprite)
    }
  }

  private prepareSprite(sprite: Sprite, center: number): void {
    sprite.anchor.set(0.5)
    sprite.position.set(center, center)
    sprite.width = this.cellSize
    sprite.height = this.cellSize
    sprite.visible = false
  }

  private showSprite(sprite: Sprite, texture: Texture | undefined, alpha: number): boolean {
    if (!texture) {
      sprite.visible = false
      return false
    }
    sprite.texture = texture
    sprite.width = this.cellSize
    sprite.height = this.cellSize
    sprite.alpha = alpha
    sprite.visible = true
    return true
  }

  sync(layers: CellLayerState, state: ArtState = getArtState()): void {
    const key = `${layers.jelly}:${layers.chocolate}:${layers.frosting}:${layers.overlay}:${layers.selected}`
    if (key === this.layersKey && state === this.artState) return
    this.layersKey = key
    this.artState = state
    this.underFallback.clear()
    if (layers.jelly > 0) {
      const textured = this.showSprite(this.jellySprite, state.textures.get('layer-jelly'), 0.6)
      this.underFallback.visible = !textured
      if (!textured) this.underFallback.roundRect(3, 3, this.cellSize - 6, this.cellSize - 6, 8).fill({ color: 0x7be6ef, alpha: 0.6 })
    } else {
      this.jellySprite.visible = false
      this.underFallback.visible = false
    }
    this.overFallback.clear()
    let overFallbackVisible = false
    if (layers.chocolate) {
      const textured = this.showSprite(this.overSprites.chocolate, state.textures.get('layer-chocolate'), 1)
      if (!textured) {
        this.overFallback.roundRect(6, 6, this.cellSize - 12, this.cellSize - 12, 6).fill(0x653a24)
        overFallbackVisible = true
      }
    } else this.overSprites.chocolate.visible = false
    if (layers.frosting > 0) {
      const textured = this.showSprite(this.overSprites.frosting, state.textures.get('layer-frosting'), Math.min(1, 0.55 + layers.frosting * 0.09))
      if (!textured) {
        this.overFallback.roundRect(6, 6, this.cellSize - 12, this.cellSize - 12, 9).fill(0xffefd9).stroke({ color: 0xb88b72, width: layers.frosting * 2 })
        overFallbackVisible = true
      }
    } else this.overSprites.frosting.visible = false
    if (layers.overlay > 0) {
      const textured = this.showSprite(this.overSprites.overlay, state.textures.get('layer-overlay'), Math.min(1, 0.4 + layers.overlay * 0.3))
      if (!textured) {
        this.overFallback.roundRect(5, 5, this.cellSize - 10, this.cellSize - 10, 8).stroke({ color: 0x9deaff, width: layers.overlay * 3 })
        overFallbackVisible = true
      }
    } else this.overSprites.overlay.visible = false
    if (layers.selected) {
      const textured = this.showSprite(this.overSprites.selection, state.textures.get('layer-selection'), 1)
      if (!textured) {
        this.overFallback.roundRect(2, 2, this.cellSize - 4, this.cellSize - 4, 8).stroke({ color: 0xffffff, width: 3 })
        overFallbackVisible = true
      }
    } else this.overSprites.selection.visible = false
    this.overFallback.visible = overFallbackVisible
  }

  destroy(): void {
    this.under.destroy({ children: true })
    this.over.destroy({ children: true })
  }
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "export (function resolveCandyArt|class (OccupantArt|BoardBackdrop|CellLayerArt)|const EMPTY_CELL_LAYERS)" src/assets/pixi-art.ts`. Expected result: one line for each named export.
- Run `grep -n "drawProceduralCandy" src/assets/pixi-art.ts`. Expected result: the function declaration and the call in `OccupantArt.sync()`.
- Run `pnpm lint`. Expected result: exit status 0 with no warnings.

### 4. Integrate art views into package 03 PixiBoard and PresentationHost

**Files**

- Modify: `src/PixiBoard.tsx` (package 03 replacement component)
- Depends on: `docs/implementation/03-presentation-and-input.md`, `src/presentation/driver.ts`, `src/domain/presentation.ts`

**Changes**

- Keep package 03 `PresentationDriver`, `PresentationHost`, `PresentationSnapshot`, sequenced `PresentationLog`, authoritative `referenceAt()`, per-occupant animation handles, cancellation, suspension, reduced motion, and terminal presentation unchanged in behavior.
- Replace each `sprites` entry `{ graphic: Graphics; appearance: string }` with `{ art: OccupantArt }`. `OccupantArt` owns the `Container` and handles appearance caching plus procedural fallback.
- Keep `sprites` keyed by stable occupant `candy.id`. All package 03 host methods move, snap, and swap `sprite.art.container` instead of `sprite.graphic`.
- Replace package 03 `blockers` `Graphics` with pooled `CellLayerArt` instances. Add `BoardBackdrop` and keep package 03's `background` `Graphics` for the translucent playable-cell base fill.
- Add `underLayer` and `overLayer` `Container` objects. Add them to the stage after `background`, add `CellLayerArt` children after initialization, and move `overLayer` to the top of the stage on each reconcile before effect graphics.
- Add `subscribeArt(() => updateRef.current?.())` and `void preloadArt()` so texture arrival calls `PresentationDriver.update()` with the unchanged log and snapshot. Package 03 `PresentationDriver` ignores already consumed sequences and reconciles the host scene.
- Do not add a `swapTimeline`, a `pendingPresentation` array, or a `visibilitychange` listener. Package 03 `PresentationDriver` owns animation and package 08 calls `suspendActivePresentation()` and `resumeActivePresentation()`.
- Keep package 03 cleanup order. Unsubscribe art, clear and dispose the active driver, destroy effect graphics and occupant art containers, then destroy the Pixi application, or destroy backdrop and cell arts when initialization never completed.

**Code shape**

`src/PixiBoard.tsx` (complete replacement on top of package 03):

```tsx
import { gsap } from 'gsap'
import { Application, Container, Graphics, Rectangle } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { preloadArt, subscribeArt } from './assets/art-loader'
import { BoardBackdrop, CellLayerArt, EMPTY_CELL_LAYERS, OccupantArt } from './assets/pixi-art'
import { type Game, size } from './domain/core'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { type AnimationHandle, getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'

const cellSize = 64, extent = size * cellSize
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void }>

export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), background = new Graphics(), underLayer = new Container(), overLayer = new Container()
    const backdrop = new BoardBackdrop(extent)
    const cellArts = Array.from({ length: size * size }, (_, index) => new CellLayerArt(index % size * cellSize, Math.floor(index / size) * cellSize, cellSize))
    const sprites = new Map<number, { art: OccupantArt }>()
    const effectGraphics = new Set<Graphics>()
    const lifecycle = { disposed: false }
    let initialized = false
    let driver: PresentationDriver | null = null
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
    const animationHandle = (animation: gsap.core.Tween | gsap.core.Timeline): AnimationHandle => ({
      pause: () => { animation.pause() },
      resume: () => { animation.resume() },
      cancel: () => { animation.kill() },
    })
    const host: PresentationHost = {
      reconcile(snapshot: PresentationSnapshot) {
        backdrop.sync()
        background.clear()
        const ids = new Set<number>()
        for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
        for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.art.destroy(); sprites.delete(id) }
        snapshot.game.level.topology.playable.forEach((playable, index) => {
          const art = cellArts[index]
          if (!art) return
          if (!playable) {
            art.sync(EMPTY_CELL_LAYERS)
            return
          }
          const x = index % size * cellSize, y = Math.floor(index / size) * cellSize
          background.roundRect(x + 3, y + 3, 58, 58, 8).fill({ color: 0xffffff, alpha: 0.15 })
          art.sync({
            jelly: snapshot.game.jelly[index] ?? 0,
            chocolate: snapshot.game.chocolate[index] ?? false,
            frosting: snapshot.game.frosting[index] ?? 0,
            overlay: snapshot.game.overlay[index] ?? 0,
            selected: snapshot.selected?.index === index && snapshot.game.board[index]?.id === snapshot.selected.id,
          })
        })
        snapshot.game.board.forEach((candy, index) => {
          if (!candy) return
          const { x, y } = center(index)
          let sprite = sprites.get(candy.id)
          if (!sprite) {
            const art = new OccupantArt()
            art.container.position.set(x, snapshot.moving.has(candy.id) ? y - cellSize : y)
            sprite = { art }
            sprites.set(candy.id, sprite)
            app.stage.addChild(art.container)
          }
          sprite.art.sync(candy)
        })
        app.stage.setChildIndex(overLayer, app.stage.children.length - 1)
        for (const graphic of effectGraphics) app.stage.setChildIndex(graphic, app.stage.children.length - 1)
        render()
      },
      snapOccupant(occupantId, cell) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return
        const { x, y } = center(cell)
        gsap.set(sprite.art.container, { x, y })
        render()
      },
      animateOccupant(occupantId, cell, duration, onComplete) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return null
        const { x, y } = center(cell)
        if (Math.abs(sprite.art.container.x - x) <= 0.5 && Math.abs(sprite.art.container.y - y) <= 0.5) return null
        const tween = gsap.to(sprite.art.container, { x, y, duration, onUpdate: render, onComplete: () => { render(); onComplete() } })
        return animationHandle(tween)
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const timeline = gsap.timeline({ onUpdate: render, onComplete: () => { render(); onComplete() } })
        timeline.to(first.art.container, { ...firstOther, duration: 0.12 }, 0).to(second.art.container, { ...secondOther, duration: 0.12 }, 0)
        if (!event.accepted) timeline.to(first.art.container, { ...firstHome, duration: 0.12 }, 0.12).to(second.art.container, { ...secondHome, duration: 0.12 }, 0.12)
        return animationHandle(timeline)
      },
      showEffect(event: PresentationEffectEvent, onComplete) {
        const graphic = new Graphics()
        let duration = 0.22
        let destination: { x: number; y: number } | undefined
        if (event.kind === 'damage') {
          for (const index of event.cells) { const { x, y } = center(index); graphic.circle(x, y, 22).fill({ color: 0xffffff, alpha: 0.65 }) }
          duration = 0.1
        } else {
          const { x, y } = center(event.anchor)
          if (event.special === 'horizontal') graphic.rect(0, y - 9, extent, 18).fill(0xffffff)
          else if (event.special === 'vertical') graphic.rect(x - 9, 0, 18, extent).fill(0xffffff)
          else if (event.special === 'fish') {
            graphic.position.set(x, y)
            graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
            destination = center(event.target ?? event.anchor)
            duration = 0.45
          } else {
            graphic.circle(x, y, event.special === 'bomb' ? 100 : 86).fill({ color: 0xffdc70, alpha: 0.5 }).stroke({ color: 0xffffff, width: 5 })
            duration = 0.25
          }
        }
        app.stage.addChild(graphic)
        effectGraphics.add(graphic)
        const tween = gsap.to(graphic, { ...destination, alpha: 0, duration, onUpdate: render, onComplete: () => { effectGraphics.delete(graphic); graphic.destroy(); render(); onComplete() } })
        return {
          pause: () => { tween.pause() },
          resume: () => { tween.resume() },
          cancel: () => { tween.kill(); effectGraphics.delete(graphic); graphic.destroy(); render() },
        }
      },
      terminalPresented(attempt, status) {
        latestRef.current.onTerminalPresented(attempt, status)
      },
    }
    function referenceAt(index: number): OccupantReference | null {
      const { game, moving } = latestRef.current
      const candy = game.board[index]
      if (game.status !== 'playing' || !candy || candy.armed || moving.has(candy.id) || game.overlay[index]) return null
      return { index, id: candy.id }
    }
    const unsubscribeArt = subscribeArt(() => updateRef.current?.())
    void preloadArt()
    void (async () => {
      try { await app.init({ width: extent, height: extent, background: 0x79577e, antialias: true, autoStart: false, sharedTicker: false }) } catch (error) { if (!lifecycle.disposed) element.textContent = 'Renderer initialization failed: ' + String(error); return }
      initialized = true
      if (lifecycle.disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas); app.canvas.style.width = '100%'; app.canvas.style.touchAction = 'none'; app.canvas.style.display = 'block'
      app.stage.addChild(backdrop.container, background, underLayer, overLayer)
      for (const art of cellArts) { underLayer.addChild(art.under); overLayer.addChild(art.over) }
      app.stage.eventMode = 'static'; app.stage.hitArea = new Rectangle(0, 0, extent, extent)
      let origin: { x: number; y: number; reference: OccupantReference; pointerId: number } | null = null
      app.stage.on('pointerdown', event => {
        const { x, y } = event.global
        if (origin || x < 0 || y < 0 || x >= extent || y >= extent) return
        const reference = referenceAt(Math.floor(y / cellSize) * size + Math.floor(x / cellSize))
        if (reference) origin = { x, y, reference, pointerId: event.pointerId }
      })
      app.stage.on('pointerup', event => {
        if (!origin || origin.pointerId !== event.pointerId) return
        const start = origin; origin = null
        const dx = event.global.x - start.x, dy = event.global.y - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < cellSize / 3) { latestRef.current.onPress(start.reference); return }
        const horizontal = Math.abs(dx) >= Math.abs(dy), index = start.reference.index + (horizontal ? Math.sign(dx) : Math.sign(dy) * size)
        if (index < 0 || index >= size * size || (horizontal && Math.floor(index / size) !== Math.floor(start.reference.index / size))) return
        const second = referenceAt(index)
        if (second) latestRef.current.onSwap({ first: start.reference, second })
      })
      app.stage.on('pointerupoutside', () => { origin = null }); app.stage.on('pointercancel', () => { origin = null })
      const created = new PresentationDriver(host)
      driver = created
      setActivePresentationDriver(created)
      updateRef.current = () => {
        const current = latestRef.current
        created.update({ generation: current.attempt, log: current.presentation, snapshot: { game: current.game, moving: current.moving, selected: current.selected } })
      }
      updateRef.current()
    })()
    return () => {
      lifecycle.disposed = true
      unsubscribeArt()
      if (driver) {
        if (getActivePresentationDriver() === driver) setActivePresentationDriver(null)
        driver.dispose()
      }
      updateRef.current = null
      for (const graphic of effectGraphics) graphic.destroy()
      effectGraphics.clear()
      for (const sprite of sprites.values()) sprite.art.destroy()
      sprites.clear()
      if (initialized) app.destroy(true, { children: true })
      else { backdrop.destroy(); for (const art of cellArts) art.destroy() }
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "PresentationHost|PresentationDriver|OccupantArt|CellLayerArt|BoardBackdrop|subscribeArt|preloadArt" src/PixiBoard.tsx`. Expected result: all listed symbols appear. `PresentationHost` and `PresentationDriver` are used, and `OccupantArt`, `CellLayerArt`, `BoardBackdrop`, `subscribeArt`, and `preloadArt` are integrated.
- Run `grep -nE "swapTimeline|pendingPresentation" src/PixiBoard.tsx`. Expected result: no output.
- Run `pnpm dev`, open default `Overworld`, and enter Level 1 with no image files present. Expected result: the board renders procedural candies and layers, pointer input and swaps work, package 03 per-occupant animation handles still cancel, and the browser console has no uncaught exception. Rename `public/assets/images/candy-green.png` away and reload with all other images present. Expected result: green candies render procedurally while other candies render textures.

### 5. Persist mute preference with boundary validation

**Files**

- Create: `src/audio/preferences.ts`

**Changes**

- Store mute preference under a dedicated key separate from campaign progress.
- Validate stored JSON with a strict Zod schema.
- Return `false` from `loadMuted()` for absent, invalid, or unreadable storage.
- Return `false` from `saveMuted()` on storage failure.

**Code shape**

```ts
import { z } from 'zod'

const key = 'candy-match-puzzle:audio:v1'
const AudioPreferenceSchema = z.object({ version: z.literal(1), muted: z.boolean() }).strict()

export function loadMuted(): boolean {
  try {
    const parsed = AudioPreferenceSchema.safeParse(JSON.parse(localStorage.getItem(key) ?? 'null'))
    return parsed.success ? parsed.data.muted : false
  } catch {
    return false
  }
}

export function saveMuted(muted: boolean): boolean {
  try {
    localStorage.setItem(key, JSON.stringify({ version: 1, muted }))
    return true
  } catch {
    return false
  }
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "export function (loadMuted|saveMuted)" src/audio/preferences.ts`. Expected result: one line for each function.
- Run `grep -n "candy-match-puzzle:audio:v1" src/audio/preferences.ts`. Expected result: one line with the storage key. Confirm `src/campaign/progress.ts` still uses `candy-match-puzzle:progress:v1` and does not contain the audio key.

### 6. Add the categorized audio manager

**Files**

- Create: `src/audio/audio-manager.ts`

**Changes**

- Add `AudioManager` with `attach()`, `preload()`, `unlock()`, `pause()`, `resume()`, `playMusic()`, `playEffect()`, `restartMusic()`, `stopAll()`, `setMuted()`, and getters `isMuted`, `isUnlocked`, and `activeMusic`.
- Create `AudioContext` only inside `unlock()` during a `pointerdown` or `keydown` listener registered by `attach()`.
- Fetch audio bytes in `preload()` without creating an audio context.
- Decode copies with `bytes.slice(0)` because `decodeAudioData` can detach the input buffer.
- Do not throw when an asset is missing, decoding fails, or a source was already stopped.
- Close the context and clear decoded buffers when the last consumer detaches.
- Export the singleton `audioManager` and `getAudioManager()`.

**Code shape**

```ts
import { AUDIO_ASSETS, audioUrl, type AudioCategory, type EffectId, type MusicId, type SoundId } from '../assets/manifest'
import { loadMuted, saveMuted } from './preferences'

const CATEGORY_GAIN: Record<AudioCategory, number> = { music: 0.35, effects: 0.8, ui: 0.7 }
const soundIds = Object.keys(AUDIO_ASSETS) as SoundId[]

export class AudioManager {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private categories: Record<AudioCategory, GainNode> | null = null
  private buffers = new Map<SoundId, AudioBuffer>()
  private decoded = new Set<SoundId>()
  private fetched = new Map<SoundId, Promise<ArrayBuffer | null>>()
  private preloadPromise: Promise<void> | null = null
  private decoding: Promise<void> | null = null
  private musicSource: AudioBufferSourceNode | null = null
  private effectSources = new Set<AudioBufferSourceNode>()
  private currentMusic: MusicId | null = null
  private unlocked = false
  private paused = false
  private attached = 0
  private muted = loadMuted()

  private readonly unlockOnGesture = (): void => {
    void this.unlock()
  }

  private readonly visibilityChanged = (): void => {
    if (document.hidden) this.pause()
    else this.resume()
  }

  get isMuted(): boolean {
    return this.muted
  }

  get isUnlocked(): boolean {
    return this.unlocked
  }

  get activeMusic(): MusicId | null {
    return this.currentMusic
  }

  attach(): () => void {
    this.attached += 1
    if (this.attached === 1) {
      document.addEventListener('visibilitychange', this.visibilityChanged)
      window.addEventListener('pointerdown', this.unlockOnGesture, { passive: true })
      window.addEventListener('keydown', this.unlockOnGesture)
    }
    this.paused = document.hidden
    let released = false
    return () => {
      if (released) return
      released = true
      this.detach()
    }
  }

  private detach(): void {
    if (this.attached === 0) return
    this.attached -= 1
    if (this.attached > 0) return
    document.removeEventListener('visibilitychange', this.visibilityChanged)
    window.removeEventListener('pointerdown', this.unlockOnGesture)
    window.removeEventListener('keydown', this.unlockOnGesture)
    this.stopAll()
    this.unlocked = false
    this.paused = document.hidden
    this.decoding = null
    const context = this.context
    this.context = null
    this.master = null
    this.categories = null
    this.buffers.clear()
    this.decoded.clear()
    this.fetched.clear()
    this.preloadPromise = null
    if (context && context.state !== 'closed') void context.close().catch(() => undefined)
  }

  preload(): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise
    this.preloadPromise = Promise.all(soundIds.map(async id => {
      if (this.fetched.has(id)) return
      const request = fetch(audioUrl(id))
        .then(response => (response.ok ? response.arrayBuffer() : null))
        .catch(() => null)
      this.fetched.set(id, request)
      await request
    })).then(() => undefined)
    return this.preloadPromise
  }

  async unlock(): Promise<void> {
    if (this.attached === 0) return
    let context = this.context
    if (!context) {
      try {
        const created = new AudioContext()
        const master = created.createGain()
        master.gain.value = this.muted ? 0 : 1
        master.connect(created.destination)
        const categories: Record<AudioCategory, GainNode> = {
          music: created.createGain(),
          effects: created.createGain(),
          ui: created.createGain(),
        }
        for (const category of Object.keys(categories) as AudioCategory[]) {
          categories[category].gain.value = CATEGORY_GAIN[category]
          categories[category].connect(master)
        }
        this.context = created
        this.master = master
        this.categories = categories
        context = created
      } catch {
        return
      }
    }
    this.unlocked = true
    if (!this.paused && !document.hidden && context.state === 'suspended') {
      try {
        await context.resume()
      } catch {
        /* Audio stays suspended until the next user gesture. */
      }
    }
    void this.preload()
    this.ensureDecoded()
    this.startMusicIfReady()
  }

  private ensureDecoded(): void {
    if (!this.context || this.decoding) return
    const task = this.decodeAll()
    this.decoding = task
    void task.finally(() => {
      if (this.decoding === task) this.decoding = null
    })
  }

  private async decodeAll(): Promise<void> {
    const context = this.context
    if (!context) return
    await this.preload()
    if (this.context !== context) return
    for (const id of soundIds) {
      if (this.decoded.has(id)) continue
      const bytes = await this.fetched.get(id)
      if (this.context !== context) return
      if (bytes) {
        try {
          const buffer = await context.decodeAudioData(bytes.slice(0))
          if (this.context !== context) return
          this.buffers.set(id, buffer)
        } catch {
          /* Missing or invalid audio is silent and does not block gameplay. */
        }
      }
      this.decoded.add(id)
    }
    this.startMusicIfReady()
  }

  playMusic(id: MusicId | null): void {
    if (this.currentMusic === id) return
    this.currentMusic = id
    this.stopMusicSource()
    if (id) this.startMusicIfReady()
  }

  private startMusicIfReady(): void {
    const context = this.context
    const categories = this.categories
    const id = this.currentMusic
    if (!this.unlocked || !context || !categories || !id || this.musicSource || this.paused || document.hidden) return
    const buffer = this.buffers.get(id)
    if (!buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = AUDIO_ASSETS[id].loop
    source.connect(categories.music)
    source.onended = () => {
      if (this.musicSource === source) this.musicSource = null
      source.disconnect()
    }
    this.musicSource = source
    try {
      source.start(0)
    } catch {
      this.musicSource = null
      source.disconnect()
    }
  }

  private stopMusicSource(): void {
    const source = this.musicSource
    if (!source) return
    this.musicSource = null
    source.onended = null
    try {
      source.stop()
    } catch {
      /* The source may already have ended. */
    }
    source.disconnect()
  }

  playEffect(id: EffectId): void {
    if (!this.unlocked || this.muted || this.paused || document.hidden) return
    const context = this.context
    const categories = this.categories
    if (!context || !categories) return
    const buffer = this.buffers.get(id)
    if (!buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(categories[AUDIO_ASSETS[id].category])
    this.effectSources.add(source)
    source.onended = () => {
      this.effectSources.delete(source)
      source.disconnect()
    }
    try {
      source.start(0)
    } catch {
      this.effectSources.delete(source)
      source.disconnect()
    }
  }

  setMuted(muted: boolean): boolean {
    this.muted = muted
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.015)
    }
    return saveMuted(muted)
  }

  pause(): void {
    this.paused = true
    const context = this.context
    if (context && context.state === 'running') void context.suspend().catch(() => undefined)
  }

  resume(): void {
    if (document.hidden) return
    this.paused = false
    const context = this.context
    if (this.unlocked && context && context.state === 'suspended') void context.resume().catch(() => undefined)
  }

  restartMusic(id: MusicId): void {
    this.stopAll()
    this.playMusic(id)
  }

  stopAll(): void {
    this.stopMusicSource()
    this.currentMusic = null
    for (const source of this.effectSources) {
      source.onended = null
      try {
        source.stop()
      } catch {
        /* The source may already have ended. */
      }
      source.disconnect()
    }
    this.effectSources.clear()
  }
}

export const audioManager = new AudioManager()

export function getAudioManager(): AudioManager {
  return audioManager
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "export (class AudioManager|const audioManager|function getAudioManager)" src/audio/audio-manager.ts`. Expected result: one line for each named export.
- Run `grep -nE "^  (attach|preload|unlock|pause|resume|playMusic|playEffect|restartMusic|stopAll|setMuted)\(" src/audio/audio-manager.ts`. Expected result: one line for each of the ten public methods, including `pause()` and `resume()` for package 08.
- Run `grep -n "new AudioContext()" src/audio/audio-manager.ts`. Expected result: one occurrence inside `unlock()`, not in the constructor or module scope.

### 7. Consume cumulative presentation log events for sound effects

**Files**

- Create: `src/audio/sound-events.ts`
- Depends on: `docs/implementation/03-presentation-and-input.md`, `src/domain/presentation.ts`

**Changes**

- Accept package 03 `PresentationLog` and the last consumed event index.
- Return the last consumed event index so `GameScreen` can pass it back on the next render.
- Play only events with `index > consumedSequence` and a contiguous `event.sequence === index`.
- Deduplicate effects within one consumption pass so a multi-cell damage cascade plays `sfx-match` once.
- Map accepted and rejected swaps to distinct effects.
- Map damage events to `sfx-match`.
- Map special events by `Special`.
- Do not play audio when the log is incomplete or when no new events exist.

**Code shape**

```ts
import type { EffectId } from '../assets/manifest'
import type { PresentationLog } from '../domain/presentation'
import type { Special } from '../domain/specials'
import { audioManager } from './audio-manager'

const SPECIAL_SOUND: Record<Special, EffectId> = {
  horizontal: 'sfx-special-stripe',
  vertical: 'sfx-special-stripe',
  wrapped: 'sfx-special-wrapped',
  bomb: 'sfx-special-bomb',
  fish: 'sfx-special-fish',
}

export function playPresentationSounds(log: PresentationLog, consumedSequence: number): number {
  if (log.events.length !== log.nextSequence) return consumedSequence
  if (consumedSequence >= log.events.length - 1) return consumedSequence
  const played = new Set<EffectId>()
  const play = (id: EffectId) => {
    if (played.has(id)) return
    played.add(id)
    audioManager.playEffect(id)
  }
  let last = consumedSequence
  for (let index = consumedSequence + 1; index < log.events.length; index++) {
    const event = log.events[index]
    if (!event || event.sequence !== index) break
    last = index
    if (event.kind === 'swap') play(event.accepted ? 'sfx-swap' : 'sfx-invalid-swap')
    else if (event.kind === 'damage') play('sfx-match')
    else play(SPECIAL_SOUND[event.special])
  }
  return last
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "export function playPresentationSounds\(log: PresentationLog, consumedSequence: number\): number" src/audio/sound-events.ts`. Expected result: one line with the exact signature.
- Run `grep -nE "PresentationLog|SOUND" src/audio/sound-events.ts`. Expected result: one line importing `PresentationLog` from `../domain/presentation` and no array comparison.
- Run `pnpm lint`. Expected result: exit status 0 with no warnings.

### 8. Integrate audio, mute control, and UI artwork into the cumulative GameScreen and CSS

**Files**

- Modify: `src/GameScreen.tsx` (cumulative after packages 03, 04, and 06)
- Modify: `src/game.css` (`.top-actions`, `.mute-toggle`, `.sound-icon`, `.victory`)
- Preserve on merge: package 08's additive `setAttemptActive`, `isPageSuspended`, and lifecycle calls

**Changes**

- Start from the cumulative package 06 `GameScreen` behavior and keep package 03 presentation props and terminal gating.
- Keep package 03 `presentation={resolution.presentation}` of type `PresentationLog`, `attempt={generation}`, `key={generation}`, `onTerminalPresented`, `presented` state, `terminalPresented` calculation, and `Resolving...` status.
- Keep package 04 `objectiveState(game)`, `attemptResult(game)`, `AttemptResult`, score and stars in the HUD and victory section, `onWin(result)` prop, and the once-per-generation `reported` ref guard.
- Keep package 06 optional `boosters` and `onBoosterUsed` props, `emptyBoosterInventory` default, `useMachine(gameMachine, { input: { level, boosters } })`, `boosterReceipt`, `boosterError`, `BOOSTER_IDS` buttons, hammer targeting mode, booster rejection messages, and restart handling.
- Add audio attach, preload, and `music-gameplay` request on mount. Release on unmount.
- Consume new package 03 log events with `playPresentationSounds`. Reset `soundSequence` and `soundAttempt` refs when `generation` changes.
- Play `sfx-win` or `sfx-lose` and stop music when `terminalPresented` becomes true for the current generation and terminal status. Keep one terminal sound per generation and status.
- Keep `audioManager.restartMusic('music-gameplay')` in `restart()` so restart stops effects and restarts music. Clear hammer targeting as package 06 requires.
- Add the mute toggle with `aria-pressed`. Call `audioManager.setMuted` and show a `role="alert"` warning when preference storage fails. Play `sfx-ui-click` only when unmuting.
- Use `imageUrl('ui-sound-on')`, `imageUrl('ui-sound-off')`, and `imageUrl('ui-panel')`. Keep text labels and CSS background fallback color when image requests fail.
- Do not replace package 03 `PixiBoard` props with legacy props. Do not drop booster buttons or terminal gating.
- Package 08 is applied after package 07. Preserve its additive import, mount effect, and tick guard exactly as shown after the cumulative component code.

**Code shape**

`src/GameScreen.tsx` (complete cumulative implementation after packages 03, 04, and 06 plus package 07):

```tsx
import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import { imageUrl } from './assets/manifest'
import { audioManager } from './audio/audio-manager'
import { playPresentationSounds } from './audio/sound-events'
import {
  BOOSTER_IDS,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
} from './domain/boosters'
import type { Game } from './domain/core'
import { type AttemptResult, attemptResult, objectiveState } from './domain/scoring'
import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

const boosterLabels: Record<BoosterId, string> = { hammer: 'Hammer', shuffle: 'Shuffle', extraMoves: '+3 Moves' }
const rejectionMessages: Record<BoosterRejection, string> = {
  'no-inventory': 'No booster remaining.',
  'not-playing': 'Boosters are unavailable after the level ends.',
  busy: 'Wait for the board to settle.',
  'invalid-target': 'Choose a settled candy to remove.',
  'unsafe-shuffle': 'The board could not be shuffled safely. No booster was used.',
}

export function GameScreen({ level, onWin, onExit, onNext, boosters = emptyBoosterInventory, onBoosterUsed }: {
  level: Level
  onWin: (result: AttemptResult) => void
  onExit: () => void
  onNext?: () => void
  boosters?: BoosterInventory
  onBoosterUsed?: (booster: BoosterId) => void
}) {
  const [snapshot, send] = useMachine(gameMachine, { input: { level, boosters } })
  const { resolution, selected, generation, boosterReceipt, boosterError } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const objectives = objectiveState(game)
  const result = attemptResult(game)
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)
  const [targeting, setTargeting] = useState<BoosterId | null>(null)
  const [muted, setMuted] = useState(audioManager.isMuted)
  const [muteWarning, setMuteWarning] = useState(false)
  const lastReceipt = useRef(0)
  const reported = useRef<number | null>(null)
  const lastTerminal = useRef('')
  const soundSequence = useRef(-1)
  const soundAttempt = useRef(-1)

  useEffect(() => {
    const release = audioManager.attach()
    void audioManager.preload()
    audioManager.playMusic('music-gameplay')
    return release
  }, [])

  useEffect(() => {
    if (!boosterReceipt || boosterReceipt.sequence <= lastReceipt.current) return
    lastReceipt.current = boosterReceipt.sequence
    onBoosterUsed?.(boosterReceipt.booster)
  }, [boosterReceipt, onBoosterUsed])

  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, 140)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])

  useEffect(() => {
    if (soundAttempt.current !== generation) {
      soundAttempt.current = generation
      soundSequence.current = -1
    }
    soundSequence.current = playPresentationSounds(resolution.presentation, soundSequence.current)
  }, [generation, resolution.presentation])

  useEffect(() => {
    if (!terminalPresented || game.status === 'playing') return
    const key = `${generation}:${game.status}`
    if (lastTerminal.current === key) return
    lastTerminal.current = key
    audioManager.playMusic(null)
    audioManager.playEffect(game.status === 'won' ? 'sfx-win' : 'sfx-lose')
  }, [terminalPresented, game.status, generation])

  useEffect(() => {
    if (game.status !== 'won' || reported.current === generation) return
    reported.current = generation
    onWin(attemptResult(game))
  }, [game, generation, onWin])

  const canUseBooster = game.status === 'playing' && !busy
  const toggleHammer = () => {
    if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
    setTargeting(current => current === 'hammer' ? null : 'hammer')
  }
  const useImmediateBooster = (booster: 'shuffle' | 'extraMoves') => {
    setTargeting(null)
    send({ type: 'USE_BOOSTER', command: { booster } })
  }
  const restart = () => {
    setTargeting(null)
    audioManager.restartMusic('music-gameplay')
    send({ type: 'RESTART', seed: Date.now() })
  }
  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    setMuteWarning(!audioManager.setMuted(next))
    if (!next) audioManager.playEffect('sfx-ui-click')
  }
  const status = game.status === 'playing'
    ? targeting === 'hammer'
      ? 'Select a settled candy to remove.'
      : 'Select adjacent settled candies to swap.'
    : !terminalPresented
      ? 'Resolving...'
      : game.status === 'won'
        ? 'Level complete'
        : game.status === 'lost'
          ? 'Out of moves'
          : 'Resolution failed. Restart to retry.'

  return <main className="game">
    <h1>{level.title}</h1>
    <div className="top-actions">
      <button onClick={onExit}>Campaign</button>
      <button className="mute-toggle" aria-pressed={muted} onClick={toggleMute}>
        <span aria-hidden="true" className="sound-icon" style={{ backgroundImage: `url("${imageUrl(muted ? 'ui-sound-off' : 'ui-sound-on')}")` }} />
        Sound: {muted ? 'off' : 'on'}
      </button>
    </div>
    {muteWarning && <p role="alert">Audio preference could not be saved.</p>}
    <div className="hud"><span>Score: {game.score}</span><span>Moves: {game.moves}</span><span>{objectives.targetColor} candies left: {objectives.targetRemaining}</span><span>Jelly: {objectives.jellyRemaining}</span><span>Frosting: {objectives.frostingRemaining}</span><span>Stars: {result.stars} / 3</span></div>
    <div className="boosters" role="group" aria-label="Boosters">
      {BOOSTER_IDS.map(booster => <button key={booster} disabled={!canUseBooster || snapshot.context.boosters[booster] <= 0 || (targeting !== null && booster !== 'hammer')} aria-pressed={booster === 'hammer' ? targeting === 'hammer' : undefined} onClick={() => booster === 'hammer' ? toggleHammer() : useImmediateBooster(booster)}>{boosterLabels[booster]} ({snapshot.context.boosters[booster]})</button>)}
    </div>
    {targeting === 'hammer' && <p role="status">Select a settled candy to remove. Press Hammer again to cancel.</p>}
    {boosterError && <p role="alert">{rejectionMessages[boosterError]}</p>}
    <div className="board-shell">
      <PixiBoard presentation={resolution.presentation} attempt={generation} key={generation} game={game} moving={moving} selected={game.status === 'playing' && !targeting ? selected : null} onSwap={command => { if (!targeting) send({ type: 'SWAP', command }) }} onPress={reference => { if (targeting === 'hammer') { setTargeting(null); send({ type: 'USE_BOOSTER', command: { booster: 'hammer', target: reference } }) } else if (!targeting) send({ type: 'PRESS', reference }) }} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status" style={{ backgroundImage: `url("${imageUrl('ui-panel')}")` }}>
        <h2>Level complete!</h2>
        <p>All objectives completed</p>
        <p>Stars: {result.stars} of 3</p>
        <p>Score: {result.score}</p>
        <p>2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p>
        <strong>{result.movesRemaining} moves remaining</strong>
        {onNext && <button className="next-level" onClick={onNext}>Next level</button>}
        <div><button onClick={restart}>Replay</button> <button onClick={onExit}>Campaign</button></div>
      </section>}
    </div>
    <p role="status">{status}</p>
    <button onClick={restart}>Restart</button>
    <p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
```

Package 08 preservation additions. When package 08 lands, keep these exact lines in `src/GameScreen.tsx`. Package 08 owns these additions and this plan must not remove them.

```tsx
import { isPageSuspended, setAttemptActive } from './lifecycle/page-lifecycle'

// Add inside GameScreen, alongside the audio mount effect:
useEffect(() => {
  setAttemptActive(true)
  return () => { setAttemptActive(false) }
}, [])

// Replace the existing tick condition with this package 08 guard:
const timer = window.setInterval(() => { if (!document.hidden && !isPageSuspended()) send({ type: 'TICK' }) }, 140)
```

Package 08's `src/lifecycle/page-lifecycle.ts` calls `suspendActivePresentation()` and `getAudioManager().pause()` when the page hides, then `getAudioManager().resume()` and `resumeActivePresentation()` when visible. `PresentationDriver` belongs to package 03 and `audioManager` is exported by `src/audio/audio-manager.ts`. No package 07 code needs another lifecycle hook.

Add the following rules to `src/game.css`. Keep existing rules unchanged. Extend `.victory` with the two background sizing properties.

```css
.top-actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
.mute-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 10px; border: 1px solid #79577e; background: white; color: #482344; font: inherit; cursor: pointer; }
.sound-icon { display: inline-block; width: 20px; height: 20px; background-size: contain; background-repeat: no-repeat; background-position: center; }
.victory { background-size: cover; background-position: center; }
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit status 0 with no type errors.
- Run `grep -nE "PresentationLog|AttemptResult|objectiveState|attemptResult|BOOSTER_IDS|terminalPresented|playPresentationSounds|audioManager|onTerminalPresented|onBoosterUsed" src/GameScreen.tsx`. Expected result: all listed symbols appear. Package 03 log props and terminal gating, package 04 scoring and `AttemptResult`, package 06 boosters, and package 07 audio integration are present together.
- Run `grep -n "onWin(attemptResult(game))" src/GameScreen.tsx`. Expected result: one line inside the once-per-generation reported guard.
- Run `pnpm lint` and `pnpm build`. Expected result: both commands exit with status 0 and no lint warnings.
- Run `pnpm dev` and open Level 1 with audio files present. Before any click or key press, confirm no music plays. Click a candy. Expected result: `music-gameplay` starts looping. Perform an accepted swap, a rejected swap, a match, and a special activation. Expected result: each new package 03 presentation log event plays its mapped effect once and re-rendering does not replay older events.
- Win a level while clear animations are running. Expected result: the HUD keeps package 04 score and stars, boosters remain visible and obey package 06 inventory rules, `Resolving...` stays visible until package 03 terminal presentation, then the victory panel shows stars, score, thresholds, and moves remaining and `sfx-win` plays once. Click `Restart` and confirm hammer targeting clears and music restarts. Click `Sound: on` and confirm the label becomes `Sound: off`, `aria-pressed` becomes `true`, audio becomes silent, and reloading Level 1 keeps `Sound: off`. Click `Campaign` and confirm music and effects stop.
- When package 08 is present, switch tabs during a cascade. Expected result: `setAttemptActive(true)` was called on mount, the tick guard includes `!isPageSuspended()`, `suspendActivePresentation()` and `getAudioManager().pause()` run on hide, and `resumeActivePresentation()` plus `getAudioManager().resume()` run on return.

### 9. Produce the original asset files

**Files**

- Create: every image path listed in the image inventory under `public/assets/images/`
- Create: `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, and `public/assets/icons/maskable-512.png`
- Create: every audio path listed in the audio inventory under `public/assets/audio/`

**Changes**

- Create the files with the exact dimensions, formats, durations, and loop semantics in the inventory tables.
- Name each file exactly as listed in `src/assets/manifest.ts`.
- Keep every file local under `public/assets/`. Do not add remote URLs, CDN links, or proprietary assets.
- Do not change `index.html`, `vite.config.ts`, or `package.json` for these files.

**Validation**

Run the following checks from the repository root. Every command must exit with status 0.

```bash
for file in \
  public/assets/images/candy-red.png \
  public/assets/images/candy-blue.png \
  public/assets/images/candy-green.png \
  public/assets/images/candy-yellow.png \
  public/assets/images/candy-purple.png \
  public/assets/images/candy-orange.png \
  public/assets/images/candy-licorice.png \
  public/assets/images/special-horizontal.png \
  public/assets/images/special-vertical.png \
  public/assets/images/special-wrapped.png \
  public/assets/images/special-bomb.png \
  public/assets/images/special-fish.png \
  public/assets/images/armed-marker.png \
  public/assets/images/layer-jelly.png \
  public/assets/images/layer-chocolate.png \
  public/assets/images/layer-frosting.png \
  public/assets/images/layer-overlay.png \
  public/assets/images/layer-selection.png \
  public/assets/images/board-background.png \
  public/assets/images/ui-panel.png \
  public/assets/images/ui-sound-on.png \
  public/assets/images/ui-sound-off.png \
  public/assets/icons/icon-192.png \
  public/assets/icons/icon-512.png \
  public/assets/icons/maskable-512.png \
  public/assets/audio/music-gameplay.mp3 \
  public/assets/audio/sfx-swap.mp3 \
  public/assets/audio/sfx-invalid-swap.mp3 \
  public/assets/audio/sfx-match.mp3 \
  public/assets/audio/sfx-special-stripe.mp3 \
  public/assets/audio/sfx-special-wrapped.mp3 \
  public/assets/audio/sfx-special-bomb.mp3 \
  public/assets/audio/sfx-special-fish.mp3 \
  public/assets/audio/sfx-win.mp3 \
  public/assets/audio/sfx-lose.mp3 \
  public/assets/audio/sfx-ui-click.mp3
do
  test -f "$file" || { echo "Missing asset: $file"; exit 1; }
done
```

Expected result for file existence: all 36 listed files exist under `public/assets/`. No `Missing asset:` line appears.

```bash
file public/assets/images/*.png public/assets/icons/*.png public/assets/audio/*.mp3
```

Expected result for format: every image line ends with `PNG image data`. Every audio line contains `Audio file with ID3 version` or `MPEG ADTS, layer III` and reports MP3 data. No output says `ASCII text`, `HTML document`, or `empty`.

```bash
for file in public/assets/images/candy-*.png public/assets/images/special-*.png public/assets/images/armed-marker.png public/assets/images/layer-*.png
do
  sips -g pixelWidth -g pixelHeight "$file"
done
sips -g pixelWidth -g pixelHeight public/assets/images/board-background.png public/assets/images/ui-panel.png public/assets/images/ui-sound-on.png public/assets/images/ui-sound-off.png
sips -g pixelWidth -g pixelHeight public/assets/icons/icon-192.png public/assets/icons/icon-512.png public/assets/icons/maskable-512.png
```

Expected result for dimensions: each `sips` report shows the dimensions in the inventory table. Candy, special, and armed images report `pixelWidth: 128` and `pixelHeight: 128`. Layer images report `128` by `128`. `board-background.png` and `ui-panel.png` report `512` by `512`. `ui-sound-on.png` and `ui-sound-off.png` report `64` by `64`. `icon-192.png` reports `192` by `192`. `icon-512.png` and `maskable-512.png` report `512` by `512`.

```bash
for file in public/assets/audio/*.mp3
do
  echo "$file"
  afinfo "$file" | grep -E 'Data format:|estimated duration:'
done
```

Expected result for audio: `afinfo` reports an MPEG Layer III data format for every file. Estimated durations are within 0.05 s of the inventory durations: `music-gameplay.mp3` about 75 s, `sfx-swap.mp3` 0.15 s, `sfx-invalid-swap.mp3` 0.2 s, `sfx-match.mp3` 0.3 s, `sfx-special-stripe.mp3` 0.35 s, `sfx-special-wrapped.mp3` 0.4 s, `sfx-special-bomb.mp3` 0.7 s, `sfx-special-fish.mp3` 0.45 s, `sfx-win.mp3` 1.5 s, `sfx-lose.mp3` 1.2 s, and `sfx-ui-click.mp3` 0.08 s. On a non-macOS host, use `ffprobe -v error -show_entries format=duration -of csv=p=0 "$file"` and compare against the same durations.

```bash
pnpm build
test -d dist/assets/images
test -d dist/assets/icons
test -d dist/assets/audio
test -f dist/assets/icons/icon-192.png
test -f dist/assets/icons/icon-512.png
test -f dist/assets/icons/maskable-512.png
```

Expected result for build output: `pnpm build` exits with status 0, all three asset directories exist under `dist/assets/`, and the three PWA icons exist at the exact paths used by package 08.

```bash
pnpm preview
```

Expected result for preview: opening the printed local preview URL loads the default `Overworld` screen and entering Level 1 loads the board with no network request for `/candy-match-puzzle/assets/...` returning 404. Network requests for images, audio, and the three PWA icons start with `/candy-match-puzzle/assets/`.

## Invariants

- Domain state in `src/domain/` remains independent of textures, audio, and animation.
- Texture loading never mutates `Game`, `Resolution`, or command validity.
- Package 03 `PresentationDriver` remains the only owner of event consumption, per-occupant animation handles, swap cancellation, reconciliation, suspension, reduced motion, and terminal notification. `PixiBoard` does not add `swapTimeline` or `pendingPresentation`.
- Package 03 `PresentationLog` sequences remain contiguous and append-only. Audio consumption reads only new indices and never changes the log.
- Package 04 `AttemptResult`, `objectiveState()`, `attemptResult()`, score, stars, thresholds, and once-per-generation `onWin(result)` remain intact.
- Package 06 booster props, `boosters`, `boosterReceipt`, `boosterError`, `USE_BOOSTER` commands, targeting state, inventory disable rules, and rejection messages remain intact.
- Occupant visuals remain keyed by stable `candy.id`. Appearance changes update the same `Container` and never replace occupant identity.
- `PixiBoard` host methods (`reconcile`, `snapOccupant`, `animateOccupant`, `animateSwap`) move and style `sprite.art.container`. They do not own or cancel GSAP handles.
- A missing or invalid image for one appearance falls back to the procedural drawing for that appearance without throwing.
- A missing or invalid audio asset produces silence without throwing into gameplay and without blocking input or resolution.
- No audio context is created and no sound plays before a user gesture invokes `unlock()`.
- Audio never autoplays on mount, route change, or visibility return.
- `pause()` and `resume()` are idempotent and safe before unlock and after detach.
- `detach()` stops music and effects and closes the audio context when the last `GameScreen` releases it.
- Mute applies to music, effects, and UI categories through the master gain.
- Mute preference uses key `candy-match-puzzle:audio:v1` and never writes to the progress key.
- All asset URLs use `import.meta.env.BASE_URL`.
- No remote resource is requested by runtime code.

## Edge cases and failure behavior

- One image fails to load: `preloadArt()` publishes `partial` state. Appearances that need the failed image use procedural `Graphics`. Appearances with complete textures use textured sprites.
- All images fail to load: `preloadArt()` publishes `failed` state with an empty texture map. The board renders with the existing procedural drawing and the stage background `0x79577e`.
- An image loads after `PixiBoard` initializes: `subscribeArt` calls `updateRef.current()`. That calls `PresentationDriver.update()` with the latest log and snapshot. Already consumed sequences are skipped and package 03 host `reconcile()` runs. Each `OccupantArt` and `CellLayerArt` compares its `ArtState` reference and redraws with textures.
- `PixiBoard` unmounts before `app.init` completes: cleanup marks `lifecycle.disposed`, unsubscribes, destroys backdrop and cell arts, and the async initializer destroys the `Application` when initialization resolves.
- Occupant removed while its animation runs: package 03 `PresentationDriver` cancels the stale operation, then `reconcile()` calls `sprite.art.destroy()`. Only the container and children are destroyed. Shared textures remain loaded.
- Reduced motion enabled: package 03 `PresentationDriver` consumes event sequences without creating animations and snaps the host. Audio behavior stays the same and remains gated by unlock and mute.
- Package 03 terminal state before animations finish: `terminalPresented` stays false, status shows `Resolving...`, the win or lose sound waits, and the victory overlay stays hidden. After the driver calls `onTerminalPresented` for the current attempt, the overlay appears, `sfx-win` or `sfx-lose` plays, music stops, and package 04 `onWin(attemptResult(game))` is still delivered once.
- Audio log replay on unrelated re-render: `soundSequence` stores the last consumed event index, so unchanged `PresentationLog` events never replay sounds. Package 03 log events are cumulative across an attempt.
- Attempt restart resets audio sequence refs: package 06 `RESTART` increments `generation`. The sound effect sees the changed generation, resets `soundSequence` and `soundAttempt` to `-1`, and consumes the new empty log without playing old events. `restartMusic()` stops old effects and restarts music.
- Booster hammer uses the presentation path: accepted hammer damage is appended to the package 03 log, so `playPresentationSounds()` plays `sfx-match` once through the same sequence consumer. Booster receipt and `onBoosterUsed` remain unchanged.
- User mutes before first gesture: `master.gain.value` is `0` when `unlock()` creates the audio graph. Music can still be requested but remains silent.
- User toggles mute before unlock: `setMuted` persists the preference and stores the value. `unlock()` applies it when creating the master gain.
- Storage rejects mute write: `setMuted` still updates in-memory gain and the UI shows `Audio preference could not be saved.`
- Audio fetch or decode fails: the sound ID is marked decoded without a buffer. `playEffect` returns without throwing. Music waits without throwing.
- `AudioContext` construction fails or stays suspended because of autoplay policy: `unlock()` returns. The next `pointerdown` or `keydown` retries `unlock()` and calls `resume()` when the context exists.
- Page hidden during playback: manager `visibilitychange` calls `pause()` and suspends the context. Package 08 `pause()` is additive and safe. When visible, manager and package 08 may both call `resume()`. Only the first resume changes suspended context state.
- Page hidden before unlock: `attach()` sets `paused = document.hidden`. A hidden page cannot produce the gesture that creates the context. On visibility return, `resume()` clears the paused state and waits for unlock or context resume.
- `GameScreen` restart: `restartMusic` stops active effects and music, clears `currentMusic`, and requests `music-gameplay` again. Package 06 targeting clears. Package 03 `PixiBoard` remounts through `key={generation}` and disposes its driver, animations, views, and active-driver registration.
- Package 08 lifecycle present: package 08 calls `suspendActivePresentation()` and `getAudioManager().pause()` on hide, then `getAudioManager().resume()` and `resumeActivePresentation()` on visible. The audio manager may also call `pause()` or `resume()` from its own `visibilitychange` listener. Calls are idempotent. Package 08 `setAttemptActive` and `isPageSuspended` lines stay in place.
- Package 08 lifecycle absent: package 07 still works alone. The audio manager listens to `visibilitychange` while attached, and package 03 driver suspension is owned by package 08's later integration.
- `GameScreen` exit: the release callback calls `detach()`, which stops music and effects, removes gesture and visibility listeners, closes the context, and clears decoded buffers.
- Duplicate unlock calls: `unlock()` reuses the existing context and does not create extra nodes.
- Two `GameScreen` consumers in one page: `attach()` reference counting keeps the context alive until the last release. Gesture and visibility listeners are registered once.
- `AudioContext` suspended by the browser after backgrounding: `resume()` runs when visible and unlocked.
- Music requested while decode is pending: `currentMusic` stores the request. `decodeAll()` calls `startMusicIfReady()` after decoding and starts the loop when unlocked and visible.

## Verification

Run these automated gates after implementation:

```bash
pnpm typecheck
pnpm lint
pnpm build
```

Expected result: all three commands exit with status 0 and no lint warnings.

Do not add automated tests. Use these manual scenarios with `pnpm dev` and the default `Overworld` flow.

1. Cumulative baseline first: run `pnpm typecheck`, `pnpm lint`, and `pnpm build` once packages 01 through 06 are present and before changing files. Expected: all pass. Confirm `src/PixiBoard.tsx` contains `PresentationDriver` and `PresentationHost`, and `src/GameScreen.tsx` contains score, stars, `AttemptResult`, boosters, and terminal gating before applying package 07.
2. Missing-asset fallback: before adding any image under `public/assets/images/`, open Level 1 from `Overworld`. Expected: the board renders with procedural candies, layers, selection, and the `0x79577e` stage background. No exception appears in the console. Swaps, specials, blockers, package 04 score updates, package 06 booster controls, and the victory overlay still work.
3. Complete artwork: add all images from the inventory, reload Level 1. Expected: candies use textured sprites, one occupant ID keeps the same appearance and container through swaps, and layers and selection use their layer textures. Blocker and selection layers render above candies and below activation effects.
4. Package 03 ownership regression: during a cascade, tap a second independent candy. Expected: package 03 per-occupant cancellation still applies, no global `swapTimeline` exists, and `resumeActivePresentation()` or `suspendActivePresentation()` still reconciles textured sprites. Package 03 `PresentationLog` sequences remain contiguous.
5. Package 04 and 06 regression: earn score and stars, complete a level, and confirm the HUD shows score, stars, and objective values from `objectiveState()`. Confirm `onWin(result)` receives `AttemptResult` once for the attempt. Confirm `result.levelId`, `result.score`, `result.stars`, and `result.movesRemaining` are shown in the terminal-gated victory panel.
6. Booster regression: with boosters available, use Hammer, Shuffle, and +3 Moves. Expected: buttons disable from package 06 inventory rules, Hammer clears targets on restart, booster errors appear from `rejectionMessages`, accepted Hammer damage plays one `sfx-match` through the package 03 log consumer, and `onBoosterUsed` still fires once per receipt sequence.
7. Package 03 terminal gating: win a level while a clear animation is running. Expected: status shows `Resolving...`, the victory overlay stays hidden, and no win sound plays until the driver reports terminal presentation. Then the overlay appears, `AttemptResult` is reported, `sfx-win` plays once, and music stops. Repeat with a loss.
8. Single image failure: remove or rename `public/assets/images/candy-green.png`, reload. Expected: green candies use the procedural green drawing while other colors use textures. No crash occurs.
9. Board background failure: remove or rename `public/assets/images/board-background.png`, reload. Expected: the stage shows `0x79577e` and all other art still renders.
10. Audio missing: with no audio files present, click a candy and complete a swap. Expected: gameplay and presentation succeed with no uncaught promise rejection and no console exception from the audio manager.
11. Gesture unlock and no autoplay: with audio files present, reload and do not interact. Expected: no music plays. Press a candy or press a key. Expected: `music-gameplay` starts looping. Confirm the countdown/ticks are not blocked by audio decoding.
12. Effect mapping and sequence consumption: perform an accepted swap, a rejected swap, a match, a stripe activation, a wrapped activation, a bomb activation, a fish activation, a win, and a loss. Expected: each new package 03 log event plays its mapped one-shot once, rerenders with the same log replay nothing, each effect plays at most once per consumption pass, and music stops on terminal presentation.
13. Mute persistence: click `Sound: on`. Expected: label changes to `Sound: off`, `aria-pressed` is `true`, and all sound becomes silent. Reload and open Level 1. Expected: `Sound: off` is restored and audio stays silent. Click again and reload. Expected: sound is enabled and a UI click plays on unmute.
14. Visibility lifecycle: start music, switch tabs or hide the page. Expected: audio pauses. Return to the page. Expected: audio resumes without restarting from the beginning. With package 08 active, confirm `suspendActivePresentation()`, `getAudioManager().pause()`, `getAudioManager().resume()`, and `resumeActivePresentation()` run and `isPageSuspended()` gates ticks.
15. Unmount and restart: start music and an effect, then click `Restart` during playback or while targeting Hammer. Expected: targeting clears, active effects stop, `music-gameplay` restarts, a new attempt starts, and old log events do not replay sounds. Click `Campaign` to exit. Expected: music and effects stop. Confirm no audio context remains active in browser devtools.
16. Reduced motion: enable `prefers-reduced-motion: reduce` in browser devtools, reload, unlock audio, and play. Expected: package 03 presentation skips animations and snaps, audio unlock, mute, effects, and visibility pause still operate, and sounds still correspond to new log events.
17. Storage failure: block `localStorage.setItem` for `candy-match-puzzle:audio:v1` in devtools or use a storage-denied context. Click the mute toggle. Expected: mute still changes in memory and `Audio preference could not be saved.` appears with `role="alert"`.
18. UI artwork fallback: remove `ui-panel.png`, `ui-sound-on.png`, and `ui-sound-off.png`, win Level 1, and inspect the mute button. Expected: the victory panel keeps its CSS background color and readable text, and the mute button keeps its text label with no broken-image marker.
19. Base path: run `pnpm build` and `pnpm preview`. Inspect network requests. Expected: image, audio, and icon requests start with `/candy-match-puzzle/assets/`. Confirm `public/assets/icons/icon-192.png`, `icon-512.png`, and `maskable-512.png` exist in `dist/assets/icons/`.
20. Safe cleanup: leave Level 1 to `Overworld`, re-enter, and repeat twice. Expected: no duplicate music loops, no duplicate presentation drivers, and no listener growth.

## Acceptance criteria

- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass.
- The asset manifest lists every image and audio file in the inventory with exact repository-relative file names, and `imageUrl` and `audioUrl` resolve through `import.meta.env.BASE_URL`.
- All listed original image, audio, and PWA icon files exist with the specified dimensions, formats, durations, and loop semantics.
- Board rendering shows original textures for complete appearances and uses the existing procedural `Graphics` for missing or failed textures.
- `src/PixiBoard.tsx` keeps package 03 `PresentationDriver` and `PresentationHost` behavior. No global `swapTimeline` or `pendingPresentation` array is introduced. Per-occupant animation handles, cancellation, suspension, reduced motion, and terminal notification still operate.
- Occupant sprites remain keyed by stable `candy.id`, and appearance changes update the same `OccupantArt` container.
- Package 04 score, stars, `objectiveState()`, `attemptResult()`, `AttemptResult`, `level.starThresholds`, and once-per-generation `onWin(result)` are preserved.
- Package 06 booster props, booster buttons, hammer targeting, `boosterReceipt`, `boosterError`, rejection messages, `USE_BOOSTER` commands, and restart behavior are preserved.
- Package 03 `attempt`, `presentation={resolution.presentation}`, `onTerminalPresented`, `terminalPresented` gate, `Resolving...` status, and `key={generation}` are preserved.
- Package 08 lifecycle additions remain mergeable without changing package 07 code. `getAudioManager().pause()` and `resume()` remain the only audio lifecycle symbols package 08 needs.
- No audio plays before a user gesture. Music starts after the first gesture, and no autoplay occurs on mount.
- Sound effects map to accepted swaps, rejected swaps, damage, each special type, win, and loss. Each package 03 log event triggers at most one sound per consumption pass and never replays after sequence consumption.
- Win and lose sounds play only after package 03 terminal presentation is presented for the current attempt.
- Music, effects, and UI sounds use the explicit `music`, `effects`, and `ui` categories.
- `audioManager.pause()` and `audioManager.resume()` exist at `src/audio/audio-manager.ts`, are idempotent, and are safe before unlock.
- Hiding the page pauses audio and returning resumes it after unlock. Leaving `GameScreen` stops audio and closes its context. Restarting an attempt stops effects and restarts music.
- The mute toggle persists across reloads under `candy-match-puzzle:audio:v1`. Storage failure is visible and does not block in-memory muting.
- Reduced-motion behavior remains intact for presentation, and audio is controlled by unlock and mute.
- No runtime code references remote resources or proprietary King assets.
- PWA icon paths `public/assets/icons/icon-192.png`, `public/assets/icons/icon-512.png`, and `public/assets/icons/maskable-512.png` are present for package 08.

## Known limits and parity evidence

- Original artwork and audio are production assets. This plan does not create binary files. Until artists and sound designers produce the listed files, runtime code uses the procedural graphics fallback and silent audio.
- MP3 decoding depends on browser support. Target browsers support MP3 and Web Audio. If a browser cannot decode an asset, the associated sound remains silent.
- Web Audio can stay suspended when browser autoplay policy requires a direct user gesture. The next `pointerdown` or `keydown` retries unlock.
- Mute does not stop the music source. It sets the master gain to zero so unmuting is immediate. `pause()`, `detach()`, and `stopAll()` stop or suspend playback.
- Workspace browser verification and audible checks require a real browser and speakers or headphones. Automated gates check types, lint, and build only.
- There is no King parity evidence applicable to artwork or audio, and none is claimed. The target contract requires original assets. No unresolved evidence blocks this package under the 2026-12-25 maintainer authorization.
- Package 03 owns `src/presentation/driver.ts`, `PresentationLog`, and presentation input ownership. This plan keeps those modules unchanged and integrates art and audio through the package 03 `PresentationHost` and log contracts.
- Package 04 owns scoring, stars, objectives, and `AttemptResult`. This plan keeps those modules unchanged and only adds audio and UI artwork around the package 04 HUD and victory fields.
- Package 06 owns boosters, progress v2, and rewards. This plan keeps those modules and interfaces unchanged and adds audio and UI artwork around the cumulative package 06 `GameScreen`.
- Package 08 owns manifest, service worker, and page-lifecycle files. It consumes `audioManager.pause()` and `audioManager.resume()` and the three agreed icon paths. Package 08 adds `setAttemptActive` and `isPageSuspended` to `GameScreen` after package 07 lands. This package does not create `manifest.webmanifest` or a service worker.
- Package 06's published `GameScreen` snippet references package 04 score and star additions while showing pre-package 03 terminal gating and pre-package 04 HUD fields. The cumulative component in step 8 resolves that merge by preserving all three package contracts. If package 03, 04, or 06 exact symbols differ at implementation time, keep their public behavior and apply only the audio, mute, terminal-gated sound, and image URL additions from step 8.

## Addendum: ambient background loop and UI polish (2026-12-26)

- Added original `public/assets/audio/ambient-loop.mp3` (12 s, stereo 44.1 kHz MP3, seamless synthesized pad) and registered `ambient-loop` under the new `ambient` audio category with gain `0.24`.
- `AudioManager` now supports a separate looping ambient source through `playAmbient(id)` and `activeAmbient`. It shares gesture unlock, preload/decode, mute, visibility pause/resume, and teardown with music; `GameScreen` starts it with `music-gameplay`, stops it on terminal presentation, and restarts it on Replay.
- Added a CSS-only ambient backdrop drift behind the app shell plus polished pills, buttons, booster icons, level markers, board frame, result panels, and focus states. Background motion and hover transitions are disabled under `prefers-reduced-motion`.
- Verification: `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass; browser verification confirmed both music and ambient loops start after gesture unlock, desktop/mobile layout, and no console errors.

## Addendum: Cycles look-development experiments (2026-12-26)

- Added reproducible Blender 5.3 lookdev tooling in `tools/blender/lookdev_experiments.py` and `tools/blender/build_lookdev_sheets.py`, plus the saved scene `docs/artwork/lookdev/candy_lookdev.blend` and rendered evidence under `docs/artwork/lookdev/`.
- The canonical six-family scene (hard candy, gummy fish, chocolate with raised sprinkles, piped frosting, licorice coil, jelly tile) uses the study's proposed Cycles studio rig: 600 W rectangular key, 180 W disk fill, 120 W rectangular rim, 0.15 neutral-gray world, transparent film, orthographic camera and Khronos PBR Neutral view transform. Values are experimental starting points, not recovered King production settings.
- Ablation sheets cover lighting contributions, hard-candy roughness (0.08–0.38), hard-candy coat weight (0–1.0), gummy-fish subsurface (0–0.30), and color management (Standard / AgX / Khronos PBR Neutral), with settings printed alongside each render. A baseline comparison sheet places the existing 256x256 EEVEE textures beside Cycles production-start closeups.
- Findings: key+fill+rim gives the strongest shape and edge separation; roughness 0.18–0.28 and coat 0.25–0.50 preserve a glossy shell without plastic mirroring; gummy SSS around 0.15 reads most edible; Khronos PBR Neutral keeps candy saturation while avoiding Standard's highlight clipping and AgX's desaturation. Pure transmission for the jelly tile rendered dark against transparent film, so the lookdev start uses a documented hybrid SSS+transmission approximation until composited passes or a runtime shader are evaluated.
- Current production textures and runtime imports are unchanged; lookdev renders are evidence for a future pipeline/exporter decision, not replacement assets. See [lookdev README](../artwork/lookdev/README.md) for sheets, observations, limits and reproduction commands.
- Turtle candy 3D model (`tools/blender/turtle_candy.py`, `docs/artwork/lookdev/turtle-candy/`): original procedural Blender model requested from a user-provided candy photo — a fused six-lobe white marshmallow body under a lime translucent gummy oval dome with seven raised tortoise scutes. Outputs include `turtle-candy.blend`, `turtle-candy.glb`, five 64-sample Cycles studio renders, `metadata.json` and `turtle-candy-sheet.png`; compose with `tools/blender/build_turtle_sheet.py`. This is an original lookdev model inspired by the reference shape language, not a recovered source mesh, proprietary asset or runtime replacement.
- Turtle blocker board assets (`turtle_candy.py --board-sprites`): `blocker-turtle-2.png` (intact shell) and `blocker-turtle-1.png` (cracked shell) are baked top-down 256×256 RGBA masters plus 128×128 `standard/` derivatives and registered in `src/assets/manifest.ts`. `CellLayerArt` in `src/assets/pixi-art.ts` resolves the turtle sprite when `level.turtles[index]` is true, choosing intact for 2 frosting layers and cracked for 1; the raw `.glb` is not loaded by Pixi. `LevelSchema` adds a boolean `turtles` array requiring playable terrain with 1–2 frosting layers; `level-3` places four 2-layer turtle blockers in row 4 and reuses existing frosting damage/objective rules (no new mechanical hypothesis). `GameHud` switches to the turtle icon and the accessible objective label `Frosting and turtle shells` on levels that contain turtles. Browser check on Level 3 confirmed all four intact and cracked states render and `blocker-turtle-1/2` load from the standard tier; domain probe confirmed adjacent hits decrement turtle layers one at a time through cracked (1) and cleared (0) transitions.
- Geometry follow-up (`tools/blender/lookdev_geometry.py`, `docs/artwork/lookdev/geometry/`): 50% overlays against decompiled Candy Crush HD atlas sprites (`candy_hd.webp` via `candy.xml`; local reference, not committed) showed the current production silhouettes already track the originals closely (shape IoU green 0.954, blue 0.945, orange 0.964, red 0.879, purple 0.889, yellow 0.960). Revised decomp-aligned candidates improve outline match to green 0.960 (tall waisted barrel aspect 0.90), blue 0.976 (near-full ball with equatorial seam), orange 0.977 (ring lozenge aspect 1.35 with dimple + torus ridge), red 0.932 (upright 80° arc bean), purple 0.947 (fused 6-lobe balanced cluster) and yellow 0.973 (teardrop aspect 0.80). Board-sample coverage hierarchy is preserved for the reference-weight pass rather than equalizing all six. Remaining differences are mainly orange groove depth, purple surface nodules and lighting/material highlights. Production textures and runtime imports remain unchanged pending acceptance and a final exporter/mesh pass.
