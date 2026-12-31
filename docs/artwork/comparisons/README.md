# Candy and booster artwork comparisons

This folder contains full-color PNGs for comparing the game's artwork with reference artwork. It is intended for visual review and geometry improvements.

## Files

- `originals/` contains extracted Flash bitmap layers at their original dimensions.
- `recreations/` contains snapshots of the canonical PNGs from `docs/artwork/source/`.
- `blends/` contains a full-color absolute difference image for each matched pair.
- `sheets/` contains three-column review sheets with the original, difference and recreation.
- `manifest.json` records each pair, the SWF path, bitmap ID and SHA-256 of the source SWF.
- `build.py` regenerates the blends and sheets. `extract.py` extracts supported bitmap tags from a local SWF.

## How the blends were made

The original and recreation are opened as RGBA. Each is cropped to the bounding box of alpha values of at least 32, resized to fit a 232-pixel square and centered on a 256-pixel canvas with a dark neutral background. Aspect ratio is preserved. The blend uses Pillow's `ImageChops.difference`, which computes the absolute difference in each RGB channel. Identical pixels are black. Bright pixels indicate differing color or coverage.

The sheets use the same fitted inputs. Independent scaling makes shape comparisons easier but hides differences in absolute size. Use the untouched PNGs to assess native proportions and padding. No automatic rotation or registration is applied. Differences in pose, shadow, lighting and color all appear in the blend.

Some Flash stripe bitmaps contain the colored stripe layer with transparent gaps. The engine can draw additional layers at runtime. Wrapped reference bitmaps are wrapped presentations. Compare these with the full recreation while accounting for the difference in presentation. Booster references come from the shop artwork, which can include outlines absent from board artwork. Reference-only entries have no recreation or blend.

## Rebuild

Install Pillow in your Python environment, then run from the repository root.

```sh
python3 docs/artwork/comparisons/build.py
```

To review a new recreation, copy the updated canonical PNG into the matching file in `recreations/`, run the command and inspect the resulting blend and sheet. Keep the snapshot and production source in sync when committing changes.

To extract a reference bitmap again from a local copy of the Flash files, use the source path and bitmap ID in the manifest.

```sh
python3 docs/artwork/comparisons/extract.py /path/to/graphics_mode_all.swf 115 /tmp/red-fish.png
```

The reference repository was MysticCCS/CandyCrushSaga at commit `3519c279c64aac7dca5e80b7ad280263e2456058`. Paths in the manifest are relative to its `swf/` directory. Reference imagery belongs to its respective owners. These files are for local review and are outside the runtime sprite pipeline. Do not copy reference images into the game's shipped assets.

## Review guidance

Start with the three-column sheets, then inspect individual PNGs at native size. Focus on the outline, proportions, stripe direction, fin and tail shapes, and visible gaps. Check color and highlights separately. The comparison is a diagnostic aid and does not establish exact in-game appearance.
