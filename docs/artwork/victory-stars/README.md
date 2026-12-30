# Victory reward star design exploration

**Status: exploratory — awaiting visual review. Production `ui-star-*` assets, sprite atlases, CSS, scoring and `VictoryAward` are unchanged.**

This pass replaces the flat extruded-bevel star in `docs/artwork/source/ui-star-{filled,empty}.png` with a proposal for an inflated, glossy candy star generated procedurally in Blender. Eight candidates (`VS-01`…`VS-08`) are rendered under one shared material, lighting rig, camera and orientation so their geometry can be compared directly.

## Art direction reuse

The generator reuses the established authentic-confectionery pipeline rather than approximating it:

| Mechanic | Reused source | Notes |
|---|---|---|
| Yellow candy material | `authentic_art.PALETTE['yellow']` (`#FFE000`) + `MATERIALS['yellow']` via `make_confection_material` | Same dielectric hard-boiled sugar as the yellow board/candy artwork: roughness 0.095, IOR 1.53, coat 0.22/0.040, SSS 0.08, transmission 0.05, bump 0.003/50
| Empty material | Same `make_confection_material` function with muted UI lavender `#CBBBD9` | Roughness 0.26, coat 0.10/0.10, SSS 0, transmission 0, bump 0.004/55; same lighting and geometry |
| Lighting | `authentic_art.LIGHT_RIG` (key 850 W, strip 220 W, fill 35 W, rim 85 W) | Shared rig and light positions |
| Render / color | `authentic_art.setup_scene` + `reset_render` | Cycles CPU, transparent film, **Khronos PBR Neutral**, exposure **−0.40**, world 0.035 |
| Camera | Orthographic `CAM_Main` at `(0, −10, 0)`, fixed ortho scale 2.24 | Same framing for every candidate and both states; pivot by centred projected bounds |
| Mesh construction | `artlib._puffed_surface` / `_finish_mesh` | Single closed front/back inflated surface with shared boundary ring; smooth shading |
| Downsampling / atlas stage | `tools/build_sprites.py` `resize_premultiplied` | 512px exploration masters alpha-aware Lanczos downsampled to 256px candidate sprites |

All candidates use the same subtle baked three-dimensional orientation: **X −6°, Y 10°, Z 0°**. Z rotation remains strictly in CSS (PR #16 composition), so the same rotation is never applied twice. The filled surface starts from the yellow candy material with no metallic component, no emission and no baked glow/sparkle.

### Geometry parameterisation

The star boundary starts as a regular ten-corner star polygon and is rounded with variable Chaikin corner cutting:

- `outer_radius`, `inner_radius`: star polygon radii (outer fixed at 1.0 in this pass).
- `outer_tip_roundness`, `inner_corner_roundness`: first-pass corner-cut fractions for outer tips and inner valleys (higher = rounder).
- `arm_fullness`: smooth radial swell (`sin²(π·phase)`) between corners, making arms fuller without ripples.
- `thickness`: total maximum front-to-back depth.
- `front_inflation`, `back_inflation`: front/back shares of thickness (must sum to 1).
- `front_exponent`, `back_exponent`: dome profile exponents for the puffed front/back surfaces.
- `arm_surface_bulge`: additional front-face swell over the arms, faded to zero at the centre pole to avoid pinching.
- `orientation`: baked X/Y/Z Euler degrees.

Exact values are recorded in [`renders/metadata.json`](renders/metadata.json).

## Candidate parameter table

| ID | Label | inner_radius | arm_fullness | tip_roundness | corner_roundness | thickness | front/back | arm_bulge | Notes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| VS-01 | Plump classic | 0.43 | 0.10 | 0.24 | 0.18 | 0.36 | 0.57/0.43 | 0.10 | Balanced inflated silhouette, strong small-size readability |
| VS-02 | Balloon gummy | 0.47 | 0.16 | 0.32 | 0.24 | 0.42 | 0.57/0.43 | 0.16 | Maximum swell; reads most “under pressure”, inner notches soften at 46 px |
| VS-03 | Crisp gummy | 0.39 | 0.08 | 0.16 | 0.12 | 0.33 | 0.57/0.43 | 0.08 | Clearest star points; slimmest and least inflated |
| VS-04 | Soft pillow | 0.45 | 0.09 | 0.30 | 0.24 | 0.40 | 0.57/0.43 | 0.10 | Broad rounded body, soft corners, less pointed silhouette |
| VS-05 | Chubby swell | 0.49 | 0.12 | 0.28 | 0.20 | 0.38 | 0.57/0.43 | 0.14 | Fattest central body; most blob-like of the set |
| VS-06 | Deep puff | 0.42 | 0.10 | 0.22 | 0.16 | 0.50 | 0.60/0.40 | 0.12 | Substantial depth and rounded rim; strongest 3D thickness |
| VS-07 | Juicy candy | 0.44 | 0.12 | 0.26 | 0.20 | 0.44 | 0.59/0.41 | 0.15 | Balanced depth + softness; generous highlights |
| VS-08 | Sculpted | 0.46 | 0.14 | 0.22 | 0.16 | 0.38 | 0.62/0.38 | 0.18 | Warmest front swell/arm bulge; close in silhouette to VS-01/06 |

All candidates use `orientation x/y/z = −6°/10°/0°`, `front_exponent 0.56`, `back_exponent 0.62`.

## Review sheets

- [Candidate contact sheet](candidate-contact-sheet.png) — all eight filled candidates at consistent material/lighting/camera with parameter captions.
- [Candidates alongside existing candies and boosters](candidates-with-candies-boosters.png) — same 112 px display size as existing artwork and current stars.
- [Filled / empty parity](filled-empty-comparison.png) — pairs side by side plus the current production baseline.
- [Ascending composition — all eight candidates](ascending-composition-all-candidates.png) — 1, 2 and 3 earned stars using the merged PR #16 layout.
- [Ascending composition — shortlist](ascending-composition-shortlist.png) — native 360 × 205 reference-scale panels for VS-01, VS-06, VS-07, VS-08.
- [Actual in-game display sizes](actual-sizes.png) — 1:1 pixel sizes at a 390 × 540 viewport (filled and empty).

![Candidate contact sheet](candidate-contact-sheet.png)

![Candidates alongside existing artwork](candidates-with-candies-boosters.png)

![Filled and empty comparison](filled-empty-comparison.png)

![Shortlist ascending composition](ascending-composition-shortlist.png)

![Actual display sizes](actual-sizes.png)

## PR #16 composition preserved

The composition implementation in `src/ui/victory-star-layout.ts` is unchanged and the review panels evaluate the same reference mapping:

| Slot | Scale | Z rotation | Reference centre |
|---|---:|---:|---|
| First | 0.78 | −30° | (66, 133) |
| Second | 1.08 | +19.5° | (173, 103) |
| Third | 1.38 | −13.5° | (280, 73) |

Reference panel: 360 × 205, base sprite 94 units. The third star remains the largest, highest and last to activate. All three slots use the same asset family and the same geometry/material pair; only the CSS layout scale/rotation differs. The static sprites contain no activation animation, glow or sparkle.

At the 390 × 540 viewport the `.victory-stars` width resolves to 226.8 px, giving star display widths of **46.19 / 63.96 / 81.72 px**. At a desktop panel with 360 px composition width they are **73.32 / 101.52 / 129.72 px**. `actual-sizes.png` renders the narrow-viewport sizes at 1:1.

## Verification so far (exploration)

- Mesh checks from `renders/metadata.json`: every candidate and state has **34,322 vertices / 34,560 faces, 0 non-manifold edges and 0 degenerate faces**; signed volume ranges from 0.3185 (VS-03) to 0.6370 (VS-02), with filled/empty mesh statistics identical per candidate.
- Filled and empty sprites share the exact same geometry, orientation and camera; alpha bounding boxes match pixel-for-pixel for all eight candidates (`renders/sheet-metadata.json`).
- 256 px candidate sprites have ~84 % alpha-bounding-box framing (`bbox ~ [20,20,236,236]`) and a centred visual pivot; transparent padding is intact.
- Production assets, atlases, source manifest and runtime CSS/TS are untouched by this exploration. No project checks were needed because no runtime code changed.

## Reproduce

```sh
# Render eight candidates × filled/empty exploration masters + metadata
blender -b --python tools/blender/victory_stars.py -- \
  --out docs/artwork/victory-stars --stage explore \
  --samples 48 --resolution 512

# Alpha-aware 256px candidates + all review sheets
python3 tools/build_victory_star_sheets.py
```

Optional subset: `--only VS-01,VS-06 --states filled --samples 32 --resolution 384`.

## Integration plan after visual approval (not executed)

- Render the chosen candidate at 1024 px with final quality, downsample to canonical 256 px sources and integrate through the existing atlas pipeline.
- **Shared identifier check:** `ui-star-filled` and `ui-star-empty` are also used by `StarRating` in the HUD (`GameHud.tsx`) and campaign map nodes (`Overworld.tsx`). Replacing those shared identifiers would change compact HUD/map stars too. Prefer introducing victory-specific identifiers (e.g. `ui-victory-star-filled` / `ui-victory-star-empty`) and updating `VictoryAward` only, or explicitly review/accept the compact HUD/map impact before replacing the shared assets.
- Preserve scoring, earned-star order, activation timing, reduced-motion behavior, CSS Z composition and the wrapper/sprite transform separation.
- Verify 1/2/3-star renders at narrow/short mobile and desktop sizes, actual browser screenshots, overshoot clipping, HUD/map surfaces, then run `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm build`.

## Known limitations / open decisions

- Candidate selection is pending; VS-01, VS-06, VS-07 and VS-08 are the strongest balanced directions in this pass, while VS-02/04/05 intentionally explore the chubbier extreme for comparison.
- The exploration masters are 512 px / 48 samples; final production masters should be rendered at 1024 px with higher samples after selection.
- Star IDs are currently shared between the victory award, HUD and campaign map; separate victory identifiers are recommended before touching production assets.
- Only the yellow palette is used for the filled state; other reward colors are out of scope.
