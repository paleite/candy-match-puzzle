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
2. Choose a final hero geometry per candy family (clay/icon silhouette pass) and re-render Experiments B–D on those exact shapes.
3. Add composited jelly test passes and a small-size readability sheet at 32/48/64 px.
4. Only after material/lighting choices are accepted, add a deterministic Blender production exporter that renders 1024x1024 masters at 128 samples and downsamples to the existing 256x256 runtime inventory, with before/after sheets and checksums.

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
```

The `.blend` is generated from `tools/blender/lookdev_experiments.py`; edit the script rather than only the binary so the scene stays reproducible.

## Limits

- The study's and these experiments' lighting/material values are proposed starting points; no King lighting coordinates, light count or shader values were recovered.
- Cycles physical transmission is not equivalent to PixiJS alpha sprites; the jelly caveat is unresolved for production.
- No runtime game code consumes these renders; the shipped artwork and asset manifest are unchanged.
- The experiment geometry is deliberately simple representative lookdev geometry, not final production asset geometry.
