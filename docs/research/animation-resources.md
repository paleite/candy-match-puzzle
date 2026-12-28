# Candy Crush Saga animation resources and frame evidence

Status: exploratory research. This note records shipped-resource structure and visual frame measurements for animation timing. It is not a parity claim and does not close the animation or concurrency items in [mechanical-evidence.md](mechanical-evidence.md) (C01–C03 remain blocked). At the time of this research no runtime animation constants were changed; the follow-up original-artwork integration uses these findings for provisional project tuning (0.14 s swap, 0.14 s movement, textured effects) without claiming parity.

## Scope and provenance

### Shipped resource package (observed, decoded statically)

- Source: Internet Archive item `com.king.candycrushsaga_1.340.0.2-13400020_2arch_7dpi_25lang_693a481daa57a99f3d937c0fa8dfc9f1` (mirror of an APKMirror `.apkm` bundle). The item identifier says `1.340.0.2`, but the archive metadata is inconsistent with the decoded APK:
  - `.apkm` SHA-256: `debbdf6bd4c9185a384c6237472a501cfbd8d82f1d1e7eb1b6f4f50385165c41`
  - contained `base.apk` SHA-256: `208ecb80f2e35857db57351bfe1543b9d5b4852281df51d17bbf985eaf71d5fd`
  - decoded manifest (`apktool`): package `com.king.candycrushsaga`, `versionName 1.339.0.2`, `versionCode 13390020`, `minSdkVersion 23`, `targetSdkVersion 37`
  - APKM `info.json` `post_date`: `2026-10-20`; bundle title: `Candy Crush Saga 1.339.0.2`
- The package was extracted only under `/tmp/candy-crush-research`; no King textures, binaries, or extracted assets are added to this repository.
- `package.index` is plain JSON: `sha256`/MD5 `e355894152ae326c21b19e6191aec40d` matches the adjacent `package.index.md5`.

### Public gameplay video (observed frames)

- Source: [YouTube `B-47Lh8ylvs`](https://www.youtube.com/watch?v=B-47Lh8ylvs), “Candy Crush Saga Gameplay 4k 60fps | Best Match Three Game,” channel Abhi Game Khelo, upload date 2025-06-11. **Provenance:** third-party Candy Crush Saga gameplay upload, not King-published; timing is corroboration only. King-published primary references used in the audit are Candy Crush Saga Official `RSBGH2-pyJ0` (2013 "Striped and Wrapped"), Candy Crush Saga Official `lI-UIbYeRHo` (2014 "Wrapped fish"), and King Community channel `4ea9s8DbBqs` (2023 comparison).
- Downloaded analysis copy: 1920x1080, constant 60 fps, 558.43 s, H.264; board column occupies the portrait region around `x≈714–1205`, centred in a landscape frame with a Kinemaster watermark.
- Client version, platform, level IDs, and feature variant are **not displayed or established** by the video. It is a public mobile-style capture from 2025-06-11, not the 2026-10-20 APK build. Treat frame timings as observed visual reference for that recording only; mapping to the APK resource definitions is inference unless stated otherwise.
- Frame extraction used `ffmpeg` seeking at 60 fps. Timestamps below are source-video timestamps with roughly one-frame (~0.017 s) uncertainty. Extracted frame sheets were kept in `/tmp` and are not committed.

## Resource structure

The decoded bundle lives at `assets/res_output/bundled/candycrushsaga/` inside `base.apk`.

```text
assets/res_output/bundled/candycrushsaga/
├── package.index                  1.35 MB JSON resource registry
├── package.index.md5
├── package.manifest               dependencies, HD index, preload groups
├── package_hd.index               HD asset mappings
├── assets/
│   ├── animations/                22 files, 2.9 MB
│   │   ├── animations.xml         455 transform-animation clips
│   │   ├── candy/
│   │   │   ├── candy_animations.xml           4 clips
│   │   │   ├── candy_animations_revamp.xml   28 clips
│   │   │   └── spine/dragon_nest/dragon_nest.json
│   │   └── gamehud/spine/{yeti.json,Tiffi_SpineExport_bigger.json}
│   ├── group_ingame/
│   │   ├── effects.xml            491 effect definitions (810 in package index overall)
│   │   └── particles/             1,025 particle XML files
│   ├── particles/                 602 more particle XML files
│   ├── special_effects/           166 scene/effect files
│   ├── timelines/                 354 files; 164 under timelines/ingame_effects
│   ├── scenes/                    1,215 files
│   ├── prefabs/                   112 files
│   ├── models/                    278 files
│   └── tex/                       503 texture files, 9.2 MB
└── assets_hd/
    └── tex/
        ├── candy_hd.webp          2048x2048 RGBA, 750 KB
        └── Yeti_Spine_hd.webp     1024x1024 RGBA, 57 KB
```

`package.index` category counts: `animation` 635, `effect` 810, `particle_effect` 1641, `timeline` 433, `spine_model` 31, `scene` 1337, `prefab` 241, `model` 121, `texture` 3121, `atlas` 129.

The `.xml` files in this bundle are generally not text XML. They start with `BIN1` and serialize a typed tree of null-terminated strings (node type, key/value fields, child nodes). Example: `BIN1ParticleEffect\0maxParticles\07\0name\0ExplodeCandyDots\0...`. The JSON-like mapping in `package.index` resolves public effect/particle/timeline names to these files. Spine resources (`*.json`, `*.skel`) use normal Spine 4.0.64 data.

## What drives each animation

| Feature | Resource system (observed in package) | Evidence / notes |
|---|---|---|
| Ordinary candy clear / explode | Particle effects in `group_ingame/effects.xml` and `group_ingame/particles/*.xml` | `SwitcherExplodeNormalCandy` references six particle systems; no timeline and no Spine skeleton |
| Striped / wrapped / fish creation flash | Particle effects in `group_ingame/effects.xml` + particle XMLs | `SwitcherCreateStriped`, `SwitcherCreateWrapped`, `SwitcherCreateFish`; fish additionally has the `fish_creation` timeline (0.817 s) |
| Color bomb creation | Particle effect plus Spine object/timeline | `SwitcherCreateColorBomb` particle burst; `colorbomb_creation` timeline (1.417 s) drives the `ColorBomb` / `ColorBombAura` Spine `create` animations |
| Candy spawn / wall bounce / nudge / invalid swap | Transform-keyframe clips in `assets/animations/` | `candy_spawn_candy*`, `candy_bounce_wall_*`, `candy_nudge_*`, `stable_invalid_move_*`, `unstable_invalid_move_*` |
| Color bomb object and trigger | Spine skeletons + timelines | Scene `scenes/color_bomb/color_bomb.xml` contains `Spine` nodes for `models/color_bomb/ColorBomb.json` and `ColorBombAura.json`; beam scene uses `ColorBombTag.json`; timelines `colorbomb_creation`, `colorbomb_trigger`, `colorbomb_removal`, `colorbomb_lightning_bolt` |
| Fish | Spine skeletons + timelines + particles | Scene `scenes/fish/fish.xml` references `models/fish/fish2.skel` and `fish.skel`; timelines `fish_creation`, `fish_traveling`, `fish_destroy` |
| Line blast | Timeline-animated textured sprites + particles | `timelines/ingame_effects/line_blast_{0..10}.xml`, `line_blast_full.xml`; scenes reference `tex/lineblast_lines_revamp.png` and `lineblast_lines_head.png`; no Spine node found in `line_blast_red_scene.xml` |
| Striped + wrapped combination | Timeline-animated textured sprites | `striped_wrapped_{red,blue,green,orange,purple,yellow}_combination.xml`; `striped_wrapped_red_revamp.xml` contains texture nodes only (no Spine model strings) |
| Chocolate / jelly / other blockers | Particle effects | `SwitcherClearChocolate`, `SwitcherClearMultiChocolate`, `SwitcherJellyDamaged`, `SwitcherJellyRemoved`; `ChocolateBreak_*` / `JellyBreak_*` particle files |
| Color cluster | Spine + timelines | `models/color_cluster/color_cluster.json` and `color_cluster_item.json`; timelines `color_cluster_hit` / `color_cluster_destroy` |
| HUD characters (Yeti, Tiffi) | Spine skeletons | `yeti.json` (25 animations; e.g. `appear` 0.733 s, `Happy` 1.8 s, `combo_anticipation_loop` 2.567 s), `Tiffi_SpineExport_bigger.json` |

Key conclusion: ordinary match/clear and striped/wrapped creation bursts are **particle-system and transform-animation driven, not Spine-driven**; color bomb creation combines a `SwitcherCreateColorBomb` particle burst with the `ColorBomb`/`ColorBombAura` Spine `create` animations and `colorbomb_creation` timeline. Spine is therefore used for specific objects and characters (color bomb, fish, color cluster, blocker/generator, HUD characters, cutscenes), and special combos/line blasts use timeline-animated sprite scenes. This supports the earlier note’s caution that `yeti.json` proves Spine for some HUD animation, not for ordinary candy destruction.

## Resource timing facts

### Particle-effect envelopes

`extraStartDelay` is the declared trigger delay; particle `TimeToLive` is the declared particle lifetime. Max envelope is `delay + max TTL`, excluding any extra fade handled by the particle renderer.

| Effect / timeline trigger | Particle composition (delay + TTL where relevant) | Max delayed TTL |
|---|---|---:|
| `SwitcherExplodeNormalCandy` | `ExpandingRing` 0.025+0.3; `Magic4` 0.025+0.6–0.8; `ExpandingShockwave` 0.025+0.35–0.4; `ExplodeCandyShards` 0.1+0.4–0.65; `ExplodeCandyDots` 0.1+0.5–1.0; `ExplodeCandyLight` 0.2 | **1.1 s** |
| `SwitcherCreateStriped` | 12 entries: `CreateSpCandy_Ring` 0.025+0.3; `CreateSpCandy_Shockwave` 0.025+0.35–0.4; `CreateSpCandy_AppearStar2/Star` 0.7–0.8; `CreateSpCandy_AppearLight` 1.0; `ExplodeCandyStars` 0.6–0.8; `Magic4_strong` 0.025+0.6–0.8; `CreateSpCandy_Dots` 0.1+0.5–1.0; `CreateSpCandy_Big_Shards` and `...Shards2` 0.1+0.5–0.6; `ExplodeCandyLight` 0.2 | **1.1 s** |
| `SwitcherCreateWrapped` | Same 12-entry structure as striped, with `Magic4` (0.025+0.6–0.8) instead of `Magic4_strong`; audio `Wrapped_Candy_Create` | **1.1 s** |
| `SwitcherCreateColorBomb` | 17 entries: ring/shockwave/star/light/`ExplodeCandyStars`/`Magic4_strong`/dots/shards plus `CreateColorBomb_*` stars, shards, `CandyBits` (0.1+0.6–0.7), colored candy bits; audio `Color_Bomb_Spawn` | **1.1 s** |
| `SwitcherExplodeColorBomb` | `LightningSpark2` 0.01+0.05–0.1; audio `Colorbomb_End` | 0.11 s |
| `SwitcherClearChocolate` | `ChocolateBreak_shards_01` 0.4–0.9; `pieces_01..04` 0.5–0.8; `rice` 0.025+0.7–1.0; `shards_02` 0.6–0.9 | **1.025 s** |
| `SwitcherJellyRemoved` | `JellyBreak_shards_01/02` 0.4–0.9; `pieces_01..04` 0.6–0.9; `dots` 0.7–1.0 | **1.0 s** |
| `lineblast_white_horizontal` / `_vertical` | line quad 0.05+0.6; particles 0.05+0.2–0.6 | **0.65 s** |
| `lineblast_particles_full` | `lineblast_white_particles_full_range` 0.1–0.9 | **0.9 s** |
| `lineblast_white_block` | glow 0+0.2; sparks 0.5–0.7; dust 0.4–0.5; particles 0.2–0.5 | 0.7 s |

### Transform-animation clips

For clips with a numeric `speed`, key times behave as frame counts and `duration ≈ max(keyTime) / speed`; this is **derived**, not confirmed by running the native engine. Clips with no `speed` have max key time reported directly.

| Clip | `speed` | Max key time | Derived duration |
|---|---:|---:|---:|
| `candy_spawn_candy`, `candy_spawn_candy_color` | 35 | 29 | 0.829 s |
| `candy_spawn_candy_wrapped` | 60 | 29 | 0.483 s |
| `wrapped_idle_candy`, `wrapped_idle_wrapper` | 40 | 63 | 1.575 s (loop) |
| `blurred_candy` | 30 | 6 | 0.200 s |
| `candy_nudge_*` | 3.5 | 2.0 | 0.571 s |
| `candy_bounce_wall_down/up` (and diagonal down variants) | 5 | 2.272 | 0.454 s |
| `candy_bounce_wall_left/right` | 4 | 2.272 | 0.568 s |
| `stable_invalid_move_*` | 12 | 4.32 | 0.360 s |
| `unstable_invalid_move_*` | 12 | 2.0 | 0.167 s |
| `CandyFalls` | 60 | 60 | 1.000 s |
| `FadeExplode` | — | 4.1667 s | 4.1667 s |
| `Candy_squeeze_vertical` | — | 0.965 s | 0.965 s |
| `FallFromTopBounce` | — | 1.291 s | 1.291 s |

`SwitcherSwitch` and `SwitcherIllegalMove{Horizontal,Vertical}` do not contain a swap motion clip; their effect definitions contain only the `Boink` particle and switch/fail audio. No dedicated swap animation resource was found by name in `animations.xml`; the swap is either engine-driven or uses an unlabelled mechanism.

### Timeline durations and triggers

| Timeline | Declared end | Key triggers / phases |
|---|---:|---|
| `line_blast_0` … `line_blast_10` | 1.1667 s | `EffectTrigger` at 0.016 s; `CustomTrigger`s at 0.083, 0.150, 0.216, 0.283, 0.350, 0.416, 0.483, 0.550, 0.616 s; `full` at 0.967 s; beam scale reaches 2–20 depending on index, then zero; parent translation along −X |
| `line_blast_full` | 1.6667 s | Beam scale 1→32 by 0.967 s, then 0 at 1.667 s; parent translation 0→−1700 over 0.05–1.667 s; same cell triggers; `EffectTrigger` at 0.016 s |
| `colorbomb_creation` | 1.4167 s | Spine `create` on `ColorBomb` and `ColorBombAura` at 0; audio at 0 |
| `colorbomb_trigger` | 4.0 s | `active_in` at 0; `active_loop` at 0.5; `TimeJump` from 3.833 s to 2.5 s; audio at 0 |
| `colorbomb_removal` | 1.8035 s | Spine `destroy` at 0; audio at 0 |
| `colorbomb_lightning_bolt` | 2.6667 s | `ColorBombTag` active_in at 0, active_loop at 0.15, destroy at 0.433 s; audio at 0.15 s |
| `colorbomb_item_destroy` | 0.3833 s | Spine `destroy` at 0; inactive at 0.35 s |
| `fish_creation` | 0.8167 s | Spine `create` on fish/glow at 0; effect trigger at 0 |
| `fish_traveling` | 0.5167 s | Spine `travel` on fish/glow at 0; `vfx_fish_swim_travel` trigger with `stopAfter 2` |
| `fish_destroy` | 1.0 s | Spine `destroy` at 0; effect triggers at 0.017 s |
| `striped_wrapped_*_combination` | 1.8 s | Horizontal group visible ~0.076–0.633 s; vertical group ~0.966–1.467 s; `EffectTrigger`s at 0.083 and 0.917 s (red) / 0.100 and 0.956 s (blue) |
| `supercolorbomb_creation` | 2.0 s | audio at 0 and 0.933 s; effect triggers at 0.467 and 0.883 s |
| `supercolorbomb_trigger` | 1.2 s | effect triggers at 0.4 and 0.8 s; audio at 0 and 0.8 s |
| `multiChocoAppear_timeline_02/03` | 0.5 s | effect trigger at 0 |
| `DarkChocolateSpawner` | 2.0 s | no triggers |

### Spine animation durations (observed from JSON timelines)

- `ColorBomb`: `create` 1.367 s, `active_in` 0.667 s, `active_loop` 0.667 s, `destroy` 0.4 s, `idle` 8.7 s.
- `ColorBombAura`: `create` 1.367 s, `active_in` 0.667 s, `active_loop` 0.667 s, `destroy` 2.0 s.
- `ColorBombTag`: `active_in` 0.233 s, `active_loop` 0.667 s, `destroy` 0.5 s.
- `ColorBombItem_vfx` / `_OL`: `active_in` 0.267 s, `active_loop` 0.667 s, `destroy` 0.267 s.
- `fish/beam.json`: animation `1` 3.167 s; `fish/beam2.json`: `spin3` 2.367 s. Fish skeleton durations were not decoded from the binary `.skel` files.
- `color_cluster`: `hit` 0.367 s, `destroy` 1.167 s; item `hit` 0.6 s, `destroy` 0.733 s.
- `generator_blocker`: `stage_1` 2.333 s, `stage_2` 1.533 s, `stage_3` 2.0 s, `stage_3_release` 3.3 s, `stage_end` 0.8 s.

## Actual frame measurements

### 1. Ordinary swap, match, clear, cascade and refill (level 5, video 4:37.5–4:39.0)

The board at this point is a 7×7 diamond (37 playable cells) with cell centres measured in 1080p frame coordinates at `x ≈ [803, 856, 909, 961, 1013, 1066, 1119]`, `y ≈ [413, 470, 527, 584, 641, 699, 755]` (about 53 px horizontal, 57 px vertical spacing). Colour samples from those centres were classified per frame as blue/green/orange/purple; the event is an unambiguous vertical swap at column 3.

- **Before swap (277.30 s):**
  - row 3: `BPOGOPB` (col 3 = green)
  - row 4: `GOGPGOG` (col 3 = purple)
- **Swap motion:** last stationary sample at 277.673 s; first moved frame at 277.690 s; the purple candy reaches its new upper position by ~277.823 s; the green candy’s final small settle continues to ~277.873 s. Visible displacement is **~0.13 s** (277.69→277.82), with bounce/settle through ~277.87 (**~0.18 s** total from first motion). The resulting rows are row 3 `BPOPOPB`, row 4 `GOGGGOG`, forming a horizontal green three-match at row 4, cols 2–4.
- **Pre-clear phase:** tiny sparkle/highlight movement from ~277.82–277.93 s (~0.11–0.15 s after the swap); no large particles yet.
- **Clear wave 1:** first clear frame difference spike at 277.950 s; by 278.020–278.033 s the matched cells are empty and the first `ExplodeCandy*` particles are visible. The shrink/flash/particle burst is clearly visible at 277.95–278.05 s.
- **Gravity and cascade:** new candies are already in the top row by 278.02–278.10 s; a second horizontal blue three-match is visible at the top row at ~278.18–278.20 s and clears around 278.33–278.35 s, while shards/dots from the first clear are still on screen. The second refill continues falling until ~278.58–278.70 s and the board is stationary by ~278.90 s.
- **Result:** single swap → wave 1 clear → one top-row cascade → settled board takes **~0.95 s from first clear (277.95) to stationary (278.90)**; **~1.21 s from first swap motion (277.69) to stationary**.

Cross-check with package data: particle TTLs for `SwitcherExplodeNormalCandy` give a maximum delayed envelope of **1.1 s** (`ExplodeCandyDots` 0.1 + 1.0 s; `Magic4` 0.025 + 0.8 s). The observed particles overlap the second clear and the refill, so the presentation is **not a single global animation barrier**; gravity and the next clear start while earlier particles are alive. The observed swap (~0.13 s main motion) is close to, but not identical to, the repository’s provisional `0.12` s swap setting; this is one recording, not a rule.

### 2. Color bomb creation (level 1, video 0:46.7–0:48.2)

- 46.80 s: steady board; a horizontal run of five candies is present.
- 46.95 s: the matched candies turn pale/ghosted; center dark sprinkled ball (color bomb) appears by **47.00 s**.
- 47.10–47.25 s: strong burst and particle emission; the color bomb remains at the centre.
- 47.40–47.80 s: shards/dots and refill candies settle around the new bomb.
- 48.00 s: board stationary.

Measured visible transformation/burst/settle: **~0.85 s to the last large motion (47.80) and ~1.05 s to stationary (48.00)** from the first ghosting at 46.95 s. Resource cross-check: `SwitcherCreateColorBomb` has a **1.1 s** maximum delayed particle envelope; `colorbomb_creation` timeline ends at **1.417 s** and triggers Spine `create` (1.367 s). The recording is consistent with the particle envelope; the full timeline tail could extend beyond the visible burst.

### 3. Line blast and special-combination episode

#### Level 3 vertical beam (video 4:06.78–4:07.57)

- Motion begins at 246.783 s; near-white pixel fraction (all RGB > 220) rises above 1.5% at 246.917 s, peaks at 10.0% around 247.100 s, and falls below 1.5% by 247.533 s.
- Measured luminous beam episode: **~0.62 s** (246.92→247.53), consistent with `lineblast_white_vertical` particle timing **0.05 s delay + 0.6 s TTL = 0.65 s**. The package also contains `line_blast_{0..10}` timelines ending at 1.167 s and `line_blast_full` ending at 1.667 s; their trigger events run from 0.083 s to 0.967 s. The recording does not establish which timeline variant selected the visible beam.

#### Level 1 two-stage special combo (video 0:54.45–0:56.15)

- First burst at 54.45 s; second burst at 55.25 s (≈0.80 s apart); long horizontal/vertical beams are visible from ~55.40 s and fade by ~56.00 s; debris/refill settles by ~56.15 s.
- Total episode from first burst to stationary: **~1.70 s**. This is consistent with the `striped_wrapped_*_combination` timeline **1.8 s** and its two `EffectTrigger`s at **0.083 s** and **0.917 s** (0.833 s apart). Exact combo type/colour is inferred, not confirmed from video.

### 4. White blocker clearing (level 2, video 1:39.8–1:41.2)

- Board is stationary until ~100.00 s; clear motion starts at 100.05 s; near-white area peaks at ~100.35 s; burst/refill activity returns to the post-clear baseline by ~101.05 s.
- Measured episode: **~1.0 s** (100.05→101.05). Resource cross-check: `SwitcherClearChocolate` maximum delayed particle envelope **1.025 s** (`ChocolateBreak_rice` 0.025 + 1.0 s). The visual white blockers are consistent with the chocolate/frosting particle family; the exact blocker variant is not established from the video alone.

### 5. Frame-by-frame creation, crossover and chained-booster pacing (follow-up)

- **Color Bomb creation (`B-47Lh8ylvs`, 60 fps, source 46.8–48.02 s):** first swap/selection motion at 46.850 s; matched orange row turns pale/ghosted at 46.967 s; Color Bomb first visible at anchor at 47.017 s and solid by 47.050 s (+0.167–0.20 s from motion start); creation flash starts 47.067 s; bright burst peaks 47.233–47.267 s; particles/refill continue to ~47.85 s; board stationary at 48.017 s (about **1.17 s** total, **1.05 s** from ghosting).
- **Wrapped creation (`B-47Lh8ylvs`, 60 fps, source 49.4–50.1 s):** selection/swap 49.50–49.60 s; pale/ghost match at 49.633 s; purple creation flash at 49.683–49.70 s (+0.18–0.20 s from swap start); refill/settle to ~50.10 s (about **0.60 s** total).
- **Color Bomb + Striped (`ref-cb-stripe.mp4`, 30 fps, source 18.6–22.0 s):** at 18.600 s target green candies are plain; by 18.700 s (before lightning) every target green candy is visibly converted to an alternating horizontal/vertical striped sprite; lightning starts 18.733 s; near-white peak 18.867–18.900 s; overlapping converted-stripe beam waves run 18.93–20.60 s with transformed sprites persisting until they explode; refill and cleanup finish around 21.9–22.0 s (**~3.2 s** from onset). No long idle gap occurs between lightning and converted activations; converted-beam cadence is of order 0.1–0.2 s, consistent with the project's 0.16 s activation stagger.
- **Striped + Wrapped (`ref-striped-wrapped.mp4`, 30 fps; King Community channel `4ea9s8DbBqs` + King-published Candy Crush Saga Official `RSBGH2-pyJ0`, plus third-party clips `OM98OM0adwM`, `dSfiVKw9mBA`, `G4KxwX2yb0w`):** official 2013 clip `RSBGH2-pyJ0` shows a merged giant striped/wrapped candy (~7.0–7.6 s), line-beam waves (~7.7–9.3 s), and a later cascade. Classic/reverted combo is one pass. Old segment 9.6–12.3 s: giant blue/white merged candy 9.7–9.9 s, burst 10.0 s, three horizontal row beams 10.1–10.6 s, three vertical column beams 10.7–11.2 s, settle ~11.4 s; later cascade 12.0 s. New 2023 test segment 16.6–18.3 s: adjacent orange stripes+orange wrapped merge into a giant orange wrapped candy 16.7–16.9 s, burst 17.0 s, simultaneous three-column + three-row bands 17.1–17.5 s, refill/settle 17.6–18.2 s. King's 414875 announcement says the test changed the combo from sequential to simultaneous blasts; threads 415382/417003 say the old sequential behavior returned. The action at 18.9–19.9 s is a separate cascade/action, not a second combo phase. Third-party clip `dSfiVKw9mBA`: giant blue/white merge 8.53–9.33 s, burst 9.33 s, vertical column beams 9.73–10.4 s, horizontal row beams 10.47–10.8 s, refill 10.8–11.3 s (order follows striped orientation).
- **Fish combos (current 2025 King Community rework + Fandom current rules):** King Community "You Asked, We Listened – The Fish Just Got Better!" (discussion 494375, Apr 14 2025, updated Jun 6 2025) says Fish matched with Striped or Wrapped now target helpful spots/blockers, and Fish+Wrapped gives a **bigger 5×5 blast**. Fandom Jelly Fish combinations (retrieved 2026-12-28) specifies the current matrix: Fish+Striped is a single striped fish that applies one stripe effect instantly at its target without converting the target; Fish+Wrapped is a single wrapped fish that explodes in a single 5×5 blast at its target; Fish+Fish creates 3 fish; Fish+Colour Bomb turns all other same-color candies into fish and activates them once (no three-way split). King-published Crush & Tell Ep. 4 (`gXUGBIezRV4`, 2025-12-04) and PocketGamer describe Fish 3.0 board evaluation/retargeting. Historical 2014 `lI-UIbYeRHo` ("Wrapped fish") shows the old target-conversion behavior, now superseded. Current project: Fish+Striped sends one fish and applies one stripe; Fish+Wrapped sends one fish and applies one 5×5 blast; Fish+Fish sends three fish; no target conversion.
- **Chained boosters (`7NMXDtCgv0Y` YouTube Short, 30 fps, 5.0–8.0 s):** chain begins at 5.933 s; visible burst/cascade peaks occur at 5.967, 6.167, 6.333, 6.633, 6.933, 7.133 and 7.400 s (roughly 0.17–0.30 s apart), with overlapping beams/particles decaying to ~8.0 s; a separate cascade begins at 8.70 s. Project `cascadeStaggerSeconds = 0.26 s` sits in this observed band, but explicit causal delays must not be stacked with it.
- **App comparison after fixes:** fixed Chromium captures show Color Bomb creation reveal at ~0.22 s after swap motion (previously ~0.59 s), cascade-created stripe activation ~0.42 s after its reveal, Color Bomb + Striped target red candies all resynced to horizontal/vertical striped sprites at swap completion (~0.41–0.51 s in the capture) before the bomb burst, wrapped + striped merging a giant candy at the destination then running sequential 3-line phases in striped-partner orientation order, current fish + wrapped sending one fish and clearing a single 5×5 area at the target without target conversion (`/tmp/cc-current-fish-wrapped-sheet.png`, not committed), and current fish + striped sending one fish and clearing one horizontal row at the target (`/tmp/cc-current-fish-striped-sheet.png`, not committed); captures not committed. Remaining differences: Color Bomb + Striped wave count depends on converted-candy count; giant wrapped art is the wrapped candy sprite scaled up rather than a bespoke striped-wrapped composite; Fish 3.0 exact targeting/retargeting weighting is approximate; combo popup/audio timing is generic. Other current combos verified against current Fandom/King sources: Color Bomb + Wrapped converts same-color candies (including specials/overlay-locked ordinary candies) to wrapped and activates them; Color Bomb + Color Bomb clears all cells; Color Bomb + Fish converts same-color candies to fish and activates once; Wrapped + Wrapped gives two 5×5 blasts; Striped + Striped gives a row+column cross regardless of stripe direction; Fish + Fish creates three fish.

## Interpretation and limits

- **Observed:** ordinary clear and striped/wrapped creation bursts are implemented as particle effects; special combos and line blasts are timeline-driven sprite scenes; color bomb and fish objects use Spine skeletons layered with timelines; transform clips cover spawn/nudge/bounce/invalid-move behaviour.
- **Additional direct observation (selection):** frame 277.75 s of the public 2025 recording shows the selected candy with a circular white/cyan ring drawn behind the candy on the board/tile layer; the moving candy passes in front of it. This is a recording-specific observation, not a version-pinned rule. The current repository now matches that shape and layer ordering in `CellLayerArt`.
- **Direct-input rule:** King's [Controls](https://candycrush.zendesk.com/hc/en-us/articles/360000750278-Controls-how-to-switch-and-match-candies) and [Color Bomb](https://candycrush.zendesk.com/hc/en-us/articles/13940218109469-Learn-all-about-the-Color-Bomb) articles describe matching swaps and Color Bomb + regular color clearing; [Tap & Swipe Special Candies](https://candycrush.zendesk.com/hc/en-us/articles/36873468198429-New-ways-to-tap-and-swipe-Special-Candies) describes direct tap/swipe activation as a limited test feature. The project adopts the classic rule in the rule ledger.
- **Derived:** `max(keyTime) / speed` durations for transform clips; particle envelopes from `extraStartDelay + TimeToLive`; Spine durations from JSON key times.
- **Inference:** visual episode-to-resource mapping in the video is plausible where durations match (e.g., clear particles ~1.1 s, line-beam ~0.65 s, striped+wrapped combo ~1.8 s), but the video’s build/platform is unknown and the client may select revamp or alternate resources not visible from filenames alone.
- **Not established:** exact easing curves of the swap/fall; whether animation callbacks gate any logical state; input acceptance during particles/fall (C01–C03); exact RNG/refill distribution; current-client parity.
- **Limits:** video is 60 fps and was likely re-encoded by a third-party uploader; timestamps have one-frame uncertainty. A public recording has no internal state access and no visible client/version metadata. Static resource parsing did not execute the native engine.

## Next experiments

1. Capture a recording from a known client build (version/platform visible or recorded in metadata) at 120 fps or higher, including touch coordinates and the full board before/after each action.
2. Repeat isolated striped-creation, wrapped-creation, color-bomb-creation, line-blast and invalid-swap cases across swipe directions and with/without blockers.
3. Decode or inspect the native runtime’s resource-loading and animation update path to confirm `speed` semantics, timeline selection (`line_blast_0..10` vs `full`), and whether `candy_spawn_candy` is actually played on refill in this variant.
4. Only after a reviewer approves a variant and an evidence-backed rule, consider changing the provisional `0.12` s / `0.14` s presentation timings in `docs/implementation/03-presentation-and-input.md`; do not treat this note as approval.
