# Campaign levels 101–200

Ten groups of ten original 8×8 boards use five colors. Each group combines three color orders, three Light up boards and four mixed objectives. The patterns move from central clusters and diagonal bands to rings and corner pockets. The final board in each group combines layered jelly, frosting and turtles.

The greedy agent played 100 calibration and 100 evaluation seeds per level. The two splits start at the level seed and the level seed plus 1,000,000. The target for this stretch was 15–50% wins, with some harder boards around 10–15%. These rates measure simulated play. The campaign-wide assessment still uses its existing 20–90% bounds.

Mean win rates were 36.12% on calibration seeds and 35.96% on evaluation seeds. Evaluation wins ranged from 9% to 50%. Levels 166, 186 and 190 were the hardest at 9%. Level 190 had the lowest calibration rate at 6%. Eleven levels fall below the campaign-wide 20% floor on at least one split.

Every new level passed the structural checks and produced a legal, match-free opening at its campaign seed.

| Level | Group | Moves | Color order | Jelly layers | Frosting layers | Turtles | Calibration | Evaluation |
|---:|---|---:|---|---:|---:|---:|---:|---:|
| 101 | Orchard | 13 | red 34 | 0 | 8 | 0 | 39% | 36% |
| 102 | Orchard | 26 | — | 60 | 0 | 0 | 45% | 43% |
| 103 | Orchard | 20 | purple 30 | 58 | 8 | 0 | 42% | 38% |
| 104 | Orchard | 25 | blue 34 | 0 | 12 | 0 | 42% | 48% |
| 105 | Orchard | 24 | — | 76 | 0 | 0 | 38% | 34% |
| 106 | Orchard | 33 | red 30 | 72 | 10 | 0 | 28% | 41% |
| 107 | Orchard | 15 | green 34 | 0 | 14 | 0 | 36% | 36% |
| 108 | Orchard | 31 | — | 84 | 0 | 0 | 39% | 28% |
| 109 | Orchard | 28 | blue 30 | 76 | 12 | 0 | 42% | 38% |
| 110 | Orchard | 36 | yellow 26 | 82 | 14 | 0 | 32% | 24% |
| 111 | Harbor | 21 | blue 34 | 0 | 8 | 0 | 47% | 41% |
| 112 | Harbor | 23 | — | 60 | 0 | 0 | 38% | 28% |
| 113 | Harbor | 26 | red 30 | 58 | 8 | 0 | 38% | 36% |
| 114 | Harbor | 15 | green 34 | 0 | 12 | 0 | 48% | 48% |
| 115 | Harbor | 27 | — | 76 | 0 | 0 | 40% | 42% |
| 116 | Harbor | 34 | blue 30 | 72 | 10 | 0 | 29% | 28% |
| 117 | Harbor | 23 | yellow 34 | 0 | 14 | 0 | 50% | 45% |
| 118 | Harbor | 26 | — | 84 | 0 | 0 | 50% | 44% |
| 119 | Harbor | 27 | green 30 | 76 | 12 | 0 | 43% | 44% |
| 120 | Harbor | 28 | purple 26 | 82 | 14 | 0 | 42% | 45% |
| 121 | Lanterns | 14 | green 34 | 0 | 8 | 2 | 41% | 47% |
| 122 | Lanterns | 27 | — | 60 | 0 | 0 | 36% | 44% |
| 123 | Lanterns | 24 | blue 30 | 58 | 8 | 2 | 36% | 44% |
| 124 | Lanterns | 22 | yellow 34 | 0 | 12 | 2 | 40% | 45% |
| 125 | Lanterns | 19 | — | 76 | 0 | 0 | 32% | 43% |
| 126 | Lanterns | 30 | green 30 | 72 | 10 | 2 | 41% | 45% |
| 127 | Lanterns | 16 | purple 34 | 0 | 14 | 2 | 50% | 48% |
| 128 | Lanterns | 34 | — | 84 | 0 | 0 | 23% | 30% |
| 129 | Lanterns | 28 | yellow 30 | 76 | 12 | 2 | 39% | 49% |
| 130 | Lanterns | 31 | red 26 | 82 | 14 | 2 | 31% | 30% |
| 131 | Terraces | 22 | yellow 34 | 0 | 9 | 3 | 45% | 41% |
| 132 | Terraces | 23 | — | 58 | 0 | 0 | 39% | 39% |
| 133 | Terraces | 24 | green 30 | 57 | 9 | 3 | 37% | 41% |
| 134 | Terraces | 24 | purple 34 | 0 | 13 | 3 | 46% | 50% |
| 135 | Terraces | 33 | — | 74 | 0 | 0 | 20% | 14% |
| 136 | Terraces | 35 | yellow 30 | 72 | 11 | 3 | 16% | 17% |
| 137 | Terraces | 27 | red 34 | 0 | 15 | 3 | 50% | 44% |
| 138 | Terraces | 26 | — | 79 | 0 | 0 | 41% | 45% |
| 139 | Terraces | 27 | purple 30 | 75 | 13 | 3 | 38% | 42% |
| 140 | Terraces | 40 | blue 26 | 64 | 8 | 3 | 37% | 45% |
| 141 | Glasshouse | 17 | purple 34 | 0 | 9 | 3 | 42% | 36% |
| 142 | Glasshouse | 31 | — | 57 | 0 | 0 | 22% | 21% |
| 143 | Glasshouse | 25 | yellow 30 | 56 | 9 | 3 | 38% | 44% |
| 144 | Glasshouse | 30 | red 34 | 0 | 13 | 3 | 45% | 36% |
| 145 | Glasshouse | 26 | — | 71 | 0 | 0 | 42% | 36% |
| 146 | Glasshouse | 38 | purple 30 | 68 | 11 | 3 | 8% | 10% |
| 147 | Glasshouse | 18 | blue 34 | 0 | 15 | 3 | 39% | 44% |
| 148 | Glasshouse | 34 | — | 80 | 0 | 0 | 22% | 24% |
| 149 | Glasshouse | 29 | red 30 | 72 | 13 | 3 | 30% | 37% |
| 150 | Glasshouse | 34 | green 26 | 79 | 15 | 3 | 32% | 32% |
| 151 | Caverns | 22 | red 34 | 0 | 9 | 3 | 44% | 30% |
| 152 | Caverns | 23 | — | 56 | 0 | 0 | 41% | 45% |
| 153 | Caverns | 23 | purple 30 | 56 | 9 | 3 | 34% | 40% |
| 154 | Caverns | 27 | blue 34 | 0 | 13 | 3 | 37% | 49% |
| 155 | Caverns | 31 | — | 75 | 0 | 0 | 43% | 36% |
| 156 | Caverns | 26 | red 30 | 70 | 11 | 3 | 28% | 40% |
| 157 | Caverns | 18 | green 34 | 0 | 15 | 3 | 33% | 47% |
| 158 | Caverns | 33 | — | 81 | 0 | 0 | 39% | 38% |
| 159 | Caverns | 37 | blue 30 | 72 | 13 | 3 | 14% | 23% |
| 160 | Caverns | 39 | yellow 26 | 79 | 15 | 3 | 20% | 13% |
| 161 | Tidal pools | 18 | blue 34 | 0 | 10 | 4 | 35% | 46% |
| 162 | Tidal pools | 31 | — | 56 | 0 | 0 | 30% | 23% |
| 163 | Tidal pools | 18 | red 30 | 58 | 10 | 4 | 36% | 37% |
| 164 | Tidal pools | 22 | green 34 | 0 | 14 | 4 | 43% | 40% |
| 165 | Tidal pools | 24 | — | 73 | 0 | 0 | 37% | 35% |
| 166 | Tidal pools | 38 | blue 30 | 68 | 12 | 4 | 17% | 9% |
| 167 | Tidal pools | 17 | yellow 34 | 0 | 16 | 4 | 45% | 39% |
| 168 | Tidal pools | 33 | — | 81 | 0 | 0 | 31% | 39% |
| 169 | Tidal pools | 24 | green 30 | 71 | 14 | 4 | 47% | 41% |
| 170 | Tidal pools | 38 | purple 26 | 80 | 16 | 4 | 12% | 18% |
| 171 | Clockwork | 15 | green 34 | 0 | 10 | 4 | 45% | 47% |
| 172 | Clockwork | 22 | — | 58 | 0 | 0 | 39% | 38% |
| 173 | Clockwork | 31 | blue 30 | 55 | 10 | 4 | 16% | 20% |
| 174 | Clockwork | 20 | yellow 34 | 0 | 14 | 4 | 43% | 37% |
| 175 | Clockwork | 29 | — | 74 | 0 | 0 | 36% | 29% |
| 176 | Clockwork | 32 | green 30 | 67 | 12 | 4 | 38% | 28% |
| 177 | Clockwork | 18 | purple 34 | 0 | 16 | 4 | 39% | 40% |
| 178 | Clockwork | 29 | — | 83 | 0 | 0 | 38% | 26% |
| 179 | Clockwork | 31 | yellow 30 | 73 | 14 | 4 | 18% | 20% |
| 180 | Clockwork | 31 | red 26 | 80 | 16 | 4 | 35% | 30% |
| 181 | Snowfields | 16 | yellow 34 | 0 | 10 | 4 | 48% | 49% |
| 182 | Snowfields | 29 | — | 56 | 0 | 0 | 23% | 23% |
| 183 | Snowfields | 23 | green 30 | 52 | 10 | 4 | 49% | 41% |
| 184 | Snowfields | 23 | purple 34 | 0 | 14 | 4 | 49% | 45% |
| 185 | Snowfields | 30 | — | 72 | 0 | 0 | 40% | 43% |
| 186 | Snowfields | 39 | yellow 30 | 68 | 12 | 4 | 14% | 9% |
| 187 | Snowfields | 15 | red 34 | 0 | 16 | 4 | 42% | 41% |
| 188 | Snowfields | 31 | — | 82 | 0 | 0 | 27% | 35% |
| 189 | Snowfields | 24 | purple 30 | 75 | 14 | 4 | 49% | 43% |
| 190 | Snowfields | 42 | blue 26 | 79 | 16 | 4 | 6% | 9% |
| 191 | Constellation | 17 | purple 34 | 0 | 11 | 5 | 44% | 44% |
| 192 | Constellation | 26 | — | 56 | 0 | 0 | 30% | 23% |
| 193 | Constellation | 32 | yellow 30 | 56 | 11 | 5 | 30% | 29% |
| 194 | Constellation | 18 | red 34 | 0 | 15 | 5 | 47% | 44% |
| 195 | Constellation | 23 | — | 74 | 0 | 0 | 50% | 36% |
| 196 | Constellation | 28 | purple 30 | 71 | 13 | 5 | 33% | 33% |
| 197 | Constellation | 27 | blue 34 | 0 | 17 | 5 | 46% | 47% |
| 198 | Constellation | 29 | — | 82 | 0 | 0 | 38% | 34% |
| 199 | Constellation | 36 | red 30 | 70 | 15 | 5 | 31% | 32% |
| 200 | Constellation | 29 | green 26 | 76 | 17 | 5 | 37% | 43% |
