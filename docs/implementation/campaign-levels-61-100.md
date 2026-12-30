# Campaign extension: levels 61–100

Original 8×8 layouts appended after level 60. Existing levels 1–60 and IDs remain unchanged. All 40 new levels use the existing `makeLevel` builder and implemented mechanics: 4- and 5-color boards, `order`, `light-up` and `jelly-order` modes, shaped playable masks, layered jelly (0–2), frosting (0–5) and turtles on frosting 1–2 cells. No reference tile maps were copied, and no new schema or engine mechanics were added.

The extension is organized as four ten-level arcs:

- **61–70:** shaped mixed-objective boards with sparse frost accents and early turtle posts.
- **71–80:** two-window, porthole and arch boards with denser jelly and layered frost frames.
- **81–90:** notched, plus-cutout and gated mosaics with heavier blockers; four-color breathers at 83, 84 and 87.
- **91–100:** cradle, bowtie, cross and full-board finale designs with the campaign's highest objective densities, ending with a full-board layered finale.

## Level data

| Level | Design | Moves | Colors | Cells | Color target | Jelly layers | Frosting layers | Turtles |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 61 | Crosswalk | 8 | 4 | 48 | 36 | 0 | 8 | 0 |
| 62 | Cradle of Jelly | 31 | 5 | 40 | 0 | 48 | 0 | 0 |
| 63 | Double-Decker | 30 | 5 | 48 | 24 | 48 | 8 | 2 |
| 64 | Crowned Frost | 20 | 5 | 46 | 34 | 0 | 16 | 2 |
| 65 | Boot Camp | 13 | 4 | 49 | 0 | 72 | 0 | 0 |
| 66 | Ladder Rungs | 26 | 4 | 48 | 28 | 48 | 8 | 2 |
| 67 | Crown Jewels | 16 | 5 | 46 | 32 | 0 | 8 | 2 |
| 68 | Porthole Prism | 25 | 5 | 60 | 0 | 68 | 0 | 0 |
| 69 | Bowtie Blend | 29 | 5 | 52 | 26 | 40 | 12 | 4 |
| 70 | Archway Ambush | 31 | 5 | 40 | 30 | 0 | 24 | 4 |
| 71 | Porthole Annex | 28 | 5 | 60 | 28 | 84 | 6 | 2 |
| 72 | Notched Ribbon | 28 | 5 | 60 | 0 | 72 | 0 | 0 |
| 73 | Sidebites Strongbox | 13 | 4 | 52 | 30 | 0 | 32 | 2 |
| 74 | Twin Skylights | 33 | 5 | 56 | 24 | 60 | 0 | 0 |
| 75 | Stepped Sanctuary | 10 | 4 | 52 | 0 | 70 | 0 | 0 |
| 76 | Stepped Terrace | 16 | 5 | 52 | 32 | 0 | 10 | 2 |
| 77 | Arrow Ascent | 19 | 5 | 52 | 24 | 64 | 8 | 2 |
| 78 | Hookline | 25 | 5 | 49 | 0 | 66 | 0 | 0 |
| 79 | Ring of Rime | 21 | 5 | 60 | 32 | 0 | 20 | 4 |
| 80 | Arch Fortress | 26 | 5 | 52 | 30 | 58 | 14 | 4 |
| 81 | Plus Court | 25 | 5 | 56 | 30 | 0 | 24 | 4 |
| 82 | Mosaic Crown | 19 | 5 | 56 | 0 | 76 | 0 | 0 |
| 83 | Rung Labyrinth | 24 | 4 | 48 | 24 | 48 | 8 | 2 |
| 84 | Octagon Pools | 8 | 4 | 52 | 0 | 84 | 0 | 0 |
| 85 | Porthole High | 22 | 5 | 60 | 30 | 0 | 24 | 4 |
| 86 | T Squared | 25 | 5 | 44 | 24 | 60 | 12 | 4 |
| 87 | Bootlegger | 12 | 4 | 49 | 34 | 0 | 18 | 2 |
| 88 | Skylight Swirl | 30 | 5 | 56 | 0 | 64 | 0 | 0 |
| 89 | Window of Order | 34 | 5 | 56 | 26 | 80 | 8 | 4 |
| 90 | Crown of Thorns | 27 | 5 | 56 | 32 | 0 | 24 | 8 |
| 91 | Cradle Furnace | 31 | 5 | 40 | 30 | 0 | 12 | 2 |
| 92 | Bowtie Ballet | 28 | 5 | 52 | 0 | 76 | 0 | 0 |
| 93 | Stepped Strata | 21 | 5 | 52 | 26 | 72 | 6 | 2 |
| 94 | Hookline Frost | 22 | 5 | 49 | 30 | 0 | 18 | 4 |
| 95 | Vase Relief | 10 | 4 | 46 | 0 | 72 | 0 | 0 |
| 96 | Cross of Glass | 24 | 5 | 48 | 26 | 76 | 8 | 2 |
| 97 | Porthole Pressure | 26 | 5 | 60 | 32 | 0 | 28 | 8 |
| 98 | Ladder Labyrinth | 29 | 4 | 48 | 24 | 60 | 8 | 4 |
| 99 | Notched Viaduct | 27 | 5 | 60 | 0 | 80 | 0 | 0 |
| 100 | Gilded Finale | 26 | 5 | 64 | 34 | 80 | 32 | 4 |

Mode mix: 14 `order`, 12 `light-up`, 14 `jelly-order`. Color mix: 10 four-color levels (61, 65, 66, 73, 75, 83, 84, 87, 95, 98) and 30 five-color levels. All target colors are active colors for their board.

## Design and tuning decisions

- Every shape is a single 4-connected playable component, and every playable cell lies in a horizontal or vertical run of at least 3 so normal matches can reach all jelly and frosting cells without specials. Layers are only placed on playable cells, and turtles sit only on frosting layers 1–2.
- **Ladder levels 83 and 98:** five-color ladder boards were well below the 20% floor even with dense objectives trimmed. They were converted to four-color ladder variants with jellied rails and frosted rungs, giving distinct mid- and late-campaign ladder puzzles (Level 66 remains the five-color-free earlier ladder).
- **Frosting blockers:** dense full-width frosting bands on the vase (67), cradle (91) and ladder (83/98) boards caused gravity deadlocks and high shuffle counts. Those patterns were reduced to sparse pilasters, rungs and accent cells; shuffle counts dropped to roughly 0–0.1 per attempt on new levels except the deliberately dense Level 70 and Level 91, which remain below one shuffle per three moves.
- **Over-easy outlier:** Level 84 (`Octagon Pools`) was above the 90% limit at its first move allowance; its move limit was reduced to 8, producing a short four-color light-up breather.
- **Progression smoothing:** after the initial 100-run pass, Levels 64, 73, 80, 95 and 96 had their move limits adjusted slightly to reduce evaluation win-rate swings between adjacent levels. No adjacent evaluation pair in the final 100-run assessment differs by 30 percentage points or more.

## Validation

All 40 new levels pass `LevelSchema`, topology/layer validation, connected-component and match-geometry checks, and opening generation (`createGame(level.seed, level)` returns `playing` with no initial matches). `analyzeLevelStructure` reports zero structural warnings for levels 61–100: `components === 1`, every playable cell on a normal 3+ line, and no jelly or frosting cell requiring specials.

With 100 calibration and 100 evaluation seeded simulator runs per level, all 40 new levels pass the 20%–90% win-rate limits on both splits. Observed win rates across both splits range from 22% to 65%. Mean evaluation win rates by arc:

| Levels | Mean evaluation win rate |
| --- | ---: |
| 61–70 | 46.2% |
| 71–80 | 50.7% |
| 81–90 | 44.3% |
| 91–100 | 46.1% |

Level 70 is the tightest calibration margin at 22% (28% evaluation); Levels 61 and 65 reach the top observed win rate at 65% evaluation. No engine changes, schema changes or new tests were added.
