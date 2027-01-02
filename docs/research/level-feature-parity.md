# Candy Crush level feature parity audit

Status: research / inspiration reference. The extracted level database was used locally to characterize what the shipped game contains and to target the opening 20-level campaign. No King level data, tile maps, or extracted assets are copied into the repository or runtime. The campaign layouts in `src/levels/campaign.ts` are original 8×8 designs.

## Source and method

- APK: the mirror-provided Candy Crush Saga **1.339.0.2** bundle documented in [animation-resources.md](animation-resources.md) (base APK SHA-256 `208ecb80f2e35857db57351bfe1543b9d5b4852281df51d17bbf985eaf71d5fd`).
- Level bundle: `assets/res_output/bundled/ccsm_levels` inside the extracted APK, specifically:
  - `assets/levels_batched/levels_batched.db` — SQLite 3 database, 43,859,968 bytes, SHA-256 `de3350a62a9f426bbce3cc789c648774a84ec77eb9245a5d893270be08b8b236`.
  - Single table `batched_levels(ordinal INTEGER PRIMARY KEY, level_data BLOB)` with **23,765 rows**. Every blob parsed as UTF-8 JSON.
  - `package.index` maps additional individual `.txt` files; those were not needed for the aggregate scan.
- For each row, the JSON keys, `gameModeName`, `numberOfColours`, `moveLimit`, `scoreTargets`, `levelType`, `boardRows`/`boardColumns`, `tileMap` dimensions, side-feature fields, `_itemsToOrder` presence/shape, and tile-token lengths were counted. Tile-map tokens were split into 3-digit components for structural counts only; individual tile-code semantics were not fully decoded and are not claimed below.
- This is an aggregate audit of bundled definitions, not a claim that all 23,765 are reachable in the live campaign or that the database matches the current server state.

## Aggregate inventory (observed from the bundle)

| Field | Observed distribution |
|---|---|
| Level definitions | 23,765 |
| `tileMap` dimensions | 9×9: 23,755 (99.96%); 11×9: 10 (0.04%) |
| `moveLimit` | min 14, max 37, median 20, mean 20.49 |
| `numberOfColours` | 2: 36; 3: 870; 4: 10,152; 5: 12,659; 6: 48 |
| `scoreTargets` | present on all 23,765 levels; always a 3-element array |
| Unique JSON keys | 89 across all rows |
| Tile-token shape | 3 to 42 characters; 1 to 14 three-digit components per token |
| `gameModeName` | 10 distinct strings (table below) |
| `levelType` tags | `Excavation` 11,312; `Explosive` 9,547; `Sniping` 4,096; `Endurance` 3,566; `LimitedPlaySpace` 1,774; `Puzzle` 1,330 (multiple tags per level) |

### Game modes

| `gameModeName` | Count |
|---|---:|
| Light up | 4,867 |
| Order | 4,177 |
| Jelly Order | 3,737 |
| Jelly Drop down | 3,281 |
| Order Drop Down | 2,666 |
| Drop down | 2,409 |
| Rainbow Rapids Jelly | 807 |
| Rainbow Rapids Order | 795 |
| Rainbow Rapids | 725 |
| Rainbow Rapids Drop Down | 301 |

### Notable side-feature fields present in levels

| Field | Levels with field | Share |
|---|---:|---:|
| `tileMap` | 23,765 | 100% |
| `levelType` | 23,132 | 97.3% |
| `portals` | 11,545 | 48.6% |
| `_itemsToOrder` | 11,375 | 47.9% |
| `stripedCandySpawn` | 9,944 | 41.8% |
| `ingredients` | 8,657 | 36.4% |
| `cannons` | 7,985 | 33.6% |
| `gates` | 7,926 | 33.4% |
| `wrappedCandySpawn` | 7,082 | 29.8% |
| `fishSpawn` | 5,653 | 23.8% |
| `orlocks` | 5,840 | 24.6% |
| `licoriceSpawn` | 4,659 | 19.6% |
| `colorBombSpawn` | 4,092 | 17.2% |
| `tileGroups` | 4,522 | 19.0% |
| `rainbowRapidsTargets` | 2,628 | 11.1% |

Other schema fields include mine/candy spawn controls (`luckyCandy*`, `mysteryCandy*`, `chameleonCandy*`, `pepperCandy*`, `shield*`, `fallingIcing*`, `evilSpawner*`, `mulockCandy*`, `ammoCannons`, `candyCobras`, `candyBars`), ingredient limits, extra-move controls, time-candy controls, and moon-struck fields. Jelly, frosting, chocolate and similar board layers are encoded inside `tileMap` composite tokens rather than as separate top-level arrays in this schema.

## Parity comparison with this repository

> Historical research snapshot: the table below records the pre-adapter comparison of the 8×8 campaign engine against the bundle. The canonical engine and adapter implementation status is recorded under [Canonical engine and adapter (2027-01-02)](#canonical-engine-and-adapter-2027-01-02).

| Area | Shipped levels | Current repository | Verdict |
|---|---|---|---|
| Board geometry | 9×9 overwhelmingly; 10 levels are 11×9 | `size = 8`, 64-cell board and arrays; fixed 8×8 grid | **Incompatible** — real levels cannot be loaded without a 9×9 engine/schema change |
| Objectives / modes | 10 mode combinations built around Light up, Order, Jelly, Drop down, Rainbow Rapids | `LevelSchema` has `targetColor`, `targetCount`, jelly, frosting; `ObjectiveState` tracks target-color count, jelly layers and frosting layers | **Major gap** — no Light up, Order, Drop-down/ingredient or Rainbow Rapids objective model |
| Colors per level | 2–6 colors; 4 and 5 dominate | Six nonnegative `weights` with at least two positive; opening 20 use 6 four-color levels and 14 five-color levels | **Partial** — reduced-color boards are representable; no explicit `numberOfColours` field |
| Move limits | 14–37, median 20 | Opening 20 use 10–30 moves after difficulty tuning; schema allows 1–100 | **Adapted** — reference-inspired pacing, tuned to avoid trivial wins |
| Score thresholds | 3-element `scoreTargets` on every level | `starThresholds` is a 2-element tuple; one star is awarded for any win | **Gap** — no per-level one-star score threshold |
| Special spawning / spawners | `stripedCandySpawn`, row/column stripe spawn, `wrappedCandySpawn`, `fishSpawn`, `colorBombSpawn`, etc. | Specials are created only by match rules; `spawnDispensers` spawns basic candies only | **Gap** |
| Portals / transport | `portals` on 48.6% of levels | `Topology` has edges with `kind: 'portal'` and transport support | **Partial** — transport primitive exists, but no shipped-level portal schema/importer or portal semantics proof |
| Ingredients / Drop down | `ingredients` on 36.4%; Drop down modes total 8,657 levels | No ingredient model, no drop-down objective | **Gap** |
| Cannons / gates | `cannons` on 33.6%; `gates` on 33.4% | `topology.dispensers` and transport edges only; no cannons/gates | **Gap** |
| Blockers / layers | Composite `tileMap` tokens plus side fields (`licoriceSpawn`, `orlocks`, `fallingIcing*`, `shield*`, etc.) | Explicit arrays: jelly 0–2, frosting 0–5, chocolate boolean, overlay 0–2, licorice boolean | **Partial** — some blocker concepts exist; tile-code mapping and other blocker/spawner types are missing |
| Level catalogue | 23,765 bundled definitions | 100 original 8×8 levels in `src/levels/campaign.ts` (20 opening reference-inspired + 20 second-arc + 20 third-arc + 20 fourth-arc levels) | **Adapted** — inspired objective/color/move/blocker distribution; original layouts, not parity fixtures |

## Applied to the opening 20-level campaign

The first 20 reference levels use three mode families: 10 `Order`, 7 `Light up`, and 3 `Jelly Order`; 6 are four-color and 14 are five-color; moves range from 15 to 30. Their tile maps also show jelly-like layers (`003`/`004`), layered frosting-like tiles (`019`–`023`), shaped boards, and special-spawner side fields on 7 levels.

`src/levels/campaign.ts` translates that progression into original 8×8 content:

- **Objectives:** `Order` levels use a target-color count, frosting layers, or both; Level 2 is a frosting-only order inspired by the reference's blocker objective and tuned to 37 layers. `Light up` levels use jelly layers; `Jelly Order` levels combine jelly, frosting and a target-color count. Frosting layers are required by this engine's objective tracker when present. This preserves the reference mode distribution (10/7/3) within the current objective model.
- **Color distribution:** 6 levels use four active colors and 14 use five, with equal weights among active colors and `0` weights for unused colors. `createGame` now makes more bounded deterministic attempts when searching for a match-free opening; four-color boards otherwise fail too often.
- **Move distribution:** after the difficulty pass, opening levels use 7–30 moves with mostly 13–28. Level 1 uses 7 moves and 45 target candies; the short Light-up outlier is 15 moves.
- **Features:** each level mirrors the direct reference level's feature family and scaled density: boards use original shaped 8×8 playable masks, jelly layers and frosting layers 1–5. The `003`/`004` → jelly and `019`–`023` → frosting mapping is an inferred inspiration aid; no shipped tile-map layout is copied. Special spawner fields (`stripedCandySpawn`, `wrappedCandySpawn`, `colorBombSpawn`, etc.) remain unsupported and are documented gaps rather than hidden mechanics.
- **Validation:** all 20 levels pass `LevelSchema`, topology reachability and DAG validation, and opening-board generation; seeded simulator calibration runs for every level without failed openings, with denser jelly and blocker boards expectedly harder for the heuristic policy.
- **Structural alignment pass:** all 20 levels now have one connected playable component, every playable cell lies on a normal 3+ line, and no jelly or frosting cell requires specials; `pnpm difficulty -- --runs 100` reports no structural warnings. Shaped and ring boards were redrawn on original 8×8 masks so objectives follow contiguous match geometry:
  - Level 5 is a contiguous 36-cell rounded board on six rows with 56 layered jelly units (reference: 37 cells, 21 jelly cells, 15 moves, 4 colors), replacing the disconnected central island; its greedy win rate is 84%/86%.
  - Level 2 uses 37 layered frosting units (reference: 25 blocker cells/layers); Level 3 uses 40 cells with 44 target/frosting units (reference: 42 cells, 46 blocker layers).
  - Light-up and Jelly Order layers track reference totals: Level 6 58 jelly layers (reference 58), Level 7 39 total layers (reference 39), Level 9 30 (29), Level 12 60 full-board jelly (63), Level 13 60 jelly + 10 frosting (reference 62 + 10), Level 15 72 (reference 71), Level 16 90 jelly + 33 target (reference 90 + 33), Level 18 76 (reference 76), and Level 19 52 jelly + 10 frosting (reference 52 + 10).
  - Order levels 10 and 17 use 82 and 83 combined target/frosting units rather than the reference 88/82 pure blocker layers: the project engine lacks reference special spawners, and a pure blocker-layer approximation collapsed to about 1–4% greedy wins.
  - Level 14 uses 40 combined units (24 target + 16 frosting) with the hourglass board; pure 24-layer frosting plus target produced a 32–36% outlier.
- **Difficulty profile after tuning (100 calibration / 100 evaluation greedy runs):** all 20 levels are solvable in both splits; standard levels sit around 60–90% win rates, with deliberate challenge spikes at Level 10 (30%/24%), Level 17 (29%/31%) and Level 19 (36%/23%). These are advisory measurements, not King parity claims.

## Second arc: levels 21–40

The campaign now continues with 20 original second-arc levels (`level-21` through `level-40`) in `src/levels/campaign.ts`. They use only implemented 8×8 mechanics and remain original designs inspired by the campaign’s progression rather than copied tile maps:

- **Objectives:** 7 Order levels (`21`, `23`, `25`, `28`, `31`, `34`, `37`), 6 Light-up levels (`22`, `26`, `29`, `32`, `35`, `38`) and 7 Jelly Order levels (`24`, `27`, `30`, `33`, `36`, `39`, `40`).
- **Distribution:** 18 five-color levels and 2 four-color breathers (`34`, `39`); moves range from 19 to 32; shaped boards include hourglass, courtyard, notched, vented, winged, T-shaped and lane layouts; turtles and layered frosting reuse the existing blocker rules.
- **Validation:** all 60 levels pass `LevelSchema`, topology reachability/DAG validation and opening-board generation. `analyzeLevelStructure` reports one connected component, every playable cell on a normal match line, and no jelly or frosting cell requiring specials for levels 21–60.
- **Difficulty profile (100 calibration / 100 evaluation greedy runs on all 60 levels):** all levels are solvable with no level exceeding 90% wins on either split. Second-arc challenge spikes remain at Level 25 (29%/35%), Level 27 (46%/55%), Level 32 (52%/49%), Level 33 (41%/45%), Level 37 (50%/54%) and final Level 40 (54%/55%). These are advisory measurements, not King parity claims.

## Third arc: levels 41–60

The campaign continues with 20 original extension levels (`level-41` through `level-60`) covering edge excavation, twin channels, turtle nursery/terrace/garden/mosaic, frosted cores/pillars/basins, split fortress, jelly perimeter/field/blanket, diamond/hourglass jelly, color bridge and finale designs. Levels 41–60 use the same implemented 8×8 mechanics and original layouts.

- **Difficulty tuning:** the initial extension had several near-100% levels and one zero-win sampled level (Level 58 with 44 frosting layers). The tuning pass reduced moves on over-easy levels and simplified Level 58's side-rampart frosting to 8 layers at 30 target candies.
- **Validation:** all 60 levels pass `LevelSchema`, topology reachability/DAG validation and opening-board generation; structural diagnostics report zero warnings.
- **Difficulty profile (earlier 100 calibration / 100 evaluation greedy snapshot):** every level 41–60 is solvable in both splits, with win rates from 28% (Level 50 evaluation) to 84% (Level 57 evaluation); no level exceeded 90% in that snapshot. Harder levels include Level 47 (53%/48%), Level 49 (48%/43%) and Level 50 (38%/28%). These are advisory measurements, not King parity claims. **Later retuning:** a fresh current-engine run measured Level 57 at 92%/90% at 27 moves; its budget was reduced to 20 moves, where greedy measures 63%/59% and both known human wins still validate. See [Level 57 budget reduction](difficulty-assessment.md#level-57-budget-reduction-2027-01-02).

## Fourth arc: levels 61–100

The campaign continues with 20 original fourth-arc levels (`level-61` through `level-100`) in `src/levels/campaign.ts`, organized as four ten-level arcs of shaped boards, layered jelly/frosting, turtles and mixed order objectives. Mode mix is 14 Order, 12 Light-up and 14 Jelly Order; color mix is 10 four-color levels and 30 five-color levels; moves range from 8 to 34. See [campaign levels 61–100](../implementation/campaign-levels-61-100.md) for the full level table and tuning decisions.

- **Validation:** all 100 levels pass `LevelSchema`, topology reachability/DAG validation and opening-board generation. For levels 61–100, `analyzeLevelStructure` reports one connected component, every playable cell on a normal match line, and no jelly or frosting cell requiring specials.
- **Difficulty profile (100 calibration / 100 evaluation greedy runs on all 100 levels):** every level 61–100 is solvable in both splits, with observed win rates from 22% to 65% and no level outside the 20%–90% bounds. Evaluation arc means are 46.2% (61–70), 50.7% (71–80), 44.3% (81–90) and 46.1% (91–100); Level 100 is 36%/38%. These are advisory measurements, not King parity claims.

## Canonical engine and adapter (2027-01-02)

The parallel prototype runtime is removed. The real game engine and its presentation pipeline now own every supported reference feature through one canonical level model, authoritative domain rules, `GameScreen`, and `PixiBoard`.

- **Geometry and schema:** `Topology` carries dynamic `rows`/`columns` and shaped playable masks; `LevelSchema` supports 8×8 campaign levels, 9×9/11×9 shaped boards, three-element nondecreasing `starThresholds`, explicit `objectives`, `initialPieces`, and validated `features`. Existing 8×8 campaign content and rendering remain unchanged.
- **Modes and objectives:** canonical modes cover Light up, Order, Jelly Order, Drop down, Order Drop Down, Jelly Drop down, Rainbow Rapids, Rainbow Rapids Order, Rainbow Rapids Jelly, and Rainbow Rapids Drop Down. Explicit objectives support `ORDER`, `JELLY`, `INGREDIENTS`, and `RAINBOW_RAPIDS`; the HUD and victory thresholds use the same objective and score authority as resolution.
- **Mechanics and blockers:** Order Locks, Sugar Chests, Magic Mixers, Color Cannons, Conveyor Belts/Gates, Teleporters/Portals, Sour Skulls, Candy Cobras, Wonderful Wrappers, multi-layer frosting, Licorice Locks/Squares, Marmalade, Cake Bombs, Candy Bombs, Falling Icing, all four `tileGroups` families (`gummyRope`, `heavyLayered`, `colorCluster`, `nest`), Lucky/Chameleon/Mystery/Time/Extra Moves/Sugar Key candies, Candy Frog, Moonstruck and Odus/Owl fields, Gummi/Sprinks ingredients and collectors, specials, and ORDER item IDs 1–21 (including special-special combo items 10–15) are implemented in the real domain and rendered as Pixi cell/occupant art.
- **Reference adapter:** `src/levels/reference-adapter.ts` validates reference-shaped input with Zod, decodes layered `tileMap` cells through `src/levels/reference-tilemap.ts` (tokens 000–085 from decompiled `TileMapConstants`), and converts retained fields into a canonical `Level`. It explicitly reports supported, approximate, unsupported, incomplete and excluded fields/tokens/order items/cannon ammo/mixer elements; excluded legacy fields include `shield*`, `candyBars`, `butterscotchBashers`, `levelType`, `randomConfig`, `preferredColors`, `qa`, and `name`.
- **Feature debug levels:** `DEBUG_LEVELS` keeps the existing eight power-up debug levels and adds one dedicated canonical debug level per reference feature and mode, with 8×8 levels matching normal debug sizing and shaped 9×9/11×9 geometry levels using the same responsive board shell/canvas system. `acceptance/debug-levels/debug-levels.acceptance.ts` mounts the real `GameScreen`/`PixiBoard` in Chrome, exercises a smoke swap on every debug level plus campaign Level 1, verifies canvas dimensions/aspect, HUD objectives, board host purity, Pixi feature overlays for representative levels, and an adapted synthetic reference sample through the real UI.

**Automated support audit (2027-01-02):** `pnpm audit:reference-parity` validates all 23,765 local reference rows against the canonical adapter. There is **no all-levels coverage target**; the report counts exact, approximate, unsupported and adaptation-error rows separately. Current result:

| Row classification | Count | Share |
|---|---:|---:|
| Directly supported | 289 | 1.2% |
| Approximate supported | 40 | 0.2% |
| Unsupported | 23,436 | 98.6% |
| Adaptation errors | 0 | 0% |
| Total | 23,765 | 100% |

The unsupported rows are driven by newer/unknown tile tokens (141 distinct token values, 23,365 rows), unsupported side-feature fields such as special spawners and max/spawn controls (19,553 rows), order item IDs above 21 (10,134 rows), unsupported cannon ammo encodings (15,521 rows), and unrecognized Magic Mixer element IDs (1,597 rows). Approximate tile decoding is limited to `054` popcorn → Cake Bomb (938 occurrences) and `024` chocolate spawner → chocolate (175 occurrences); approximate fields are skulls, candy cobras, Rainbow Rapids targets/path approximation, Odus mode flag, and moonstruck weight fields. The audit is read-only and requires the local, git-ignored `reference-levels/levels.jsonl`; exported JSON reports can be written with `--out FILE`.

## What this means for parity checking

1. The canonical adapter and engine can now load and play explicitly supported reference rows rather than rejecting every row on geometry/mode/schema grounds; unsupported fields/tokens are reported without guessing or silently narrowing.
2. The remaining high-frequency gaps are real schema/mechanic gaps, not hidden parity claims: special spawner side fields (`striped*Spawn`, `wrappedCandySpawn`, `fishSpawn`, `colorBombSpawn`, `licoriceSpawn`, etc.), order item IDs above 21, cannon ammo variants beyond token 26/`55–60`, unknown Magic Mixer elements, and newer tile tokens (≥086).
3. Debug levels and the real-browser smoke suite cover the supported feature surface through the actual game UI; campaign and presentation acceptance keep 8×8 behavior unchanged.
4. Raw King level data remains outside the repository. Campaign content remains original layouts; local reference rows are evidence for adapter support checks, not content to ship.

## Limits

- Tile-map tokens 000–085 are decoded from the decompiled `TileMapConstants`; tokens outside that range (including ≥086) are explicitly reported unsupported. The documented approximations (`024`, `053`, `054`, `064`, `065`) and approximate fields are not exact King-parity claims.
- Supported reference rows are a small minority of this bundle; the audit intentionally does not enforce or claim all-levels coverage.
- `gameModeName` strings are recorded as-is; unsupported modes/features are not inferred.
- The bundle includes 23,765 definitions, likely including test or unreleased/QA definitions; no live-server filtering was performed.
- No client observation was performed for this research audit; campaign levels were validated and calibrated through the repository's simulator.
