# Authentic confectionery artwork pass

Second refinement pass over the original Blender-generated candy artwork. The
previous pass lives in `docs/artwork/refinement/` and remains the reproducible
comparison baseline (its scripts and outputs are untouched; its 256px production
baseline is `docs/artwork/refinement/candidates/`); the prior canonical source
PNGs are recoverable from git history. The canonical source PNGs and runtime
sprites now contain the accepted authentic-pass candidates. Comparison sheets
read the previous pass baseline from `docs/artwork/refinement/candidates/` so
before/after evidence stays reproducible after adoption.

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

Targeted special color rerender after the 2027-01-02 brightness/vibrancy pass:

```sh
blender -b --python tools/blender/render_candy_authentic.py -- \
  --out docs/artwork/authentic --stage masters \
  --only wrapped,fish --special-samples 32

python3 tools/blender/build_authentic_sheets.py --out docs/artwork/authentic
pnpm sprites
```

`--only` limits the master pass to selected categories and merges metadata by
asset name while retaining the other 86 shot records. The updated 256px
candidates were copied over `docs/artwork/source/` and the matching
`docs/artwork/comparisons/recreations/` snapshots; `docs/artwork/comparisons/build.py`
regenerated the comparison blends, sheets and metrics. `pnpm sprites` rebuilt
the runtime atlases. No regular, striped or Color Bomb source PNG changed in
this pass.

### Special brightness/vibrancy pass (2027-01-02)

The fish were noticeably darker than the regular candies (median opaque OKLCH
lightness roughly 0.52–0.79 versus 0.59–0.87 across families), and wrapped film
let the dark board show through, muting orange/yellow/green/blue wrappers and
making red/purple wrappers read heavy. Compared with the original Candy Crush
reference crops, the fish should read as luminous translucent gummy and the
wrapped film as a bright, saturated packet with the glossy core visible.

- `FISH_SURFACE_DARK_MIX = 0.97` (from 0.56) removes most of the groove
  darkening while preserving scale relief; fish material overrides use
  roughness 0.10, coat 0.42/0.035, specular 0.58, SSS 0.26, subsurface scale
  0.34 and a small 0.14 emission lift of the family base color.
- Wrapped film uses color lighten 0.30 with alpha 0.78 (from lighten 0.22 /
  alpha 0.46), seal color lighten 0.20 with alpha 0.94, and the molded core
  sits at `WRAPPED_CORE_OFFSET_Y = -0.40` so the saturated core and its
  highlight protrude through the film instead of being hidden behind a
  board-diluted transparent layer. Film/seal alpha now stays bright on the
  board while retaining the serrated packet silhouette.
- Candidate midtone lightness/chroma moved close to each regular counterpart:
  wrapped/fish median OKLCH lightness 0.611/0.598 (red), 0.749/0.727 (orange),
  0.733/0.709 (yellow), 0.716/0.707 (green), 0.619/0.596 (blue), 0.618/0.609
  (purple) against normal 0.611/0.724/0.762/0.693/0.601/0.614; chroma stays
  close to normal for every family and does not wash out to grey.
- Reference cropped originals remain local comparison evidence only; no
  reference pixels are copied. The comparison sheets and metrics are
  diagnostic, not parity claims.
- Real browser verification used the built debug `Wrapped` and `Fish` boards;
  both now show bright, saturated wrapped/fish sprites beside regular candies.

## Implementation plan (executed)

| Stage | Actions | Dependencies | Expected result / validation |
|---|---|---|---|
| 0. Baseline and measurements | Inventory 31 assets, atlas contract and existing scripts; copy previous metrics and keep `artlib.py` + `docs/artwork/refinement/` intact | Repo checkout | Previous pass can be rerendered unchanged; baseline metrics and comparison sheets exist |
| 1. Geometry | Rework red bean, blue flanged sphere, green waist/lips, orange boss/ring, yellow dome/rim and purple cluster in separate builders | Stage 0 | Rendered silhouettes match target aspect/proportion and show the specified molded features |
| 2. Geometry-aware stripes | Generate per-vertex `stripe_h`/`stripe_v` in each builder before presentation tilt; mix neutral white before the BSDF | Stage 1 | Bands follow curvature/poles; normals, roughness, coat and height are shared |
| 3. Materials | Add per-family dielectric materials; add blue vertex tangent field for circumferential anisotropy; ablate roughness, coat, transmission, SSS and chroma | Stage 1 | Families read as distinct confectionery materials; no metallic shading; selected values preserve chroma |
| 4. Lighting and color management | Build key/strip/fill/rim rig; isolate light contributions incrementally; compare Standard/AgX/Khronos at fixed exposure | Stages 1–3 | Selected rig and Khronos −0.40 EV reproduce target direction without post saturation |
| 5. Special construction | Replace wrapped box/fasteners with conformal film + enclosed core; rebuild gummy fish with integrated fins; build deterministic chocolate/pearl Color Bomb | Stage 1 | Specials read at gameplay size and keep alpha/pivot contract; uncertainties documented |
| 6. Experiments and diagnostics | Render lighting, color, material, blue-directional and stripe ablations; export diagnostic passes and stripe mask | Stages 2–5 | Controlled comparison sheets, multilayer EXR and metadata identify the selected configuration |
| 7. Validation and adoption | Build 256px candidates, perceptual metrics, comparison/readability/board sheets; review acceptance checklist; adopt sources and run `pnpm sprites` | Stage 6 | All 31 assets pass structural/readability review; atlas rebuilt; typecheck/lint/build pass |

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
- Swept centerline with longitudinal curvature, slimmer width, rounded ends and
  a deeper inner concavity so the bean profile matches the reference silhouette.
- Selected: length 1.90, half-width 0.575, half-thickness 0.45, bend 0.50,
  rotation -41°, taper asymmetry -0.06, end bulge 0.08.

### Blue — ridged candy sphere
- Revolved body with a fuller upper dome (`upper_dome_swell` 0.075) and a
  rounded circumferential flange (`flange_protrusion` 0.074,
  `flange_width` 0.150) plus shoulder transitions (`shoulder_relief` 0.016).
- The flange is a projecting molded feature, not a zero-width parting line.
- Circumferential tangent field is stored per vertex as `anisotropic_tangent`
  in the molded flange axis, then rotated with the presentation tilt; the
  anisotropic Principled `Tangent` socket reads that geometry-aware vector.
- The master blue material also carries a stretched horizontal brushed
  micro-normal and roughness modulation (long along screen X, fine along Z) to
  reproduce the brushed quality in the reference blue normal, striped and
  wrapped variants instead of a perfectly polished surface.
- Selected: body radius 0.985, half-height 1.00, inclination 12°.

### Green — waisted gum pillow
- Square superellipse planform with deeper concave lateral edges, flared
  corners, a fuller front surface and more defined molded upper/lower lips.
- Selected: width 2.08, height 2.00, waist depth 0.20, front inflation 0.60,
  superellipse exponent 4.0, lip relief 0.050 at |z| 0.64, lip width 0.16.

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

Every material is dielectric (`Metallic = 0`); fish additionally use a small
low-strength emission lift for gummy brightness. Transmission and subsurface
scattering are configured independently and are not used interchangeably.
Base selected values are in `renders/metadata.json` under `materials`; the
2027-01-02 fish/film overrides are in `specialColorConfig`.

| Family | Physical direction | Selected mechanisms |
|---|---|---|
| Red | Polished sugar-coated jelly bean | Roughness 0.11, coat 0.22/0.04, SSS 0.01, transmission 0 |
| Blue | Brushed molded hard sugar | Roughness 0.12 ± 0.03 from streak mask, coat 0.18/0.05, circumferential anisotropy 0.60, brushed micro-normal, SSS 0 |
| Green | Glossy sugar-coated gum | Roughness 0.15, coat 0.26/0.05, SSS 0.03, transmission 0.01 |
| Orange | Translucent hard-boiled sugar | Roughness 0.10, coat 0.20/0.04, SSS 0.04, transmission 0.02, IOR 1.53 |
| Yellow | Translucent hard-boiled sugar | Roughness 0.095, coat 0.22/0.04, SSS 0.08, transmission 0.05, IOR 1.53 |
| Purple | Translucent gummy | Roughness 0.17, coat 0.20/0.06, SSS 0.08, transmission 0.03 |
| Fish | Translucent molded gummy | Base 0.155/0.20/0.12 plus color-pass override roughness 0.10, coat 0.42/0.035, SSS 0.26, emission 0.14, transmission 0.06 |
| Film | Bright colored packaging film (core-forward wrapped packet) | Base roughness 0.075, coat 0.82/0.025, IOR 1.44; color-pass film lighten 0.30/alpha 0.78, seal lighten 0.20/alpha 0.94, core offset -0.40 |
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

**Later refinement:** the isolated experiment record above remains the
baseline comparison. After re-reviewing the reference blue normal, striped and
wrapped surfaces, the master material gained a dedicated brushed micro-normal
and roughness variation layered over the selected anisotropy + strip-light
configuration; treating the reference's brush marks as noise-free polish was
too clean. The five mechanism-isolation experiment inputs are unchanged.

## Stripe construction

- **Coordinates:** `stripe_h` and `stripe_v` per-vertex float attributes are
  generated by each builder. They are not a universal camera-aligned cube map.
  An experimental controlled-inclination skew (`0.06`) was rendered and
  rejected; the selected mapping keeps pure surface coordinates.
- Blue: longitude/latitude mapping with front-hemisphere meridians; red:
  transverse centerline bands and longitudinal bands across the curved body;
  orange/yellow: meridional mapping converging toward rounded ends/apex; green:
  pillow-coordinate bands; purple: lobe-modulated planar coordinates.
- **Color mixing:** shader mixes the family color with a lightly family-tinted
  light stripe color before the Principled BSDF base color (`#FAC7C4` red,
  `#FFECC8` orange, `#FEF6B7` yellow, `#C5FC9E` green, `#C3E7FB` blue,
  `#FFF6FE` purple). Surface normals, roughness, coat, IOR and height are
  shared; there is no emission, displacement, raised stripe geometry or
  post-render overlay.
 - **Band layout:** three bands at 0.23 / 0.50 / 0.77 with half-width 0.064.
 - **Contrast border:** each light band is ringed by a narrow darker family
   color (`0.016` stripe-coordinate half-width outside the 0.064 band):
   `#7E0005` red, `#A65300` orange, `#B08A00` yellow, `#0F6900` green,
   `#004A96` blue and `#70008F` purple. The reference striped layers show the
   same darker edging where the light band meets the body; it is most
   important on bright yellow, green and orange surfaces, where the light band
   otherwise washes into the albedo. The border shares the same normals and
   coating as the rest of the candy.
 - **Why:** the legacy Generated Z/X mapping produced planar straight bands on
  curved forms and used warm cream `#FFF4D9`. Geometry-aware attributes curve
  bands with the surface. Correcting the reference archive to composite the
  colored and complementary light layers at their shared origin showed that the
  reference stripes are lightly tinted toward each family rather than neutral
  white; the per-family tints above match those light layers.

## Wrapped candies

- Rebuilt all six as rectangular sealed film packets: closed translucent
  colored film pouch with wavy top/bottom hems, seven-tooth zigzag side
  serrations, shallow surface ripples and corrugated seal bands at both edges.
- The inner candy is built with the family's regular-candy geometry, scaled per
  family (`red` 0.60, `orange` 0.76, `yellow` 0.92, `green` 0.49, `blue` 0.51,
  `purple` 0.49) so it fits the packet. The 2027-01-02 color pass raises film
  alpha from 0.46 to 0.78 with lighten 0.30 (seal 0.94/0.20) and places the
  core forward at `y = -0.40`; the glossy core and saturated wrapper colors
  stay bright and visible instead of being muted by the dark board through
  the film.
- No gold fasteners, metallic hardware, bow-tie fans or detached wrapper
  sparkles remain.
- Rendered at target coverage 0.482; reference wrappers are wrapped
  presentations, so comparison is diagnostic rather than pixel parity.

## Gummy Fish

- Rebuilt all six as left-facing molded gummy fish: slim snout, broad rounded
  dorsal hump built from Catmull-Rom profile curves, and a short rounded fan
  tail joined by voxel union (0.028, 2 smoothing passes).
- Removed the cartoon eyeball, mouth tube and separate sharp pectoral/dorsal
  fins; the fish read as a single molded gummy silhouette.
- The gummy fish material now carries staggered rows of embossed scales across
  the body, radial fan rays on the tail, fine grain, and subtle groove
  darkening/roughness variation. The head fades smoothly into the scaled body
  and the scales stop at the peduncle so the tail rays read separately.
- Rendered at target coverage 0.28 to prevent horizontal clipping at the image
  edges. The colored fish sprites face left like the board reference; the
  separate right-facing `special-fish` swimming effect is unchanged, and
  `src/assets/pixi-effects.ts` applies the half-turn offset only when a colored
  fish sprite is used for the travel effect.
- Gummy material uses subsurface scattering plus modest transmission; the
  scale/fin-ray bump and groove tint break up specular highlights so the
  surface no longer reads as a perfectly smooth molded plastic. The
  2027-01-02 color pass raises the scale dark mix from 0.56 to 0.97, lowers
  roughness to 0.10, raises coat/SSS and adds a low 0.14 base-color emission
  lift so fish brightness and chroma track the regular counterparts on board.
- **Remaining uncertainty:** the tail reads slightly rounder than the reference
  fan at gameplay size; further refinement needs clearer reference shapes.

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

- `lighting-comparison.png` — fixed exposure/environment with incremental
  enabled sets: environment only, key only, key+fill, key+strip,
  key+strip+fill, and selected all-lights (plus previous-rig reference).
- `color-management-comparison.png`
- `material-comparison.png`
- `blue-directional-comparison.png`
- `stripe-construction-comparison.png`

Material ablations isolate roughness 0.08/0.14/0.20; coat weight 0.20/0.35/0.50
at fixed coat roughness; coat roughness 0.03/0.10/0.20 at fixed coat weight;
orange transmission 0/0.08/0.18; purple subsurface 0/0.12/0.24; green IOR
1.45/1.52/1.60; red specular IOR level 0.25/0.45/0.70; and red/blue chroma
directions. Stripe ablations additionally include geometry-aware mapping with a
controlled 0.06 inclination. See metadata for exact values.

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
| `readability-all.png` | All 31 assets at 128/64/48/32px, current vs candidate |
| `master-regular-comparison.png` | 1024px 1:1 regular comparison: previous pass vs authentic master |
| `board-comparison.png` | 8×8 gameplay board composite, current vs candidate |
| `metrics.json` | Alpha, bbox/aspect, luminance percentiles, OKLCH midtone chroma, neutral-white ratio, highlight area/orientation/elongation; local-only normalized silhouette IoU when reference crops are supplied |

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
| Dark stripe-edge border | Directly observed reference + contrast fix | Reference yellow/green/orange stripe boundaries; per-family dark border in stripe shader |
| Blue anisotropy + strip light | Inferred mechanism; experimentally verified | Blue directional 5-way ablation; vertex tangent follows molded axis |
| Isolated lighting contributions | Controlled incremental ablation | Lighting sheet: environment → key → fill → strip → rim |
| Reject stripe inclination | Controlled ablation | Stripe sheet: 0.06 inclination vs selected geometry-aware neutral |
| Brushed micro-normal for blue | Later reference review override | Reference blue normal/striped/wrapped show brush streaks; layered over anisotropy + strip light |
| Separate transmission vs SSS per family | Inferred material direction; visual validation | Material ablations + family sheet |
| Wrapped film redesign | Inferred from confectionery packaging; reference inconclusive | Wrapped comparison sheet; documented uncertainty |
| Gummy fish remesh | Inferred + reference stylization preserved | Specials sheet |
| Fish scales + tail fin rays | Directly observed reference surface detail | Fish comparison sheet; embossed staggered scales and fan rays |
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
- [x] Blue has brushed micro-normal and roughness streaks instead of perfect polish
- [x] Six color families have stronger chroma and deeper shadows
- [x] Specular highlights concentrated by key + strip rig
- [x] Materials differentiated and all dielectric
- [x] White stripes brighter and closer to neutral
- [x] Stripes conform to geometry and preserve continuous shading/reflections
- [x] Light stripes carry a darker contrast border, strongest on bright yellow/green surfaces
- [x] Wrapped candy uses conformal film, gathered/crimped ends, no fasteners
- [x] Fish uses molded gummy body and integrated fins
- [x] Fish displays molded scale rows and radial tail fin rays
- [x] Color Bomb has separate chocolate/pearl materials and embedded pearls
- [x] Recognizable at gameplay sizes (readability sheets + board preview)
- [x] Blue anisotropy tangent follows the molded flange axis, not a world axis
- [x] Lighting ablations isolate environment, key, fill, strip and rim
- [x] Material ablations isolate roughness, coat weight, coat roughness, IOR, specular, transmission, SSS and chroma
- [x] Comparison evidence includes 1024px masters, 256px production, and 128/64/48/32px readability
- [x] Runtime asset contract/identifiers unchanged
- [x] Entire collection regenerable from documented source and commands
