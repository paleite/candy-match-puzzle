# Authentic confectionery artwork pass

Second refinement pass over the original Blender-generated candy artwork. The
previous pass lives in `docs/artwork/refinement/` and remains the comparison
baseline; its outputs and the canonical source PNGs are preserved in git history
and under `docs/artwork/source/`.

This pass addresses the 31 runtime candy assets: 6 regular, 6 horizontal, 6
vertical, 6 wrapped, 6 fish and 1 Color Bomb. It does not copy any reference
image, tile map or generated King asset. The local reference crops under
`/private/tmp/` are used only for local-only comparison sheets and measurements.

## Pipeline

| Path | Role |
|---|---|
| `tools/blender/authentic_art.py` | Parametric geometry, geometry-aware stripe attributes, differentiated dielectric materials, studio rig and special constructions |
| `tools/blender/render_candy_authentic.py` | Renders 1024px masters, 31 candidate sources, experiments, diagnostics and `renders/metadata.json` |
| `tools/blender/build_authentic_sheets.py` | Alpha-aware 256px downsampling, perceptual metrics, comparison/readability/board/experiment/diagnostic sheets |
| `docs/artwork/refinement/` | Previous pass baseline; not overwritten by this pass |

### Reproduce

```sh
blender -b --python tools/blender/render_candy_authentic.py -- \
  --out docs/artwork/authentic --stage all \
  --master-samples 48 --special-samples 32 --experiment-samples 16

python3 tools/blender/build_authentic_sheets.py \
  --out docs/artwork/authentic \
  --reference-dir /private/tmp/candy-ref-check/atlas_refs \
  --reference-out /private/tmp/authentic-reference-comparison
```

The reference arguments are optional; without them no reference crops are read.

## Rendering configuration

- Blender 5.3.0, Cycles CPU, transparent film, orthographic production camera.
- Master: 1024×1024 16-bit RGBA PNG, 48 samples regular/striped, 32 samples specials.
- Experimental comparisons: 512×512 8-bit RGBA PNG, 16 samples.
- Color management: **Khronos PBR Neutral**, exposure **-0.40** (see color-management study).
- Environment: neutral grey, strength **0.035**.

### Lighting rig

| Light | Type | Size | Energy | Position |
|---|---|---:|---:|---|
| Key | Rectangle | 2.6 × 1.5 | 850 W | (-3.4, -5.0, 4.0) |
| Strip | Rectangle | 3.6 × 0.42 | 220 W | (2.6, -3.8, 2.8) |
| Fill | Disk | 4.2 | 35 W | (3.0, -4.2, -1.6) |
| Rim | Rectangle | 0.9 × 2.4 | 85 W | (2.0, 2.2, 3.4) |

The selected key-to-fill ratio is 850:35 (24:1) with a narrow horizontal strip
for deliberate elongated reflections. The baseline pass used 680/145/55 W with
a larger key and world 0.15, which produced softer, flatter illumination.

## Geometry

All regular shapes are original parametric meshes. Parameters are recorded in
`renders/metadata.json` under `geometryParams`.

### Red — kidney-shaped jelly bean
- Swept centerline with longitudinal curvature, asymmetric ends and a stronger
  bend (`bend` 0.42) so the inner silhouette is concave rather than an oval.
- Selected: length 1.78, half-width 0.66, half-thickness 0.45, bend 0.42,
  rotation -40°, taper asymmetry 0.11, end bulge 0.05.

### Blue — ridged candy sphere
- Revolved body with a fuller upper dome (`upper_dome_swell` 0.075) and a
  rounded circumferential flange (`flange_protrusion` 0.074,
  `flange_width` 0.150) plus shoulder transitions (`shoulder_relief` 0.016).
- The flange is a projecting molded feature, not a zero-width parting line.
- Circumferential tangent field is generated from object-space X/Y and used by
  the anisotropic Principled socket.
- Selected: body radius 0.985, half-height 1.00, inclination 12°.

### Green — waisted gum pillow
- Superellipse planform with concave lateral edges, flared corners, a fuller
  front surface and shallow molded upper/lower lips.
- Selected: width 2.08, height 2.00, waist depth 0.14, front inflation 0.60,
  superellipse exponent 3.15, lip relief 0.032 at |z| 0.62.

### Orange — oval molded lozenge
- Vertical oval with a concentric perimeter ridge, annular recessed channel and
  a convex central boss integrated into the same height field.
- Selected: width/height 0.75, boss relief 0.040, ridge relief 0.060,
  groove depth 0.050, front profile exponent 0.54.

### Yellow — teardrop-shaped lemon drop
- Tear planform with a fuller central dome and a much subtler integrated rim
  (perimeter relief 0.014, groove depth 0.010) instead of a flat face framed by
  a prominent border.
- Selected: width/height 0.80, taper 0.39, boss relief 0.036.

### Purple — seven-lobe gummy cluster
- Six peripheral lobes plus one center lobe, unioned and voxel-remeshed
  (voxel 0.026, 2 smoothing passes) into one continuous molded surface.
- Selected: ring radius 0.545, lobe radius 0.545, center radius 0.64,
  aspect 1.015, depth ratio 0.86.

## Materials

Every material is dielectric (`Metallic = 0`). Transmission and subsurface
scattering are configured independently and are not used interchangeably.
Exact selected values are in `renders/metadata.json` under `materials`.

| Family | Physical direction | Selected mechanisms |
|---|---|---|
| Red | Polished sugar-coated jelly bean | Roughness 0.11, coat 0.22/0.04, SSS 0.01, transmission 0 |
| Blue | Polished molded hard sugar | Roughness 0.12, coat 0.18/0.05, circumferential anisotropy 0.60, SSS 0 |
| Green | Glossy sugar-coated gum | Roughness 0.15, coat 0.26/0.05, SSS 0.03, transmission 0.01 |
| Orange | Translucent hard-boiled sugar | Roughness 0.10, coat 0.20/0.04, SSS 0.04, transmission 0.02, IOR 1.53 |
| Yellow | Translucent hard-boiled sugar | Roughness 0.095, coat 0.22/0.04, SSS 0.08, transmission 0.05, IOR 1.53 |
| Purple | Translucent gummy | Roughness 0.17, coat 0.20/0.06, SSS 0.08, transmission 0.03 |
| Fish | Translucent molded gummy | Roughness 0.155, coat 0.20/0.06, SSS 0.12, transmission 0.06 |
| Wrap | Colored packaging film | Roughness 0.075, coat 0.82/0.025, transmission 0.12, IOR 1.44 |
| Chocolate | Chocolate substrate | Roughness 0.235, coat 0.24/0.09, SSS 0.02, no metallic |
| Pearl | Sugar dragee | Roughness 0.095, coat 0.62/0.022, IOR 1.55 |

The base-color palette was deepened after the first candidate pass because the
initial stronger chroma still rendered lighter and more pastel than the
reference midtones:

| Family | Selected material color (sRGB) |
|---|---|
| Red | `#F0000A` |
| Orange | `#FF8A00` |
| Yellow | `#FFE000` |
| Green | `#26BA00` |
| Blue | `#007AFF` |
| Purple | `#C400FF` |

## Blue directional finish experiments

All five mechanisms were rendered under identical geometry, material defaults
except the tested property, camera and color management:

1. Isotropic baseline, no strip light.
2. Circumferential anisotropy only, no strip light.
3. Directional micro-normal only, no strip light.
4. Isotropic + elongated horizontal strip light only.
5. Selected: circumferential anisotropy + elongated strip light, no microtexture.

**Selected:** mechanism 5. Anisotropy + a narrow strip produce the observed
horizontal reflection elongation while keeping the surface polished and
non-metallic. Directional micro-normal variation was rejected as unnecessary
complexity after visual comparison. Exact candidate renders are in
`experiments/blue-dir-*.png` and `blue-directional-comparison.png`.

## Stripe construction

- **Coordinates:** `stripe_h` and `stripe_v` per-vertex float attributes are
  generated by each builder. They are not a universal camera-aligned cube map.
- Blue: longitude/latitude mapping with front-hemisphere meridians; red:
  transverse centerline bands and longitudinal bands across the curved body;
  orange/yellow: meridional mapping converging toward rounded ends/apex; green:
  pillow-coordinate bands; purple: lobe-modulated planar coordinates.
- **Color mixing:** shader mixes the family color and near-neutral white
  `#F5F6FA` before the Principled BSDF base color. Surface normals, roughness,
  coat, IOR and height are shared; there is no emission, displacement, raised
  stripe geometry or post-render overlay.
- **Band layout:** three bands at 0.23 / 0.50 / 0.77 with half-width 0.064.
- **Why:** the legacy Generated Z/X mapping produced planar straight bands on
  curved forms and used warm cream `#FFF4D9`. Geometry-aware attributes curve
  bands with the surface; neutral white reduces the blue/red/purple warm cast.

## Wrapped candies

- Replaced the rigid square pillow + front-mounted candy + metallic fasteners
  with an opaque conformal film shell, an enclosed candy core, pleated gathered
  film ends and crimp rings in the same film family.
- Added shallow film crease tubes on the shell for fold/contact definition.
- No gold fasteners, metallic shading or decorative hardware remain.
- **Remaining uncertainty:** the supplied reference atlas does not conclusively
  establish the exact construction of all six wrapped variants; the result is a
  physically plausible packaging interpretation, not a claim of King parity.

## Jelly Fish

- Replaced the spheroid trunk and protruding cartoon anatomy with a streamlined
  ring-built body, tapered caudal peduncle, integrated caudal/dorsal/pectoral
  fins merged by voxel remesh (0.032, 3 smoothing passes).
- Reduced eye scale and removed the tube mouth; preserved the recognizable gummy
  fish silhouette and color coding.
- Gummy material uses subsurface scattering plus modest transmission.
- **Remaining uncertainty:** clearer reference imagery for all six fish variants
  would be needed before further anatomical changes.

## Color Bomb

- Deep chocolate sphere (`#32120A`, roughness 0.235, coat 0.24) with separate
  glossy sugar-pearl materials (`pearl` family, roughness 0.095, coat 0.62).
- 46 deterministic Poisson-disk pearls (minimum spacing 0.148, diameter range
  0.144–0.224) on the front hemisphere; pearls are spherical dragees with
  controlled size variation, partially embedded into the chocolate and allowed
  to contribute to the silhouette. No cylinders or flowers.
- Contact shadows are produced by actual embedded geometry and Cycles shading.

## Color management

`color-management-comparison.png` compares Standard, AgX and Khronos PBR Neutral
on identical scenes at the selected -0.40 EV exposure:

- **Standard** clips highlights abruptly and pushes greens/blues toward neon.
- **AgX** visibly desaturates reds, purples and yellows (the earlier muted look).
- **Khronos PBR Neutral** preserves strong chroma and smoother highlight
  roll-off when exposed so midtones do not sit in the shoulder. Selected for all
  final candidates at -0.40 EV; the initial 0 EV test showed Khronos desaturating
  bright reds/blues in the shoulder, which the exposure correction resolves
  without post-process saturation.

No post-process saturation boost is used to compensate for tone mapping.

## Controlled experiment record

Every experiment row in `renders/metadata.json` records its changed property and
description. Raw renders are in `experiments/`; comparison sheets are:

- `lighting-comparison.png`
- `color-management-comparison.png`
- `material-comparison.png`
- `blue-directional-comparison.png`
- `stripe-construction-comparison.png`

Material ablations cover roughness 0.08/0.14/0.20, coat 0.20/0.35/0.50, orange
transmission 0/0.08/0.18, purple subsurface 0/0.12/0.24 and red/blue chroma
directions. See metadata for exact values.

## Diagnostic passes

`diagnostics/blue-diagnostic.exr` is a 16-bit multilayer EXR containing:
`DiffuseColor`, `DiffuseDirect`, `DiffuseIndirect`, `GlossyDirect`,
`GlossyIndirect`, `Transmission`, `AmbientOcclusion` and `Normal`.

Also produced:
- `diagnostics/blue-beauty.png` — combined beauty render.
- `diagnostics/stripe-mask.png` — emission mask from `stripe_h` on blue horizontal.

Ambient occlusion is exported as a diagnostic only and is not multiplied into
the beauty render.

## Comparison and validation evidence

| Sheet | Contents |
|---|---|
| `hero.png` | Six regular candidates at 256px |
| `comparison-regular.png` | Current vs candidate regular candies |
| `comparison-striped.png` | Current vs candidate 12 striped variants |
| `comparison-specials.png` | Current vs candidate wrapped, fish and Color Bomb (13 assets) |
| `candidate-overview.png` | All 31 candidate textures |
| `readability-regular.png` | Regular candies at 256/128/64/48/32px, current vs candidate |
| `readability-all.png` | All 31 assets at 64/48/32px, current vs candidate |
| `board-comparison.png` | 8×8 gameplay board composite, current vs candidate |
| `metrics.json` | Alpha, bbox/aspect, luminance percentiles, OKLCH midtone chroma, neutral-white ratio |

A local-only reference comparison sheet (with King reference crops) is written
outside the repository to
`/private/tmp/authentic-reference-comparison/comparison-regular-reference.png`
and is never committed.

### Measurements vs reference direction

Aspect ratios (candidate vs local reference crop): red 0.977 vs 0.982, orange
0.753 vs 0.753, yellow 0.806 vs 0.800, green 0.907 vs 0.906, blue 1.068 vs
1.061, purple 1.072 vs 1.069.

Perceptual midtone direction (candidate median sRGB / OKLCH chroma vs local
reference median sRGB / chroma; previous-pass chroma in parentheses):

- Red: (241, 35, 38) / 0.223 vs (248, 31, 24) / 0.239 (previous 0.215)
- Orange: (243, 133, 44) / 0.157 vs (255, 141, 17) / 0.176 (previous 0.158)
- Yellow: (238, 212, 25) / 0.158 vs (255, 218, 11) / 0.162 (previous 0.152)
- Green: (38, 189, 0) / 0.230 vs (33, 171, 1) / 0.205 (previous 0.212)
- Blue: (36, 119, 241) / 0.175 vs (26, 118, 254) / 0.213 (previous 0.151)
- Purple: (190, 43, 243) / 0.262 vs (196, 18, 255) / 0.298 (previous 0.220)

The selected low-coat materials and -0.40 EV Khronos exposure move red, blue
and purple midtone chroma past the previous pass and bring median colors close
to the reference direction without metallic shading or saturation-only post
processing.

The perceptual metrics are diagnostic only. Reference crops use unknown camera,
lighting, compression and framing; their alpha coverage is not comparable to
the production framing targets. Physical material parameters are not inferred
from reference RGB pixels.

## Decision record

| Decision | Classification | Evidence |
|---|---|---|
| Deeper chroma and lower fill/environment | Inferred + experimentally verified improvement | Color-management and lighting ablations; candidate metrics |
| Khronos PBR Neutral | Experimentally verified improvement | 3-way transform sheet |
| Geometry-aware vertex stripe coordinates | Directly observed reference characteristic (curved, conforming stripes) + experiment | Stripe construction sheet; red/blue/purple comparisons |
| Neutral `#F5F6FA` white stripes | Directly observed reference (brighter, less cream) + experiment | Stripe sheet + `neutralWhiteBlueRedRatio` metric |
| Blue anisotropy + strip light | Inferred mechanism; experimentally verified | Blue directional 5-way ablation |
| No directional micro-normal for blue | Experimentally rejected complexity | Micro-only vs selected combined |
| Separate transmission vs SSS per family | Inferred material direction; visual validation | Material ablations + family sheet |
| Wrapped film redesign | Inferred from confectionery packaging; reference inconclusive | Wrapped comparison sheet; documented uncertainty |
| Gummy fish remesh | Inferred + reference stylization preserved | Specials sheet |
| Poisson sugar pearls on chocolate | Directly observed reference direction + deterministic implementation | Color Bomb comparison sheet |

## Acceptance checklist

**Adoption:** after review, the 31 candidates in
`docs/artwork/authentic/candidates/` were copied over the matching
`docs/artwork/source/` files and `pnpm sprites` rebuilt the runtime WebP/PNG
atlas. The previous production sources remain recoverable from git history.

- [x] Regular silhouettes closer to reference proportions and molded features
- [x] Red reads as curved kidney jelly bean
- [x] Green has concave waist, flared corners, fuller front and molded lips
- [x] Blue has a rounded circumferential flange and dome/shoulder transitions
- [x] Six color families have stronger chroma and deeper shadows
- [x] Specular highlights concentrated by key + strip rig
- [x] Materials differentiated and all dielectric
- [x] White stripes brighter and closer to neutral
- [x] Stripes conform to geometry and preserve continuous shading/reflections
- [x] Wrapped candy uses conformal film, gathered/crimped ends, no fasteners
- [x] Fish uses molded gummy body and integrated fins
- [x] Color Bomb has separate chocolate/pearl materials and embedded pearls
- [x] Recognizable at gameplay sizes (readability sheets + board preview)
- [x] Runtime asset contract/identifiers unchanged
- [x] Entire collection regenerable from documented source and commands
