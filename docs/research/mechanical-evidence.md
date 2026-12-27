# Mechanical evidence and observation protocol

## Current implementation authorization

User decision (2026-12-25): published descriptions and existing repository implementations are sufficient for the initial implementation. Controlled observations are deferred. Historical evidence gates below describe parity uncertainty, not implementation blockers. Record each rule as documented, adopted from prior art, or a provisional design decision. Never label prior art as observed King behavior. Resolve conflicts explicitly before coding the affected rule. Strict observable fidelity remains the target, not a verified claim.


Status: strict fidelity gate remains open. Target: observable Candy Crush Saga behavior in a recorded modern client variant, not proprietary implementation parity.

## Prior art

Selected source excerpts were inspected earlier in this conversation. These are engineering references, not evidence of King behavior.

| Repository / source | Finding | Use |
|---|---|---|
| [Match3 Lab MatchFinder.cs](https://github.com/RizgarOzan/match3-lab/blob/main/packages/com.rizgarozan.match3lab.core/Runtime/MatchFinder.cs) | Union-find merges intersecting runs | Candidate matching algorithm |
| [Match3 Lab resolution ADR](https://github.com/RizgarOzan/match3-lab/blob/main/docs/decisions/0002-resolution-rules.md) | Explicit precedence, bounded shuffle, segment refill, protected new specials | Contract format, not rules parity |
| [Cocos BoardPhysics.ts](https://github.com/AlexKutepov/Match3-algorithm-TS-Cocos-creator/blob/main/assets/Script/Game/Systems/BoardPhysics.ts) | Separate vertical and diagonal passes, coupled to Chip | Algorithm reference only |
| [Match3Solver game.py](https://github.com/Jonathan-R-Diaz/Match3Solver/blob/main/engine/game.py) | Turn-based headless step, special activation | Simulation reference |
| [Match3Toolkit grid.gd](https://github.com/DanielEckmann/Match3Toolkit/blob/main/Match3_Toolkit/scripts/grid.gd) | Configurable mechanics, global WAIT/MOVE states | Mechanics catalogue |
| [match-three-js board.ts](https://github.com/PlaytestersKitchen/match-three-js/blob/master/typescript/src/board.ts) | Recursive shuffle and implicit randomness | Avoid unbounded recursion |
| [Pixi match3-public Board.js](https://github.com/bolotnikov/match3-public/blob/main/src/scripts/game/Board.js) | Tile, field and sprite ownership coupled | Avoid authoritative sprite state |
| [The Royal Crush (2024)](https://downloads.hci.informatik.uni-wuerzburg.de/2024-CoG-RoyalCrush.pdf) | Match-three mechanics research | Difficulty and mechanics taxonomy |

## Evidence matrix

Official reference to reopen: [King special candies help](https://candycrush.zendesk.com/hc/en-us/articles/211939685-Creating-and-combining-Special-Candies). Earlier discussion identified basic line, T/L and square formations and a limited direct activation rollout. No fresh retrieval or live observation was performed for this document. Do not treat the earlier descriptions as a version-pinned complete rule set.

| ID | Candidate rule / observation | Status | Discriminating experiment |
|---|---|---|---|
| M01 | Orthogonal swaps and lines of three | Baseline documented in earlier research | Valid and invalid swaps, move counter |
| M02 | Four, five, T/L and square create specials | Documented formation (King Special Candies 211939685); stripe orientation corroborated by Fandom wording but contradictory with historical swipe-direction guides — unresolved | Capture each orientation and creation cell |
| M03 | Overlapping patterns | Project decision based on prior art; current precedence tested, not King-verified | Cross of two five-runs, four plus square, six-run, disjoint groups |
| M04 | Special placement | Project decision; swap destination/source/intersection/row-major; cascade bias provisional | Reverse swipe direction, cascade-only matches, occupied anchor |
| S01 | Direct tap/swipe activation | Documented Fish activation (King Fish help 25385670407709); match-membership activation and single-tap arming are project decisions | Tap, drag, tap-selected neighbor, canceled pointer |
| S02 | Combination matrix | Corroborated for Color Bomb conversions and Wrapped/Fish basics; modern 2025 community reports that Fish+Stripe and Fish+Wrapped no longer work, contradictory with project table | Each unordered pair of stripe H/V, wrapped, bomb, fish (15 pairs), both swipe directions |
| S03 | Wrapped second explosion | Corroborated observation (Fandom Wrapped Candy / King Community): second blast waits for gravity to finish | Record location before and after intervening gravity |
| S04 | Fish targeting | Project decision; priority tiers and seeded ties are provisional | Competing jelly, blocker, delivery and normal targets, destroyed target before impact |
| S05 | Chain reaction | Project decision based on prior art; wave protection and dedup tested, not King-verified | Newly created special in blast path, two simultaneous blasts |
| B01 | Layer damage | Provisional project decision; overlay/jelly/frosting interaction and adjacent exclusion tested | Direct match, adjacent match, blast, repeated hit for each layer and combination |
| B02 | Chocolate and licorice | Documented blocker movement/blast resistance (King Blockers 360000754717); Fandom Liquorice Swirl corroborates swap with candies but not Color Bomb; chocolate spread attribution is project decision | Growth after overlapping moves, line blast obstruction |
| G01 | Gravity | Project decision plus Candy Crush level 2 observation (1:40.2–1:41.0); destination/overlay/vertical-supply rules are project decisions | Empty pocket under obstacle, competing diagonal sources, holes, dispenser |
| G02 | Portals | Blocked | Occupied destination, simultaneous arrival, transport during blast |
| C01 | Concurrent input | Blocked | Independent swap during fall, same-region swap, swap during clear |
| C02 | Cross-region blast | Blocked | Blast through moving candy, pending swap, falling destination |
| C03 | Terminal barrier | Blocked | Final move with cascade, objective completed during overlapping action |
| R01 | Shuffle | Blocked | Deadlock with specials, locked candy and blockers |
| R02 | Refill distribution | Not identifiable exactly from finite observations | Record empirical frequencies and uncertainty, do not claim hidden RNG parity |

## Audit evidence (2026-12-27)

Reference material was reviewed for the mechanical fidelity audit without claiming controlled modern-client recordings.

| Source | Finding | Classification |
|---|---|---|
| King official "Learn all about the Fish" (article 25385670407709) | Fish is created by a 2x2 square and activates when swapped with an adjacent candy to clear obstacles and candies | Documented reference behavior |
| King official "Creating and combining Special Candies" (article 211939685) | 4-line creates a striped candy, T/L creates wrapped, 5-line creates Color Bomb, 2x2 creates Fish; Wrapped clears a 3x3 area | Documented reference behavior for formation shapes and basic effects |
| King official "Which Blockers can I find in the game?" (article 360000754717) | Licorice Swirls drop/move, are blast-resistant and stop blasts, and are cleared by adjacent matches; Licorice Locks prevent dropping/switching | Documented reference behavior |
| Fandom Liquorice Swirl | Swirls can be selected and switched with candies, cannot be matched and cannot switch with Color Bomb/coconut wheel | Corroborated observation |
| Fandom Striped Candy | 4 in a row creates vertical stripe; 4 in a column creates horizontal stripe. Historical swipe-direction guides conflict when swipe is perpendicular to the line | Corroborated wording / contradictory historical evidence; matched-line rule retained provisionally |
| Fandom Colour Bomb | Color Bomb + Striped converts same-color candies to alternating horizontal/vertical stripes from top-left; conversion includes specials and locked candies and platform-dependent activation of converted specials is noted | Corroborated observation; current implementation converts eligible non-armed/non-licorice/non-bomb same-color occupants in row-major order |
| Fandom Wrapped Candy / King Community | Second wrapped blast waits until candies finish dropping | Corroborated observation |
| King Community (2025) Fish rework discussion | Fish + Fish creates 3 fish; community reports Fish + Wrapped and Fish + Stripe no longer work | Corroborated observation, contradictory with project combination table; no matrix change without controlled recording |
| King official "What are Sweet cascades?" (article 211939745, retrieved 2026-12-27) | Cascades occur when falling candies create extra matches after the first move. The article does not state whether an existing visible match waits for every concurrent faller before evaluation. | Documented causal description; settlement timing unresolved |
| King official "Learn all about the Fish" (article 25385670407709, retrieved 2026-12-27) | Fish forms from a 2x2 square and activates when swapped with an adjacent candy. The article does not document target priorities or modern Fish combination details beyond combining with other boosters. | Documented formation and activation; S02/S04 remain provisional |
| King official "Creating and combining Special Candies" (article 211939685, retrieved 2026-12-27) | Four-in-a-line Striped, T/L Wrapped, five-in-a-line Color Bomb, square Fish. Lists Striped+Wrapped super candy and Color Bomb combinations. Does not list Fish+Striped or Fish+Wrapped. | Documented formation and basic combinations; modern Fish pair matrix unresolved |
| King Community "Changes with the way Striped and Wrapped blast now!" (discussion 414875) | Announcement of a live test changing the Striped + Wrapped blast presentation | Community announcement; no frame timing |
| EO - King Community, "NEW Striped + Wrapped Candy Combo Animation! - Old vs New Comparison" (`youtube.com/watch?v=4ea9s8DbBqs`, uploaded 2023-08-24, 30 fps) | Frame sample: old blast ~9.9–12.3 s (~2.4 s); new two-phase blast ~16.9–20.3 s (~3.4 s) with an initial sweep, settle gap, and secondary blast | Community recording of live client; calibration only |
| Candy Khiladi, "Candy crush saga//Colour bomb and stripped candy combo" (`youtube.com/watch?v=yCT_kjS_Tck`, uploaded 2022-02-10, 30 fps) | Frame sample 18.2–22.0 s: lightning/beam burst begins ~18.8 s, beam/clear waves with visible candy debris continue through ~21.8 s (~3.0 s), refill completes ~22.0 s. Targeted candies visibly react to beams and fragments before/during clearing | Community gameplay recording; timing and visuals qualitative |
| Candy Crush Saga Official, "A Sweet Throwback to Level 1" (`youtube.com/watch?v=cC3EvwKsFvM`, uploaded 2017-06-21, 30 fps) | Frame sample 12.5–13.6 s: a normal match produces a bright flash/glow and particles on the matched candies before the cleared cells fall/refill over roughly 0.3–0.4 s | Official 2017 client recording; normal-match impact visible, not a modern timing measurement |
| DroidCheat, "Candy Crush Saga Android Gameplay #14" (`youtube.com/watch?v=d5Rf0An-jEg`, uploaded 2014-11-30, 1280×720, 30 fps) | Frame sample 29.8–31.5 s: special activation produces a bright radial white burst/score popups around affected cells, and candies are cleared inside the flash rather than fading out ambiguously | Older Android gameplay recording; visual impact qualitative |
| Gaming Tech By RCS, "Candy Crush Saga (2024) 1 to 21, Gameplay." (`youtube.com/watch?v=G0HZi1xx_4s`, uploaded 2025-12-08, 360×576, 30 fps) | Frame sample 13.0–15.5 s: matched and special-activated candies briefly flash bright white with star/sparkle particles, then the cells clear and refill after the burst | Community recording of a recent client; single vertical recording, qualitative timing |

Presentation timing calibration values in `src/presentation/timing.ts` are project calibration, not exact engine timings. Frame sampling of the public King Community comparison video "NEW Striped + Wrapped Candy Combo Animation! - Old vs New Comparison" (`https://www.youtube.com/watch?v=4ea9s8DbBqs`, 30 fps, uploaded 2023-08-24) places the old striped+wrapped blast at about 2.4 s before the popup and the newer two-phase blast at about 3.4 s (roughly 0.8 s initial sweep, 1.0 s settle/refill gap, 0.8 s secondary blast/cleanup). The companion King Community post `changes-with-the-way-striped-and-wrapped-blast-now` (discussion 414875) documents the change to the striped+wrapped blast presentation. Candy Khiladi's Color Bomb + Striped recording (`youtube.com/watch?v=yCT_kjS_Tck`, uploaded 2022-02-10) shows a lightning burst, multiple beam/clear waves with visible candy debris over roughly 3 s, and refill after about 3.2 s; targeted candies visibly react to the beams and fragment before disappearing. The official Candy Crush Saga channel's "A Sweet Throwback to Level 1" (`youtube.com/watch?v=cC3EvwKsFvM`, uploaded 2017-06-21) shows a normal match glowing/flashing with particles for roughly 0.3–0.4 s before refill. These are frame-sampled observations from public recordings, not engine durations. Reference recordings consistently show cleared candies as a bright flash/pop and immediate disappearance into particles/debris, and the cleared cells do not show replacement candies until the crushed candies are gone; falling/refill follows the clear burst (see the 2017 official frame sample and 2025 Gaming Tech By RCS sample). Current calibration: swap 0.18 s before match effects start; crush windup 0.10 s, collapse 0.24 s and colored debris 0.34 s; wrapped 0.30 s first blast, 0.34 s inter-blast anticipation, 0.38 s second blast; stripe 0.10 s anticipation and 0.48 s full-line travel; bomb 0.06 s anticipation, 0.34 s beam, 0.28 s conversion with row-major conversion/activation stagger; fish 0.62 s travel. Refill sprites and movement operations are held behind active crushes: newly spawned candies are created hidden, existing candies do not start falling into cleared cells, and cascades that land on still-hidden candies queue their crush until the current crushed sprites are gone. Deterministic Chromium visual checks captured wrapped phases, stripe footprint and licorice stop, Color Bomb conversion/activation, bomb impacts, whole-board Color Bomb + Color Bomb debris, normal match burst frames with empty cleared cells before refill, and paced striped+wrapped combo frames.

Unresolved reference questions remain: stripe orientation for perpendicular swipes, modern Fish+Striped/Fish+Wrapped combinations, Fish target priorities and counts, cascade creation-anchor selection, simultaneous evaluation timing for an existing visible match while another column is falling, exact overlay/jelly/frosting layer interactions, whether modern clients allow all licorice special swaps, and platform-dependent activation of Color Bomb converted specials. Each is documented as contradictory or provisional rather than asserted parity. The causal projection contract in `src/domain/transport.ts` and owned context in `src/domain/match-context.ts` are architectural invariants, not claims about Candy Crush internals.

## Observation protocol

Record client version, platform, date, level ID, enabled feature variant and screen recording frame rate. Record the visible board before the action, gesture coordinates, move count, event sequence and resulting board. Use ordinary gameplay or legitimate replay footage. Do not assume access to internal state or modify the client.

For each candidate rule, capture a positive case and a discriminating counterexample. Repeat timing-sensitive cases at different gesture offsets. Mark a case inconclusive when the board is obscured or the event order cannot be distinguished. Preserve the recording reference and frame range. A reviewer must approve the rule and specify its applicable variant before implementation.

Record observations in JSON using the schema in the implementation plan. Use `observed` only for a recorded observation. Use `documented` only with a precise source and scope. Use `hypothesis` for inferred behavior. Conflicting observations remain unresolved until the variant difference is explained.

## Limits

No current-client recordings were obtained. Official help articles retrieved on 2026-12-27 describe formations and cascades but do not pin settlement timing, target priority, or current Fish pair combinations. Exact proprietary RNG, server experiments and hidden difficulty adjustment cannot be established from finite black-box observations. Strict parity is scoped to observable behavior in a selected client variant. The user-approved no-ads, unlimited-lives economy is intentionally different from King.