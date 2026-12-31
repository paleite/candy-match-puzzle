# Candy and booster artwork comparisons

This folder contains full-color PNGs for comparing the game's artwork with reference artwork. It is intended for visual review and geometry improvements.

## Files

- `originals/` contains extracted Flash bitmap references at their original dimensions. Striped entries are composites of the complementary colored and white layers.
- `recreations/` contains snapshots of the canonical PNGs from `docs/artwork/source/`.
- `blends/` contains a full-color absolute difference image for each matched pair.
- `sheets/` contains three-column review sheets with the original, difference and recreation, plus `ranked-all.png`, which shows every matched pair with reference/target, absolute difference, both silhouettes and the silhouette overlay sorted from most to least silhouette mismatch.
- `manifest.json` records each pair, the SWF path, bitmap ID, source SHA-256 and any layer/composition notes. Reference-only entries have `recreation: null`.
- `metrics.json` records quantitative visual, silhouette and striped-interior metrics for every matched pair, together with the measurement method.
- `build.py` regenerates the blends, sheets and metrics. `extract.py` extracts supported bitmap tags from a local SWF. `extract_striped.py` extracts and composites all twelve complete striped references.

## Reference corrections and provenance

- **Striped candies:** `CandyCrushGame.swf` splits each striped candy into a colored stripe layer and a complementary white stripe layer. Both bitmaps share the same sprite placement origin, so the full reference is the white layer alpha-composited first and the colored layer second at `(0,0)`. The manifest records both bitmap IDs under `referenceLayers`; `extract_striped.py` reproduces all twelve `originals/{color}-{orientation}.png` files. Colored-layer-only references omitted the white stripes and distorted silhouette measurements.
- **Booster naming:** bitmap `147` in `CharmShopAssets.swf` is the teeth-shaped `GA_sweet_teeth` artwork and is recorded as `booster-sweet-teeth`, not Lucky Candy. Bitmap `157` is the checkmark-on-pink-circle icon recorded as `booster-lucky-candy`.
- **Swedish Fish:** bitmap `141` is a three-fish booster cluster from the shop. There is no production counterpart, so it is reference-only. `docs/artwork/source/special-fish.png` is the separate right-facing single swimming-effect fish and is not a recreation of this booster.
- **Board Color Bomb:** `CandyCrushGame.swf` symbol `45` (`GA_ColorBomb_normal`) is the board Color Bomb animation strip (1311×68; 19 frames of 69×68). `originals/board-color-bomb-normal.png` is frame 0 and is compared against `docs/artwork/source/candy-color-bomb.png` as `candy-color-bomb`. `graphics_mode_all.swf` bitmap `93` (`GA_rainbow`) is not the board Color Bomb; it is kept separately as the reference-only `rainbow` row.
- **Reference-only boosters:** Coconut Wheel (`145`), Extra Time (`153`), Sweet Teeth (`147`) and Lucky Candy (`157`) have no matching production assets and are recorded with `recreation: null`. `graphics_mode_all.swf` defines a `GA_shuffle_bag` symbol (character `56`), but no standalone Shuffle shop bitmap was extracted into this archive, so Shuffle is not paired or invented here.

## Production asset coverage

- **All 31 candy sources** in `docs/artwork/source/` are compared: six normals, twelve striped variants, six wrapped, six fish and `candy-color-bomb.png`.
- **In-game Color Bomb:** `candy-color-bomb.png` is the board special sprite used by `src/assets/pixi-art.ts`. It is compared as `candy-color-bomb` against `CandyCrushGame.swf` symbol #45 `GA_ColorBomb_normal` frame 0. The shop Color Bomb icon (`CharmShopAssets.swf` #143) remains as `booster-color-bomb`; `GA_rainbow` (`graphics_mode_all.swf` #93) is `rainbow`, reference-only.
- **Booster source PNGs:** all six are compared, although two comparison names follow the shop booster rather than the production filename:
  - `booster-hammer.png` -> `booster-hammer`
  - `booster-free-switch.png` -> `booster-free-switch`
  - `booster-stripe-brush.png` -> `booster-stripe-brush`
  - `booster-extra-moves.png` -> `booster-extra-moves`
  - `booster-start-color-bomb.png` -> `booster-color-bomb`
  - `booster-start-striped-wrapped.png` -> `booster-striped-wrapped`
- **In-game booster UI:** `BOOSTER_IDS` exposes `hammer`, `shuffle` and `extraMoves`. Hammer and Extra Moves use `booster-hammer.png` and `booster-extra-moves.png`; Shuffle uses the inline `ShuffleIcon` SVG in `GameScreen.tsx`, while the campaign screen uses `booster-free-switch.png` for the Shuffle inventory label (compared above). `booster-stripe-brush.png`, `booster-start-color-bomb.png` and `booster-start-striped-wrapped.png` are present in the manifest/atlas but have no current runtime reference in `src/`.
- **Not compared:** `docs/artwork/source/special-fish.png` is the in-game swimming-effect fish and has no matching reference row in this archive (it is not the three-fish Swedish Fish booster). The reference-only assets are the shop boosters Coconut Wheel, Extra Time, Sweet Teeth, Lucky Candy and Swedish Fish, plus `GA_rainbow`; they have originals but no production counterpart. No standalone Shuffle shop bitmap was extracted; `graphics_mode_all.swf` defines a `GA_shuffle_bag` symbol (character `56`), but its bitmap mapping is unresolved. The archive has 37 matched production assets (31 candies and 6 boosters) and 6 reference-only rows.

## How the blends were made

The original and recreation are opened as RGBA. Each is cropped to the bounding box of alpha values of at least 32, resized to fit a 232-pixel square and centered on a 256-pixel canvas with a dark neutral background. Aspect ratio is preserved. The blend uses Pillow's `ImageChops.difference`, which computes the absolute difference in each RGB channel. Identical pixels are black. Bright pixels indicate differing color or coverage.

The sheets use the same fitted inputs. Independent scaling makes shape comparisons easier but hides differences in absolute size. Use the untouched PNGs to assess native proportions and padding. No automatic rotation or registration is applied. Differences in pose, shadow, lighting and color all appear in the blend.

Wrapped reference bitmaps are wrapped presentations; compare these with the full recreation while accounting for the difference in presentation. Booster references come from the shop artwork, which can include outlines absent from board artwork. Reference-only entries have no recreation, blend or metrics.

## Metrics

`build.py` writes `metrics.json` and `sheets/ranked-all.png`. The metrics are deterministic and use only Pillow:

- `visualDelta`: mean absolute RGB difference (0-100) between the independently fitted 256px review canvases, averaged over the three channels.
- `silhouetteMismatch`: `100 * (1 - intersection/union)` of normalized binary alpha masks. Each image is cropped at alpha > 0.35, aspect-fitted into a 254px box and thresholded at alpha > 0.35. This isolates outline/proportion differences from internal color detail.
- `stripe.interiorVisualDelta`: the visual delta restricted to the eroded overlapping silhouette, excluding the outer edge and background.
- `stripe.profileCorrelation`: Pearson correlation of the mean luminance profile along the stripe-normal axis (rows for horizontal stripes, columns for vertical stripes) inside the eroded intersection. Values near `1.0` indicate matching stripe band spacing and phase; values near `0.0` indicate uncorrelated banding; negative values indicate inverted phase.

Independent fitting and the soft alpha edge mean the numbers are diagnostic comparisons, not exact perceptual error scores. Use them to track changes consistently against the same fitted references, alongside the review sheets.

`sheets/ranked-all.png` orders the 37 matched assets by `silhouetteMismatch`, highest first, with `visualDelta` shown under each name. Each row shows reference, target, absolute RGB difference, reference silhouette, target silhouette and a silhouette overlay (white = intersection, red = reference only, cyan = target only). The same normalized 256px fitted inputs and alpha threshold as the metrics are used.

## Rebuild

Install Pillow in your Python environment, then run from the repository root.

```sh
python3 docs/artwork/comparisons/build.py
```

To review a new recreation, copy the updated canonical PNG into the matching file in `recreations/`, run the command and inspect the resulting blend and sheet. Keep the snapshot and production source in sync when committing changes.

To regenerate the complete striped references from a local copy of the Flash repository:

```sh
python3 docs/artwork/comparisons/extract_striped.py /path/to/CandyCrushSaga
```

To extract a single reference bitmap again from a local copy of the Flash files, use the source path and bitmap ID in the manifest.

```sh
 python3 docs/artwork/comparisons/extract.py /path/to/graphics_mode_all.swf 115 /tmp/red-fish.png
 python3 docs/artwork/comparisons/extract.py /path/to/CandyCrushGame.swf 45 /tmp/board-color-bomb-normal.png --frame-index 0 --frame-width 69
```

The reference repository was MysticCCS/CandyCrushSaga at commit `3519c279c64aac7dca5e80b7ad280263e2456058`. Paths in the manifest are relative to its `swf/` directory. Reference imagery belongs to its respective owners. These files are for local review and are outside the runtime sprite pipeline. Do not copy reference images into the game's shipped assets.

## Review guidance

Start with the three-column sheets, then inspect individual PNGs at native size. Focus on the outline, proportions, stripe direction, fin and tail shapes, and visible gaps. Check color and highlights separately. For striped candies, use the composite originals and the stripe metrics rather than judging from the colored-only layer. The comparison is a diagnostic aid and does not establish exact in-game appearance.
