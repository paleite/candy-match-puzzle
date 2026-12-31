# Runtime sprite atlas

The game serves artwork from WebP sprite atlases with PNG fallbacks. Individual runtime PNGs are not shipped under `public/assets/images/`.

## Layout

| Path | Contents |
|---|---|
| `docs/artwork/source/` | Canonical 74 source PNGs. Candy files include the authentic confectionery pass adopted from `docs/artwork/authentic/candidates/`. |
| `public/assets/sprites/standard.webp` | Primary standard-tier atlas (73 frames, 2048×1162, half-size frames except full-tier-only assets). |
| `public/assets/sprites/standard.png` | Lossless fallback for `standard.webp`. |
| `public/assets/sprites/full.webp` | Primary full-tier atlas (73 frames, 2048×3092, source-size masters). |
| `public/assets/sprites/full.png` | Lossless fallback for `full.webp`. |
| `public/assets/sprites/ui-panel.webp` / `.png` | Standalone victory-panel background; CSS stretches it with `background-size: cover`, so it is not part of the square atlas. |
| `src/assets/sprite-atlas.ts` | Generated frame rectangles, atlas dimensions and standalone-image metadata. |

`public/assets/sprites/` replaces the previous `public/assets/images/` tree (including the old `standard/` derivatives). Source files are kept outside `public/` so Vite does not copy them into `dist/`.

## Delivery contract

- `src/assets/resolution.ts` selects `standard` at `devicePixelRatio <= 2` or `full` above it, once per page load.
- `src/assets/art-loader.ts` requests `{standard|full}.webp` first and retries with `{standard|full}.png` when WebP decoding fails. The standalone `ui-panel` follows the same WebP → PNG order.
- The decoded atlas is reused by both Pixi and DOM CSS sprites:
  - `art-loader.ts` creates one `ImageSource` and `Texture` frames for Pixi (`OccupantArt`, `BoardBackdrop`, `CellLayerArt`, effects).
  - `src/assets/SpriteIcon.tsx` renders DOM icons as CSS `background-position`/`background-size` crops from the same atlas image.
- `public/sw.js` revalidates `assets/sprites/` requests network-first with cache fallback and bumps its cache version when the atlas format changes.
- `FULL_TIER_ONLY` in `src/assets/manifest.ts` marks the seven assets that keep source dimensions in the `standard` atlas: `board-background`, `ui-panel`, `ui-victory`, `ui-failure`, `ui-star-filled`, `ui-star-empty` and `special-fish`. The star frames stay 256 px so the extra-large victory star remains crisp on 2x displays.
- Victory modal artwork is fully covered by the preload gate: `ui-panel` is decoded as a standalone image, while `ui-victory`, `ui-star-filled` and `ui-star-empty` are frames in the decoded `standard`/`full` atlas. `VictoryAward` only swaps preloaded atlas frames and introduces no lazy runtime image requests.

## Rebuilding

```sh
blender -b --python tools/blender/render_booster_art.py -- --out docs/artwork/source --samples 64
pnpm sprites
```

`tools/blender/render_booster_art.py` renders the six standalone booster sources (`booster-hammer`, `booster-free-switch`, `booster-stripe-brush`, `booster-extra-moves`, `booster-start-color-bomb`, `booster-start-striped-wrapped`) at 256px with the shared studio rig and an 86% framing occupancy. `tools/build_sprites.py` reads `src/assets/manifest.ts` and `docs/artwork/source/`, writes both tiers and the standalone background, then regenerates `src/assets/sprite-atlas.ts`. It requires Python 3 with Pillow and NumPy, matching the existing Blender artwork tooling. Commit the generated sprites and metadata together.
