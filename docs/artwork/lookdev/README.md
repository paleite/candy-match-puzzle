# Cycles candy look-development experiments

Status: experimental evidence for selecting a future artwork pipeline. These renders are **not** wired into the game, and all existing production textures under `public/assets/images/` remain untouched.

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
 | [geometry/geometry-normalized-six.png](geometry/geometry-normalized-six.png) | Geometry-first result: selected revised forms normalized to ~38% optical coverage, compared with current production coverage. |
 | [geometry/green-geometry.png](geometry/green-geometry.png), [blue](geometry/blue-geometry.png), [orange](geometry/orange-geometry.png), [red](geometry/red-geometry.png), [purple](geometry/purple-geometry.png), [yellow](geometry/yellow-geometry.png) | Per-family geometry ablation sheets: current-like form plus proposed topology/proportion variants under one fixed shader and studio rig. |
 | [geometry/geometry-experiments.json](geometry/geometry-experiments.json), [geometry/current-optical-weight.json](geometry/current-optical-weight.json) | Complete geometry-shot settings, selected candidates, normalization factors and measured current alpha coverage. |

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

## Geometry-first response (2026-12-26 follow-up)

The follow-up critique that geometry needs investigation before lighting/material settings is relevant and largely supported by the actual six production textures. Measured from their alpha bounds:

| Family | Current bbox | Aspect | Alpha coverage | Diagnosis |
|---|---|---|---|---|
| Green | 212×212 | 1.00 | **66.1%** | Round-square app-icon silhouette; straight sides and broad face read as a beveled cube. |
| Blue | 212×212 | 1.00 | **53.4%** | Very circular and thin; central surface is uniform and reflections concentrate at the rim. |
| Orange | 212×108 | 1.96 | **27.3%** | ~2:1 width/height feels like a flattened lentil/flying saucer. |
| Red | 132×212 | 0.62 | **32.5%** | Kidney bend is deep enough to read as a chili/crescent. |
| Purple | 212×206 | 1.03 | **49.7%** | Flower outline exists, but lobes merge and valleys are weak. |
| Yellow | 178×212 | 0.84 | **43.1%** | Strongest balanced form; geometry is mostly good, reflections are the bigger issue. |

`tools/blender/lookdev_geometry.py` holds the Cycles studio rig, fixed hard-candy shader parameters (roughness 0.21, coat 0.35/0.13, SSS 0.05, transmission 0.03), camera and base hue per family constant while only silhouette/topology changes. The selected shortlist:

- **Green:** superellipsoid exponent **3.4** with 48% depth instead of a rounded cube; exponent 3.0 is slightly rounder, 4.0 starts to square off again. The 3.4 form gives continuous pillow curvature and a clear glossy body highlight.
- **Blue:** organic superellipse **2.35** with 53% depth and `elev_power 0.78`; the shallow circular disc (current-like) looks flat, while cushion 2.65 starts reading as a rounded square. The organic 2.35 form adds visible thickness and breaks the perfectly circular outline without becoming a button.
- **Orange:** aspect **1.50** (width held at 1.90 units, height raised) adds visual weight while keeping a lozenge identity; aspect 1.35 starts reading as a generic egg/jelly bean.
- **Red:** **90° arc** kidney is fuller and still clearly a bean; 115° is too crescent-like and 45° loses the kidney character.
- **Purple:** lobe amplitude **0.12** defines rounded flower valleys while staying confectionery; 0.20/0.28 become starfish-like and overly sharp.
- **Yellow:** **plumper teardrop** is a small improvement; geometry was already strong, so lighting/material work (fewer isolated reflections) matters more here.

**Optical-weight normalization:** all six selected forms were scaled to ~38% projected pixel coverage (red is 37.3% due to the camera margin; the rest are 37.9–38.1%). Current coverage ranges from 27.3% (orange) to 66.1% (green) — a 2.4× visual-mass disparity despite similar maximum dimensions. The normalized lineup with target 38% avoids clipping while balancing cell presence. This is a lookdev decision only; production textures are unchanged.

**Agreement nuance:** the geometry critique is directionally right, especially for green and blue. The combined geometry+lighting evidence also supports the follow-up claim that multiple isolated reflections (red/orange/yellow) are a lighting/material issue rather than geometry: the geometry-only sheet uses the fixed three-light rig, and lighting is the next variable after the geometry shortlist is accepted.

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

# Geometry-first variants, normalized six-family candidates and sheets:
blender -b --python tools/blender/lookdev_geometry.py -- \
  --out docs/artwork/lookdev/geometry/renders --samples 32
python3 tools/blender/build_geometry_sheets.py \
  --renders docs/artwork/lookdev/geometry/renders --out docs/artwork/lookdev/geometry
```

The `.blend` is generated from `tools/blender/lookdev_experiments.py`; edit the script rather than only the binary so the scene stays reproducible.

## Limits

- The study's and these experiments' lighting/material values are proposed starting points; no King lighting coordinates, light count or shader values were recovered.
- Cycles physical transmission is not equivalent to PixiJS alpha sprites; the jelly caveat is unresolved for production.
- No runtime game code consumes these renders; the shipped artwork and asset manifest are unchanged.
 - The experiment geometry is deliberately simple representative lookdev geometry, not final production asset geometry.
 - The geometry-first study reconstructs silhouettes from the inspected textures; the actual source Blender meshes were not in the repository, so exact topology could not be compared or reused.
