# Victory reward star exploration — organic smiling jelly wave

Status: **exploratory / awaiting visual approval**. Production assets
(`docs/artwork/source/ui-star-*.png`, the UI atlas, `VictoryAward.tsx`, CSS and
scoring) have not been changed.

## Reference limitation

The attached smiling yellow jelly star reference image was not available in
the working session (no image attachment was found in the session blobs or
transcripts). Geometry and material parameters below follow the written brief:
organic inflated golden-yellow gummy star, five plump rounded lobes, central
body fullness, subtle molded smiling eyes and mouth, restrained asymmetry,
soft translucent material and loose surface-tension curvature. If the
reference becomes available, re-compare JVS-01/JVS-03/JVS-05/JVS-06 and adjust
before selection. This limitation is also recorded in
`renders/metadata.json` (`referenceNote`).

## Round 2 candidates (JVS-01…JVS-08)

All candidates share the existing `tools/blender/authentic_art.py` camera,
lighting rig (`LIGHT_RIG`), color management (Khronos PBR Neutral, exposure
-0.40), white background and 512px/48-sample exploration render settings.
They use no beveled extrusion; the star is a closed, smooth-shaded inflated
surface built from an organic rounded five-arm outline, a radial height
profile with gaussian central body inflation and arm surface swell, then
voxel-remeshed/smoothed (voxel `0.030`, 4 smooth iterations) so the finished
mesh has continuous curvature and clean manifold topology.

| ID | Study | Key parameters |
| --- | --- | --- |
| JVS-01 | Reference faithful | inner 0.43, arm fullness 0.10, tip 0.24, valley 0.26, central 0.12, thickness 0.42, asym 0.06 |
| JVS-02 | Pronounced arm fullness | inner 0.44, arm fullness 0.18, tip 0.28, valley 0.22, central 0.12, arm bulge 0.16 |
| JVS-03 | Deep soft valleys | inner 0.37, arm fullness 0.12, tip 0.24, valley 0.34, central 0.12 |
| JVS-04 | Central swell | inner 0.44, central 0.38, thickness 0.44, arm bulge 0.10 |
| JVS-05 | Organic asymmetry | asym 0.30, central 0.14; deterministic arm length/angle and valley offsets |
| JVS-06 | Soft translucent | roughness 0.24, SSS 0.28, transmission 0.20, coat 0.03, coat roughness 0.30, specular 0.25 |
| JVS-07 | Chubby jelly | inner 0.46, arm fullness 0.16, central 0.20, thickness 0.45, softer material |
| JVS-08 | Soft deep plush | inner 0.41, valley 0.30, central 0.22, thickness 0.47, front/back 0.60/0.40, softer material |

Full parameter objects, material overrides, mesh topology stats and render
settings are in `renders/metadata.json`. Candidate IDs and parameters are
stable for this exploration round.

### Shared parameters

- Orientation (Blender, before CSS): `x=-5°`, `y=4°`, `z=0°` (nearly upright;
  Z composition rotation stays in CSS per PR #16).
- Front/back inflation `0.58 / 0.42`; central radius `0.55`; arm surface
  bulge `0.12`; face depth `0.045`.
- Filled material: `#FFD21A`, roughness `0.17`, SSS `0.20`, transmission
  `0.12`, coat `0.08`, coat roughness `0.21`, specular `0.32`, IOR `1.47`,
  orange-warm SSS radius `[1.0, 0.45, 0.08]`, scale `0.22`, micro-bump
  `0.002 / 44`. Deviations from the shared `PALETTE`/`MATERIALS`: additions
  are the controlled jelly roughness/SSS/transmission/coat values and warm SSS
  radius tuned for the gummy brief; lighting, camera, color management and
  background are unchanged.
- Empty material: `#CBBBD9`, roughness `0.26`, coat `0.10`, coat roughness
  `0.13`, no SSS/transmission, specular `0.35`, IOR `1.45`, bump
  `0.003 / 55`.
- Smiling face: low-relief molded orange-gold geometry in the same dielectric
  material family (`#F5A21A`, kind `orange`, roughness `0.12`, SSS `0.06`,
  transmission `0.03`): two ellipsoid eyes at `x ±0.175, z 0.145`
  (radii 0.058 / 0.072) and a curved tube smile of width 0.35 centered around
  `z -0.085`. No black pupils, painted textures or separate cartoon material.
  Empty-smile uses muted `#B7A5C8`.

## States and parity

Four states are rendered for every candidate:

- `filled-smile` — filled golden candy with molded face.
- `filled-faceless` — identical body, face objects omitted.
- `empty-faceless` — unearned lavender body, face objects omitted.
- `empty-smile` — unearned lavender body with muted face (state exploration
  only; default reveal pairing uses `empty-faceless`).

The base star mesh and transform are identical across all four states; facial
objects are added inside the silhouette and never alter the star pivot, framing
or material state. `renders/sheet-metadata.json` records pixel bbox/center
parity for `filled-faceless` vs `empty-faceless` and `filled-smile` vs
`empty-faceless` (all **true** at 256px), and all meshes report zero
non-manifold edges and zero degenerate faces. No activation glow, sparkle,
burst or animation frame is baked into any static sprite.

## PR #16 composition preserved

The composition sheets reuse `src/ui/victory-star-layout.ts` values:
reference `360 × 205`, centers `(66,133)`, `(173,103)`, `(280,73)`, scales
`0.78 / 1.08 / 1.38`, Z rotations `-30° / +19.5° / -13.5°`, base star
`94` units. Earned slots are filled smiling; unearned slots are faceless
empty, supporting the optional smile-reveal-on-activation direction.

Actual in-game display widths:

- 390×540 viewport (`226.8px` composition): **46.19 / 63.96 / 81.72 px**
- desktop (`360px` composition): **73.32 / 101.52 / 129.72 px**

See `actual-sizes.png` for 1:1 filled-smile, filled-faceless and
empty-faceless comparisons.

## Review sheets

- `candidate-contact-sheet.png` — all 8 smiling candidates with main
  parameters.
- `state-comparison.png` — all 8 candidates × 4 states.
- `filled-empty-comparison.png` — filled smiling vs unearned faceless, plus
  current production baseline.
- `smiling-vs-faceless.png` — face on/off with the same body.
- `candidates-with-candies-boosters.png` — 112px runtime-size comparison
  against existing candy, booster and UI artwork.
- `ascending-composition-all-candidates.png` — PR #16 three-star composition
  for every candidate at 1/2/3 earned stars.
- `ascending-composition-shortlist.png` — composition shortlist JVS-01,
  JVS-03, JVS-05, JVS-06.
- `actual-sizes.png` — actual 46/64/82px runtime widths.
- `masters/` — 512px alpha masters; `candidates/` — 256px candidate sprites;
  `renders/metadata.json` — generator/render metadata; `renders/sheet-metadata.json`
  — sprite bbox, center and parity checks.

## Reproducing

```sh
blender -b --python tools/blender/victory_stars.py -- \
  --out docs/artwork/victory-stars --stage explore \
  --samples 48 --resolution 512
python3 tools/build_victory_star_sheets.py
```

The previous round (VS-01…VS-08) remains in git history (`646df35`) and is not
part of the current review set.

## Verification

- `python3 -m py_compile tools/blender/victory_stars.py`
- `python3 -m py_compile tools/build_victory_star_sheets.py`
- All 32 shots rendered (8 candidates × 4 states); mesh stats checked:
  0 non-manifold edges, 0 degenerate faces; faceless body stats identical
  between filled and empty; bbox/center parity true for all candidates.
- Actual display size calculations match PR #16 layout (46.19/63.96/81.72 px
  narrow, 73.32/101.52/129.72 px desktop).
- No runtime TypeScript/CSS/asset changes; no production files replaced.

## Integration plan (only after visual approval)

1. Select a candidate and decide whether unearned starts faceless or smiling.
2. Promote selected state sprites through the existing sprite/atlas pipeline
   and wire the chosen state mapping in `VictoryAward.tsx` / `victory-star-layout.ts`.
3. Add or keep victory-specific IDs where shared `ui-star-filled` /
   `ui-star-empty` are also used by HUD/map `StarRating`; verify HUD/map
   screens before replacing shared files.
4. Preserve activation glow, burst/sparkle, reduced-motion and score
   presentation behavior; never bake those effects into the star sprites.
5. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` and real
   victory-screen browser verification before merge.
