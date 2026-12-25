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
| M02 | Four, five, T/L and square create specials | Baseline documented, version dependent | Capture each orientation and creation cell |
| M03 | Overlapping patterns | Blocked | Cross of two five-runs, four plus square, six-run, disjoint groups |
| M04 | Special placement | Blocked | Reverse swipe direction, cascade-only matches, occupied anchor |
| S01 | Direct tap/swipe activation | Variant dependent | Tap, drag, tap-selected neighbor, canceled pointer |
| S02 | Combination matrix | Blocked | Each unordered pair of stripe H/V, wrapped, bomb, fish (15 pairs), both swipe directions |
| S03 | Wrapped second explosion | Blocked | Record location before and after intervening gravity |
| S04 | Fish targeting | Blocked | Competing jelly, blocker, delivery and normal targets, destroyed target before impact |
| S05 | Chain reaction | Blocked | Newly created special in blast path, two simultaneous blasts |
| B01 | Layer damage | Blocked | Direct match, adjacent match, blast, repeated hit for each layer and combination |
| B02 | Chocolate and licorice | Blocked | Growth after overlapping moves, line blast obstruction |
| G01 | Gravity | Blocked | Empty pocket under obstacle, competing diagonal sources, holes, dispenser |
| G02 | Portals | Blocked | Occupied destination, simultaneous arrival, transport during blast |
| C01 | Concurrent input | Blocked | Independent swap during fall, same-region swap, swap during clear |
| C02 | Cross-region blast | Blocked | Blast through moving candy, pending swap, falling destination |
| C03 | Terminal barrier | Blocked | Final move with cascade, objective completed during overlapping action |
| R01 | Shuffle | Blocked | Deadlock with specials, locked candy and blockers |
| R02 | Refill distribution | Not identifiable exactly from finite observations | Record empirical frequencies and uncertainty, do not claim hidden RNG parity |

## Observation protocol

Record client version, platform, date, level ID, enabled feature variant and screen recording frame rate. Record the visible board before the action, gesture coordinates, move count, event sequence and resulting board. Use ordinary gameplay or legitimate replay footage. Do not assume access to internal state or modify the client.

For each candidate rule, capture a positive case and a discriminating counterexample. Repeat timing-sensitive cases at different gesture offsets. Mark a case inconclusive when the board is obscured or the event order cannot be distinguished. Preserve the recording reference and frame range. A reviewer must approve the rule and specify its applicable variant before implementation.

Record observations in JSON using the schema in the implementation plan. Use `observed` only for a recorded observation. Use `documented` only with a precise source and scope. Use `hypothesis` for inferred behavior. Conflicting observations remain unresolved until the variant difference is explained.

## Limits

No current-client recordings were obtained. Exact proprietary RNG, server experiments and hidden difficulty adjustment cannot be established from finite black-box observations. Strict parity is scoped to observable behavior in a selected client variant. The user-approved no-ads, unlimited-lives economy is intentionally different from King.