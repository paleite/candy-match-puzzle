# Cycles candy look-development experiments

Status: historical look-development evidence. The selected geometry-first forms were later superseded by the authentic confectionery pass; the current production sources, atlas and decision record are in [`../authentic/README.md`](../authentic/README.md), [`../refinement/README.md`](../refinement/README.md) and [`../runtime-sprites.md`](../runtime-sprites.md).

> **Follow-up:** the geometry-first pass is documented in [`../refinement/README.md`](../refinement/README.md); the subsequent higher-chroma, material-differentiated and geometry-aware-stripe pass is documented in [`../authentic/README.md`](../authentic/README.md).

The experiments follow the rendering study supplied on 2026-12-26. They test camera/lighting/material/color-management hypotheses against the current 256x256 EEVEE artwork baseline; they do not recover or claim King's production settings.

## Sheets and evidence

| Sheet | What it records |
|---|---|
| [lookdev-hero.png](lookdev-hero.png) | Canonical six-family Cycles lineup, production starting materials, and caveats. |
| [baseline-vs-lookdev.png](baseline-vs-lookdev.png) | Current repository textures (EEVEE, 256x256) vs Cycles production-start closeups for each representative family. |
| [lighting-study.png](lighting-study.png) | Experiment A: key only; key + fill; key + fill + rim; environment + key. |
| [roughness-study.png](roughness-study.png) | Experiment B: hard-candy roughness 0.08 / 0.18 / 0.28 / 0.38. |
| [coat-study.png](coat-study.png) | Experiment C: hard-candy coat weight 0.00 / 0.25 / 0.50 / 1.00. |
| [subsurface-study.png](subsurface-study.png) | Experiment D: gummy-fish subsurface weight 0.00 / 0.05 / 0.15 / 0.30. |
| [color-management-study.png](color-management-study.png) | Experiment E: Standard / AgX / Khronos PBR Neutral view transforms. |
| [lookdev-experiments.json](lookdev-experiments.json) | Complete machine-readable settings, materials, light rig, shot labels and render metadata. |
| [candy_lookdev.blend](candy_lookdev.blend) | Saved Blender 5.3 lookdev scene (six-family lineup, studio rig, production-start materials). |
| [renders/](renders/) | Individual RGBA PNG renders and `metadata.json`; inspect diagnostic passes or re-render from here. |
| [geometry/geometry-reference-weight.png](geometry/geometry-reference-weight.png) | Geometry result: selected decomp-aligned forms rendered at board-sample optical weights, compared with current production coverage. |
| [geometry/green-geometry.png](geometry/green-geometry.png), [blue](geometry/blue-geometry.png), [orange](geometry/orange-geometry.png), [red](geometry/red-geometry.png), [purple](geometry/purple-geometry.png), [yellow](geometry/yellow-geometry.png) | Per-family geometry ablation sheets: current-like form plus decomp-aligned topology/proportion variants under one fixed shader and studio rig. |
| [geometry/geometry-experiments.json](geometry/geometry-experiments.json), [geometry/current-optical-weight.json](geometry/current-optical-weight.json) | Complete geometry-shot settings, selected candidates, reference-weight factors and measured current alpha coverage. |
| [turtle-candy/turtle-candy-sheet.png](turtle-candy/turtle-candy-sheet.png) | Procedural turtle candy 3D model: hero, top, three-quarter, side and shell-detail renders. |
| [turtle-candy/turtle-candy.blend](turtle-candy/turtle-candy.blend), [turtle-candy/turtle-candy.glb](turtle-candy/turtle-candy.glb) | Editable Blender scene and portable glTF binary for the turtle candy model. |
| [turtle-candy/metadata.json](turtle-candy/metadata.json), [turtle-candy/](turtle-candy/) | Model dimensions, material values, camera settings and individual 64-sample RGBA renders. |

## Scene and rig

- **Blender:** 5.3.0, Cycles CPU, transparent film, 8-bit RGBA PNG, orthographic camera.
- **Master/export intent:** the study's production preset calls for 1024x1024 masters at 128 samples, downsampled to 256x256 for runtime textures; these experiment renders use 32 samples for ablations, 48 for hero closeups, 840x360 for lineups and 420x420 for closeups so the set can be reproduced quickly.
- **Six representative families:** red hard candy (convex rounded body), blue gummy fish (metaball silhouette + eye), chocolate sphere with raised sugar sprinkle geometry, piped frosting swirl, licorice rope coil, and a beveled jelly tile.
- **Camera:** orthographic; 12.6-unit scale for the six-object lineup, 2.45-unit scale for closeups; depth of field and motion blur disabled.
- **Lighting:** area key at (-3, 4, 5), 3x2 m rectangle, 600 W; disk fill at (3, -1, 4), 4 m, 180 W; rim at (2, 3, -2), 1x3 m, 120 W; neutral gray world strength 0.15 (0.50 only in the Environment + key ablation). All values are proposed starting points tied to the study's scene scale.
- **Color management:** Khronos PBR Neutral for production-start renders; Standard and AgX rendered in Experiment E; exposure 0 EV, gamma 1.0.

## Observed readings from the rendered sheets

These are visual observations from the generated contact sheets, not numerical measurements.

### Experiment A — lighting

- **Key only** produces the strongest shape contrast but leaves lower/right surfaces and the licorice coil quite dark; the cookie-cutter sphere reads quickly, while gummy/jelly depth is harder to judge.
- **Key + fill** opens the shadow side and improves color saturation in the body without erasing the key highlight; it is a clear improvement for readability.
- **Key + fill + rim** gives the best edge separation on the chocolate sphere, licorice coil and jelly tile and keeps the highlight language crisp. It is the strongest default for the canonical rig.
- **Environment + key** softens contrast and wraps light around translucent materials, but reduces the directional molding that makes convex candy read as edible; useful as a fill alternative rather than the default.

### Experiment B — hard-candy roughness

- **0.08** gives a small, glassy highlight and reads closer to hard plastic/glass than sugar candy.
- **0.18–0.28** widens the highlight while preserving saturated body color and is the credible hard-candy range; the preset start **0.21** sits in this band.
- **0.38** spreads and dulls the specular so the candy starts reading as a softer gummy/chew rather than a hard shell.

### Experiment C — hard-candy coat

- **0.00** leaves a broad body reflection without a crisp outer shell.
- **0.25–0.50** adds a second, sharper polished-shell highlight over soft body shading; this is the most candy-like separation and supports the study's 0.25–0.45 range.
- **1.00** overwhelms the body with a mirror-like shell and risks a plastic look at sprite size.

### Experiment D — gummy fish subsurface

- **0.00** keeps hard, glassy edges and makes the fish look like a solid blue accent.
- **0.05–0.15** produces gradual luminous edge softening; **0.15** is the clearest "gummy" read while retaining the eye, fin and silhouette.
- **0.30** starts washing out form and reads milky/waxy at small sizes.

### Experiment E — color management

- **Standard** keeps the most saturated red/blue, but clips highlights abruptly on the hard candy, chocolate and frosting; frosting and reflections lose detail.
- **AgX** rolls off highlights gracefully but visibly desaturates the red, blue and chocolate, moving away from bright candy colors and flattening frosting/chocolate separation.
- **Khronos PBR Neutral** retains candy saturation with controlled highlight roll-off and keeps chocolate/sprinkle detail readable; it is the recommended view transform for sprite production experiments.

### Jelly tile caveat

The study's transmission-heavy jelly range (0.70–1.0) rendered as a dark, nearly opaque magenta tile against transparent film and the 0.15 world because no bright backdrop was transmitted through the tile. The production-start preset therefore uses a **hybrid approximation** (SSS 0.30 + transmission 0.45 + lighter base `#ff8cc6`) so the sheet can evaluate a translucent-looking RGBA tile. This is not a claim that the physical transmission approach is wrong; it is evidence that jelly needs separate composited passes (tinted body, edge reflections, highlights) or a runtime shader before production adoption.

## Current-art baseline comparison

The baseline comparison sheet shows the gap clearly:

- Existing EEVEE sprites are stylized, flat, glossy icons with bold rounded silhouettes and painted rim highlights; the Cycles lookdev starts render more physical volume and material response but are less iconographically designed (for example, the gummy fish fins and eye, and the jelly tile's edge treatment).
- Cycles gives more convincing chocolate/sprinkle depth, frosting ridge shading, licorice curvature and hard-candy highlight falloff. Those are promising material cues, but they should be combined with deliberate silhouette/icon design rather than replacing the current artwork directly.
- The baseline red candy is a jelly-bean silhouette while the lookdev hard candy is a convex disc/sphere; both are valid tests, and final asset geometry should follow the existing silhouette family if Cycles is adopted.

## Recommended next step before regenerating game assets

1. Keep this experiment scene and baseline assets as the comparison gate.
2. Adopt or revise the geometry shortlist below before committing to a material/lighting production run; current Blender meshes were unavailable, so the geometry tests are representative reconstructions of the inspected silhouettes, not recovered source meshes.
3. Re-render Experiments B–D on the accepted geometry and add composited jelly test passes plus a small-size readability sheet at 32/48/64 px.
4. Only after geometry/material/lighting choices are accepted, add a deterministic Blender production exporter that renders 1024x1024 masters at 128 samples and downsamples to the existing 256x256 runtime inventory, with before/after sheets and checksums.

## Geometry-first response: overlay against decompiled originals

Geometry was compared against the actual decompiled Candy Crush HD atlas sprites (`assets_hd/tex/candy_hd.webp` with `assets/tex/candy.xml` frame data from the local decompilation; reference crops are local-only and not committed). Decomp orientation was aligned for comparison: orange rotated 90° from the atlas's vertical ring to horizontal gameplay orientation, and red rotated -45° from its diagonal atlas pose to upright. A separate local gameplay board frame supplied the optical-weight hierarchy (65×65 board-cell sprites).

Current production silhouettes already track the decomp originals much better than the first geometry pass assumed. The initial 50% overlays against gameplay-board frames suggested over-corrections (green rounded too far, blue made squircle, orange flattened to 1.50, yellow widened) that moved away from the decomp originals. The revised shortlist below corrects that:

| Family | Decomp aspect | Current aspect | Current shape IoU | Revised aspect | Revised shape IoU | Selected geometry |
|---|---|---|---|---|---|---|
| Green | 0.90 | 1.00 | 0.954 | 0.90 | **0.960** | Tall waisted superellipsoid `barrel-6.0` (aspect 0.90, 5% waist, 46% depth) |
| Blue | 1.05 | 1.00 | 0.945 | 1.04 | **0.976** | Near-full ball `ball-seam-0.05` with raised equatorial seam |
| Orange | 1.34 | 1.94 | 0.964 | 1.34 | **0.977** | Aspect-1.35 ring `ring-1.35-0.50-ridge` (dimple + raised torus ridge) |
| Red | 0.52 | 0.63 | 0.879 | 0.56 | **0.932** | Upright 80° arc bean (fuller than current) |
| Purple | 1.07 | 1.02 | 0.889 | 1.07 | **0.947** | Fused 6-lobe balanced cluster oriented to reference lobe angles |
| Yellow | 0.80 | 0.84 | 0.960 | 0.80 | **0.973** | Baseline teardrop rescaled to aspect 0.80 |

Shape IoU is computed after independent bounding-box normalization (isolating outline shape); aspects are reported separately so non-uniform stretching is not hidden. Current optical-weight coverage remains 27.3% (orange) to 66.1% (green), preserving the same green-heavy/orange-light hierarchy measured in the gameplay board sample; the reference-weight render pass uses those board-sample targets rather than equalizing all six.

Remaining differences after revision:

- **Orange:** silhouette and central ring are much closer, but the decomp original has a deeper, more sharply lit torus-like groove; the representative ridge mesh is still softer under the fixed shader.
- **Purple:** the 6-lobe cluster matches outline and main crevices, but the original has additional small bubble nodules on the surface that a 6+1 metaball cluster does not fully reproduce.
- **Green:** waist/shoulder and aspect now match; the decomp sprite's broad cylindrical cap shading is a lighting/material difference more than silhouette.
- **Blue/Red/Yellow:** outlines and major topology now match closely; multiple-isolated-reflection and highlight placement issues remain lighting/material work.
- **Production untouched:** these are representative reconstructions; no runtime textures or imports changed. Next step is to accept the geometry shortlist, then re-run the material/lighting study and build a production exporter on these shapes (and model the orange groove/purple nodules explicitly at final mesh resolution).

**Agreement nuance:** the geometry critique is partially supported against the decomp originals. The biggest real gains are blue's ball depth + seam, orange's ring/aspect, purple's 6-lobe cluster, and red's plump upright bean; green and yellow were already close and only needed proportion/curvature refinement. Multiple isolated reflections remain a lighting/material issue, not geometry.

## Turtle candy 3D model

The user-provided reference photo of a turtle-shaped candy motivated an original procedural Blender model (`tools/blender/turtle_candy.py`):

- **White marshmallow body:** six fused lobes (head, tail, four legs) plus a central cushion, built from 13 metaball elements, fused into one mesh and normalized to 2.56 × 2.82 × 0.72 units. The underside is rounded with no clamp artifacts.
- **Lime gummy shell:** an oval dome (1.70 × 2.00 units, top at z = 1.01) nestled into the white body, using a subsurface/transmission Principled material (`#c4cb4d`, roughness 0.20, coat 0.30/0.15, SSS 0.26, transmission 0.28).
- **Tortoise scutes:** seven raised hexagonal plates (one central + six ring) generated as patches conforming to the dome, with beveled edges and narrow grooves; relief 0.030 units, hex radius 0.24, anisotropic 1.12 × 1.30 pattern.
- **Studio renders:** hero 1024×768 on procedural dark fabric, top 800×800, three-quarter 900×700, side 900×600 and shell detail 900×700 (Cycles CPU, 64 samples, orthographic cameras, Khronos PBR Neutral).
- **Deliverables:** `turtle-candy.blend`, `turtle-candy.glb`, five RGBA PNG renders, `metadata.json` and `turtle-candy-sheet.png` under `docs/artwork/lookdev/turtle-candy/`.

This is an original product-direction model built from the shape language of the reference photo; the reference image and decompiled sprites are not committed. The scutes use raised surface plates over a smooth dome (not boolean-carved grooves).

### Turtle blocker board sprites

The model is baked into runtime board assets through `turtle_candy.py --board-sprites`:

- **`blocker-turtle-2.png`** (256×256 master, 128×128 standard derivative): intact turtle shell, shown while a turtle blocker has 2 frosting layers.
- **`blocker-turtle-1.png`** (256×256 master, 128×128 standard derivative): cracked shell (raised dark crack ribbons over the lime dome), shown while the blocker has 1 layer.
- Top-down orthographic sprite camera: `ortho_scale 3.25`, transparent film, 64 Cycles samples, Khronos PBR Neutral; alpha bounding box 204×224 px with transparent corners, matching the ~56 px in-cell sprite footprint of the existing board art.
- Registered in `src/assets/manifest.ts` and resolved by `src/assets/pixi-art.ts`; `CellLayerArt` selects the intact or cracked texture from the remaining layer count. The raw `.glb` is not loaded at runtime.
- **Level 3 test placement:** campaign level `level-3` marks the four 2-layer frosting cells in row 4 (`00111100`) as turtle blockers. They reuse existing frosting mechanics: adjacent matches or specials remove one layer (cracked → cleared), the cells block transport/spawning while present, and their layers count in the existing “Frosting layers” objective.

## Reproduce

```bash
# Render all 26 shots (about 35 s on the test Apple-silicon CPU):
blender -b --python tools/blender/lookdev_experiments.py -- \
  --out docs/artwork/lookdev/renders --samples 32 --hero-samples 48

# Save the scene without rendering:
blender -b --python tools/blender/lookdev_experiments.py -- \
  --out /tmp/candy-lookdev --metadata-only --save-blend docs/artwork/lookdev/candy_lookdev.blend

# Compose the labeled contact sheets and copy metadata JSON:
python3 tools/blender/build_lookdev_sheets.py \
  --renders docs/artwork/lookdev/renders --out docs/artwork/lookdev

# Geometry-first variants, reference-weight six-family candidates and sheets:
blender -b --python tools/blender/lookdev_geometry.py -- \
  --out docs/artwork/lookdev/geometry/renders --samples 32
python3 tools/blender/build_geometry_sheets.py \
  --renders docs/artwork/lookdev/geometry/renders --out docs/artwork/lookdev/geometry

# Procedural turtle candy model, renders, .blend/.glb and contact sheet:
blender -b --python tools/blender/turtle_candy.py -- \
  --out docs/artwork/lookdev/turtle-candy --samples 64
python3 tools/blender/build_turtle_sheet.py --dir docs/artwork/lookdev/turtle-candy

# Turtle blocker board sprites (256 master + 128 standard derivatives):
blender -b --python tools/blender/turtle_candy.py -- \
  --board-sprites --samples 64
```

The `.blend` is generated from `tools/blender/lookdev_experiments.py`; edit the script rather than only the binary so the scene stays reproducible.

## Limits

- The study's and these experiments' lighting/material values are proposed starting points; no King lighting coordinates, light count or shader values were recovered.
- Decompiled Candy Crush reference sprites were used only as local geometry overlays for measurement; those reference crops and overlay sheets are excluded from the repository and are not shipped assets.
- Cycles physical transmission is not equivalent to PixiJS alpha sprites; the jelly caveat is unresolved for production.
- No runtime game code consumes the lookdev renders or geometry sheets; the turtle board sprites are the only lookdev exports used by the game, through the normal PNG asset manifest. The `.blend`, `.glb`, geometry sheets and studio renders remain lookdev evidence.
- The experiment geometry is deliberately simple representative lookdev geometry, not final production asset geometry.
- The geometry-first study reconstructs silhouettes from decompiled sprite proportions and surface features; the actual source Blender meshes were not in the repository, so exact topology could not be compared or reused.
- The turtle candy model is an original reconstruction from a user-provided candy photo; it is not a recovered source mesh. Its gummy shell uses a hybrid SSS + transmission approximation under Cycles, and its scutes are raised plates over a smooth dome rather than carved geometry. The shipped runtime form is the baked 2D blocker sprite, not the live 3D model.
