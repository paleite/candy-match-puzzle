# Campaign extension: levels 41–60

Original 8×8 layouts. Existing levels 1–40 and IDs remain unchanged. The independently added main campaign levels 21–40 take precedence; these additional designs are renumbered to 41–60. The design alternates color orders, excavation, jelly and mixed objectives, with four turtle levels. No reference tile maps were copied. The existing map and persistence derive their behavior from the campaign array.

The initial extension had several trivially easy levels and one zero-win sampled level (Level 58 with 44 frosting layers). Difficulty tuning reduced move limits on over-easy levels and simplified Level 58's side-rampart frosting to 8 layers at 30 target candies, while retaining each level's shape and objective family.

| Level | Design | Moves | Colors | Cells | Color target | Jelly layers | Frosting layers | Turtles |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 41 | Edge excavation | 12 | 4 | 52 | 36 | 0 | 12 | 0 |
| 42 | Twin channels | 27 | 5 | 60 | 0 | 48 | 0 | 0 |
| 43 | Turtle nursery | 11 | 4 | 64 | 28 | 0 | 18 | 8 |
| 44 | Frosted core | 23 | 5 | 64 | 30 | 48 | 20 | 0 |
| 45 | Diamond clearing | 14 | 4 | 40 | 0 | 40 | 0 | 0 |
| 46 | Frost pillars | 24 | 5 | 64 | 38 | 0 | 28 | 0 |
| 47 | Twin bays | 28 | 5 | 56 | 0 | 52 | 0 | 0 |
| 48 | Turtle terrace | 10 | 4 | 64 | 24 | 24 | 12 | 8 |
| 49 | Split fortress | 30 | 5 | 56 | 32 | 0 | 36 | 0 |
| 50 | Jelly perimeter | 25 | 5 | 64 | 0 | 76 | 0 | 0 |
| 51 | Color bridge | 12 | 4 | 48 | 48 | 0 | 0 | 0 |
| 52 | Lower jelly field | 28 | 5 | 64 | 0 | 64 | 12 | 0 |
| 53 | Turtle garden | 22 | 5 | 64 | 30 | 0 | 24 | 12 |
| 54 | Hourglass jelly | 16 | 4 | 48 | 0 | 64 | 0 | 0 |
| 55 | Frosted basin | 29 | 5 | 64 | 36 | 40 | 24 | 0 |
| 56 | Recovery terrace | 8 | 4 | 60 | 32 | 0 | 8 | 0 |
| 57 | Turtle mosaic | 27 | 5 | 64 | 0 | 40 | 12 | 4 |
| 58 | Side ramparts | 30 | 5 | 60 | 30 | 0 | 8 | 0 |
| 59 | Jelly blanket | 27 | 5 | 64 | 28 | 80 | 8 | 0 |
| 60 | Finale | 28 | 5 | 60 | 36 | 84 | 20 | 0 |

Validation after tuning: all 60 campaign levels pass schema, reachability/DAG, connectivity, match-geometry and opening generation checks; structural diagnostics report zero warnings. With 100 calibration and 100 evaluation seeded simulator runs per level, all levels 41–60 are solvable (win rates 28%–84%, no level above 90%). Browser campaign map verification rendered all 60 level buttons (`1 of 60 levels unlocked`, level 1–60); no engine changes or new tests.
