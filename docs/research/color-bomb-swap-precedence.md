# Color Bomb + regular swap precedence (Flash reference)

Status: **implemented and regression-tested on the production 8x8 resolver; version-specific Flash reference behavior, not modern-client parity.**

Scope: A single Color Bomb swapped with a non-licorice regular candy. The regular candy's color is the activation target. The swap may also form an ordinary line match (3, 4, or 5 blues) on the post-swap board. The questions are:

1. Does the match resolve and create its special before the Color Bomb activation removes target-color candies?
2. Where is the match-created special anchored?
3. Does the new special survive the old Color Bomb activation?
4. Which candies are removed and scored, in what order?
5. Does reversed drag direction change the outcome?

## Source baseline and runtime harness

- Repository: `MysticCCS/CandyCrushSaga` commit `3519c279c64aac7dca5e80b7ad280263e2456058`.
- Primary SWF: `swf/CandyCrushGame.swf`, SHA-256 `40fc784f46d567d0f39cab6a2f21773230dadee10db643804c6ee3d5a8e18dc5`.
- Decompiler: FFDec 26.6.0 ActionScript export under `/tmp/cc-decomp/game/scripts/com/midasplayer/candycrushsaga/game/games/candycrush/`. Line references below are from that export.
- Runtime: Ruffle web 0.8.0 with `CCEditor.swf` loading controlled fixture JSONs through `flashvars` and a real mouse drag in headless Chrome (WebGL2). Editor compatibility patch: `BinaryStringConverter.REGEXP_BINARY` possessive `^[01]++$` replaced with equivalent `^[01]+?$` in the editor copy only so Ruffle could load and play; `CandyCrushGame.swf` was not modified.
- Fixtures: 9x9, `randomSeed: 12345`, `moveLimit: 50`, `scoreTargets: [100,200,300]`. Base filler uses color ids `[5,2,6,4,3]` = `R,G,Y,P,O` with formula `(x + 2*y) % 5`; no base cell is blue. Extra blue candies sit at `[0,0]` and `[8,8]`. Color Bomb tile property is `044` (only property 44, not `044000`). Coordinates in this report are `[x,y]` = `[column,row]`, matching `docs/research/flash-reference-fixtures.json`.
- Frame captures are presentation samples (~120 ms spacing for the batch, 150 ms for `h5_up`/`h5_up_rev`) and are not used as exact timing measurements. All logical ordering below is from the ActionScript trace and the observed frame sequence.

## Source trace: why the match wins and the creation survives

### 1. Tick order: swap check, match check, then destruction

`Logic.as:857-866` (`tickBoardAndUnstability`):

```text
Board.tickBoard
if Board.shouldUpdateMatches -> MatchProcessor.updateMatchCheck(lastSwap, ...)
Board.tickDestruction
```

`Board.tickBoard` (`Board.as:502-511`) updates falling items, board items, `_mInt`, matrices, then `updateSwapCheck()`. For a completed accepted swap, `updateSwapCheck` (`Board.as:1228-1266`) computes `isSwapReaction` and calls `_swapHandler.categorizeAndHandleSwap(swap)`.

`Board._doSwap` (`Board.as:1526-1547`) swaps the grid positions and constructs `SwapInfo(from, to, activeItem = item originally at from, passiveItem = item originally at to)`. The Color Bomb is therefore at `xSwappedTo` when it was the active item, and at `xSwappedFrom` when it was the passive item.

`ColorBombSwap.doSwap` (`board/swaps/ColorBombSwap.as:16-40`) is symmetric in both directions:

- active Color Bomb (`:19-26`): `activeItem.destructionColor = passiveItem.color`; `board.addForRemoval(xSwappedTo, ySwappedTo)`.
- passive Color Bomb (`:28-32`): `passiveItem.destructionColor = activeItem.color`; `board.addForRemoval(xSwappedFrom, ySwappedFrom)`.

In both cases the Color Bomb is marked for removal at its **post-swap** cell and carries the partner's color. It does not mark target-color candies for removal. `Board.addForRemoval` (`Board.as:1396-1411`) calls `Item.setRemovalTicks(0)`, and `Item.setRemovalTicks` (`board/Item.as:156-160`) sets `_toBeRemoved = true`.

`ItemFactory.addDestructionPlan` (`board/ItemFactory.as:460-468`) assigns a `DPlan_Color` to the Color Bomb when it was created, so the marked Color Bomb will enter the deferred destruction-plan queue during tick destruction. The swap handler table maps Color Bomb + ordinary (`NONE`, plus several special ordinary items) to `ColorBombSwap` (`board/swaps/SwapSpecialCandyTableFactory.as:57-73`).

### 2. Match processing runs first and creates the match special

`Board.shouldUpdateMatches()` (`Board.as:526-529`) is true on the stable post-swap board. `MatchProcessor.updateMatchCheck` (`board/match/MatchProcessor.as:39-133`):

1. Gets all matches and drops `COLOR_NONE` anchors (`:51-63`).
2. For every match, marks every matched item `addForRemoval` (`:68-78`), calls `createSpecial2` (`:88-94`), and records match score via `Board.updateMatchedScore` (`:102`, `Board.as:2584-2589`).
3. For every creation match, computes the anchor with `ItemFactory.getPowerupCoord` (`:104-122`) and assigns the anchor occupant a `DPlan_Simple(creationItem)`, `setRemovalTicks(0)`, and `destroyTicks = 0` (`:123-130`).

`ItemFactory.createSpecial2` (`ItemFactory.as:237-260`):

- pattern 5 -> `createColor(x, 0)` (`:289-296`): new Color Bomb, color 0.
- pattern 4 -> `createLine(...)` if `SwapInfo.isHorizontal()` else `createColumn(...)` (`:244-254`): horizontal swap creates row-clearing `LINE`; vertical swap creates column-clearing `COLUMN`; both carry the match color.
- T/L -> `createWrap`.

The creation item object is created during `updateMatchCheck`, but it is **not yet inserted on the board**.

`ItemFactory.getPowerupCoord` (`ItemFactory.as:416-453`) scans the match cells in vertical-then-horizontal order (vertical arm at `match.x` north to south, then horizontal arm west to east excluding `match.x`):

- A cell matching either swapped coordinate `(xSwappedFrom,ySwappedFrom)` or `(xSwappedTo,ySwappedTo)` wins if eligible (`:422-437`).
- Otherwise the ordered cell list is shuffled by the ItemFactory MT stream and the first eligible cell wins (`:439-452`).
- Eligibility is `!hasDestructionItem() && canBeTransformedToPowerUpByMatch()` (`:455-458`). `canBeTransformedToPowerUpByMatch` calls `isVeryBasicNonMulockedCandy` (`board/Item.as:521-539,801-804`), which excludes Color Bomb, stripes and wrap, but does **not** reject `_toBeRemoved`/`isDestroyed`; matched ordinary blue candies therefore remain eligible, and the swapped ordinary blue cell in the match wins over fallback shuffle.

For every fixture here, the only swapped coordinate inside the match is `[4,4]` (the original Color Bomb cell, now holding the partner blue): the other swapped coordinate is outside the line. The match-created special is therefore anchored at `[4,4]` for all up/down/left/right variants. See the per-scenario table for the downward case where the original Color Bomb cell is `[4,3]` and the match row is row 3.

### 3. Destruction: DPlan_Color snapshots before the creation is inserted

`Board.tickDestruction` (`Board.as:513-524`) runs:

```text
updateWannaDies          -> finds every wantaDie (removalTicks 0) item, including old Color Bomb + matched items
updateDestructionPlans   -> ticks existing plans; none complete yet on this tick
updateRemovePendingItems -> _recursionFind + destroy()
updateRemoveDeadItems    -> remove items with canRemove() (destroyTicks == 0)
... empty tiles, falling, spawn, post-tick stability ...
```

`updateWannaDiesItemsOnBoard` (`Board.as:745-772`) scans the unified grid and queues every `wannaDie()` item (the dashed old Color Bomb plus all matched items, including the anchor).

`updateRemovePendingItems` (`Board.as:799-846`) calls `_recursionFind(tick)` (`Board.as:934-1096`) for the queued coordinates. `_recursionFind` (`:1068-1075`) queues each non-immediate destruction plan, records its owner, and calls `plan.setup(tick)`. For a Color Bomb, this invokes `DPlan_Color.setup` **while** the matched items are still on the grid (not yet destroyed) and **before** the anchor is removed and the creation item is inserted.

`DPlan_Color.setup` (`board/plans/DPlan_Color.as:68-100`):

- Chooses `destructionColor` (the ordinary partner's color) (`:77-81`).
- Scans the unified grid (`:83-99`) and snapshots every item whose color equals that target color into `_allItems`. It does **not** include the Color Bomb itself (color 0) and does **not** yet see the match-created special (still an unattached item object).

`_recursionFind` also calls `powerupExploded(COLOR)` (`Board.as:1076-1079`). `ScoreHolder.powerupExploded` (`score/ScoreHolder.as:86-93`) only increments `_powerupsSequence`; it adds no score.

After recursion, `updateRemovePendingItems` calls `destroy()` on every queued item (`Board.as:820-844`). Only the match anchor has `destroyTicks = 0` (set in `MatchProcessor:129`); all other matched items and the old Color Bomb keep the default `_destroyTicks = 4` (`board/Item.as:55`, decremented in `Item.tick` at `:407-421`).

`updateRemoveDeadItems` (`Board.as:574-587`) then calls `removeItem` on the anchor (`canRemove()` is true). `Board.removeItem` (`Board.as:1688-1732`) removes the anchor and calls `createNewItemIfThereIsADestructionItem` (`:1734-1742`), which reads `DPlan_Simple.getDestructionItem()` (`board/plans/DPlan_Simple.as:26-29`) and inserts the match-created special at the anchor via `__createNewItemAt` (`Board.as:1937-1955`).

Consequences:

- The **matched items** are still in `DPlan_Color._allItems`, but after this tick they are destroyed (`_destroyed = true`, `_toBeRemoved = true`) and are removed by `updateRemoveDeadItems` within 4 ticks. `DPlan_Color.getItems` (`DPlan_Color.as:54-66`) filters `itemCanBeRemoved` (`:102-113`): `!isToBeRemoved && !isTemp && !isDestroyed && !licorice && !mulocked`; all matched items are filtered out.
- The **new match-created special** is not in `_allItems` because setup ran before insertion, so it can never be selected by `getItems`, regardless of its color. A 4-match creates a blue stripe on a blue target, and it still survives for this ordering reason, not because of a blanket protection rule.
- The **old Color Bomb** is queued and destroyed with `destroyTicks = 4`; it is not in `_allItems` and is removed by `updateRemoveDeadItems` after its destroy ticks. It is not passed to `removedByPowerup`.

After `_DESTRUCTION_DELAY = 10` (`DPlan_Color.as:16,40-47`; completion when `_ticksElapsed > 10`), `updateDestructionPlans` (`Board.as:663-740`) processes the plan's `getItemsToRemove()` (`DPlan_Color.as:124-138`). By that time the matched items and old Color Bomb have already been destroyed/removed. The surviving target-color extras (the two corner blue candies in these fixtures) are queued for removal and scored.

### 4. Resulting order

```text
swap completes
  -> Color Bomb marked toBeRemoved with partner color
match detection (updateMatchCheck)
  -> matched cells marked toBeRemoved
  -> creation item object allocated at the swapped match cell
  -> match score awarded
destruction tick 0
  -> DPlan_Color.setup snapshots target-color occupants (matched + extras, not new creation)
  -> DPlan_Simple assigned to anchor; old Color Bomb / matched items destroyed (destroyTicks 4)
  -> anchor (destroyTicks 0) removed and new special inserted at anchor
destruction tick ~4
  -> old Color Bomb and non-anchor matched items removed
destruction tick ~11
  -> DPlan_Color completes; remaining target-color extras removed and scored
  -> new match-created special remains alive
```

## Runtime observations

All 18 forward/reversed fixtures below were run with the same 9x9 seed-12345 setup. HUD columns are observed scores at the first post-drag sample (`f1`), the sample where the match/activation score has landed (`f2`), and the final captured sample (`f20`). Frame timing is approximate; later values above `f2` are ordinary refill cascades, not part of the Color Bomb precedence question, and are noted only to separate them from the precedence result.

| Fixture | Initial swap cells (`[x,y]`) | Observed HUD `f1` -> `f2` -> `f20` | Match-created special | Survives old Color Bomb activation? | Notes |
|---|---|---:|---|---|---|
| `h5_up` | Color Bomb `[4,4]`, blue `[4,3]`; drag `[4,4] -> [4,3]` | `200 -> 440 -> 440` | Color Bomb at `[4,4]` | Yes | Row 4 cols 2..6 becomes five blue; new Color Bomb visible at `[4,4]`; extra blue corners removed |
| `h5_up_rev` | same board; drag `[4,3] -> [4,4]` | `200 -> 440 -> 440` | Color Bomb at `[4,4]` | Yes | Same board/HUD sequence as `h5_up` |
| `h5_down` | Color Bomb `[4,3]`, blue `[4,4]`; drag `[4,3] -> [4,4]` | `200 -> 440 -> 440` | Color Bomb anchored at `[4,3]` | Yes | Row 3 cols 2..6 five blue; new Color Bomb observed at `[4,4]` after gravity fills the consumed old-bomb cell |
| `h5_down_rev` | same board; drag `[4,4] -> [4,3]` | `200 -> 440 -> 440` | Color Bomb anchored at `[4,3]` | Yes | Same outcome as `h5_down` |
| `v5_left` | Color Bomb `[4,4]`, blue `[3,4]`; drag `[4,4] -> [3,4]` | `200 -> 440 -> 440` | Color Bomb at `[4,4]` | Yes | Column 4 rows 2..6 five blue; new Color Bomb settles to `[4,6]` in the cleared column |
| `v5_left_rev` | same board; drag `[3,4] -> [4,4]` | `200 -> 440 -> 440` | Color Bomb at `[4,4]` | Yes | Same outcome as `v5_left` |
| `v5_right` | Color Bomb `[4,4]`, blue `[5,4]`; drag `[4,4] -> [5,4]` | `200 -> 440 -> 440` | Color Bomb at `[4,4]` | Yes | Same column match; new Color Bomb settles to `[4,6]` |
| `v5_right_rev` | same board; drag `[5,4] -> [4,4]` | `200 -> 440 -> 440` | Color Bomb at `[4,4]` | Yes | Same outcome as `v5_right` |
| `h4_up` | Color Bomb `[4,4]`, blue `[4,3]`; drag `[4,4] -> [4,3]` | `120 -> 360 -> 1100` | Blue **column-clearing** (`COLUMN`) stripe at `[4,4]` | Yes | Four blue on row 4 cols 2..5; blue striped candy visible at `f2`/`f3`; later cascade only after `f2` |
| `h4_down` | Color Bomb `[4,3]`, blue `[4,4]`; drag `[4,3] -> [4,4]` | `120 -> 360 -> 1100` | Blue **column-clearing** stripe anchored at `[4,3]` | Yes | Four blue on row 3 cols 2..5; later cascade only after `f2` |
| `v4_left` | Color Bomb `[4,4]`, blue `[3,4]`; drag `[4,4] -> [3,4]` | `120 -> 360 -> 360` | Blue **row-clearing** (`LINE`) stripe at `[4,4]` | Yes | Four blue on col 4 rows 2..5; blue striped candy visible at `f2`/`f3`; no later cascade |
| `v4_right` | Color Bomb `[4,4]`, blue `[5,4]`; drag `[4,4] -> [5,4]` | `120 -> 360 -> 660` | Blue **row-clearing** stripe at `[4,4]` | Yes | Same match; later cascade after `f2` |
| `h3_up` | Color Bomb `[4,4]`, blue `[4,3]`; drag `[4,4] -> [4,3]` | `60 -> 300 -> 480` | None (three-match) | n/a | Row 4 cols 3..5 three blue; no special created; later cascade after `f2` |
| `h3_down` | Color Bomb `[4,3]`, blue `[4,4]`; drag `[4,3] -> [4,4]` | `60 -> 300 -> 300` | None | n/a | Row 3 cols 3..5 three blue |
| `v3_left` | Color Bomb `[4,4]`, blue `[3,4]`; drag `[4,4] -> [3,4]` | `60 -> 300 -> 300` | None | n/a | Column 4 rows 3..5 three blue |
| `v3_right` | Color Bomb `[4,4]`, blue `[5,4]`; drag `[4,4] -> [5,4]` | `60 -> 300 -> 600` | None | n/a | Column 4 rows 3..5 three blue; later cascade after `f2` |
| `control` | Color Bomb `[4,4]`, blue `[4,3]`; drag `[4,4] -> [4,3]` | `0 -> 540 -> 540` | None (no match) | n/a | No match; three blue targets remain after swap: partner blue at `[4,4]` plus extras `[0,0]` and `[8,8]`; all are removed by activation; no new special |
| `control_down` | Color Bomb `[4,3]`, blue `[4,4]`; drag `[4,3] -> [4,4]` | `0 -> 540 -> 540` | None | n/a | No match; targets are partner blue at `[4,3]` plus extras |

Wait, the `h4` score and the `h5` score quantify snapshot exclusion. For `h4`, if the new blue stripe were included in the activation snapshot, there would be three target-color items in `_allItems` (new stripe + two extras). Under the Flash batch-score quirk below that would add `3 * 3 * 60 = 540` instead of `2 * 2 * 60 = 240`, giving `120 + 540 = 660` at `f2`. Observed `f2 = 360` (`120 + 240`), and the blue striped sprite is visible at `f2`/`f3`: direct runtime evidence that a same-colored created special survives because it was not in the snapshot. Likewise, the `h5` observed `f2 = 440` is `200 + 240` (two extras), not including the new Color Bomb, and the controls observed `f2 = 540` are `0 + 3 * 3 * 60` (three blue targets). Later refill cascades changed `f20` in some fixtures (for example `h4_up` -> 1100, `v3_right` -> 600); those are not Color Bomb activation precedence and are not used as expected fixture values.

### Reversed drag direction

All four five-match orientations were run in both drag directions (`h5_up`/`h5_up_rev`, `h5_down`/`h5_down_rev`, `v5_left`/`v5_left_rev`, `v5_right`/`v5_right_rev`). In every reversed run the match cells, anchor, outcome, and HUD sequence (`200 -> 440`) matched the forward run. Reversed runs for the 4-match, 3-match and control fixtures were also captured (`h4_up_rev`, `h4_down_rev`, `v4_left_rev`, `v4_right_rev`, `h3_up_rev`, `v3_left_rev`, `control_rev`, `control_down_rev`): their `f1 -> f2` HUD values matched the forward fixtures (`120 -> 360`, `60 -> 300`, `0 -> 540`), and the reversed `h4_up`/`h4_down`/`v4_left`/`v4_right` frames showed the same blue striped special surviving. Source confirms why: `ColorBombSwap.doSwap` handles active Color Bomb (`ColorBombSwap.as:19-26`) and passive Color Bomb (`:28-32`) symmetrically, setting `destructionColor` to the ordinary partner's color and marking the Color Bomb at its post-swap cell; `MatchProcessor.getPowerupCoord` accepts either swapped coordinate (`ItemFactory.as:424-436`). The match-created special is anchored at the same physical cell (`[4,4]` here) regardless of which end of the drag held the Color Bomb. The 8x8 regression tests assert exact forward/reverse event and board parity for all 3/4/5/control variants.

## Scoring: observed Flash behavior vs adopted project contract

### Observed Flash behavior

- Match score: `ScoreHolder.matched` (`score/ScoreHolder.as:95-102`) uses `scoreForMatch` (`:109-125`): size 3 -> 60, size 4 -> 120, size >= 5 -> `size * 40` (five blue = 200), then `addScore(...)` (`:132-145`). The sequence multiplier `1 + _sequenceLength` applies to match score (`:140`), and `_sequenceLength` is reset by `boardStabilized` (`Board.as:604-608`); on these fresh fixtures the observed match scores were 60/120/200. There is no separate Flash creation-points score in `createSpecial2`/`MatchProcessor`.
- Activation/powerup score: `ScoreHolder.removedByPowerup(count, items)` (`ScoreHolder.as:56-79`) sets each item's `destructionScore = 60` and adds `count * 60 + add-ons` via `addScore(... false ...)`. It does **not** apply the match sequence multiplier. In `Board.updateDestructionPlans` (`Board.as:712-724`), this call is inside the per-item loop:
  `for each item in items { ... removedByPowerup(items.length, items); ... }`.
  With `N` eligible items, this produces `N` calls of `N * 60`, i.e. `N * N * 60` total score for the batch (each item's popup shows its per-item 60, while the HUD receives the repeated batch amount).
- Observed HUD scores confirm that formula:
  - 5-match: `N = 2` extras -> `200 + 2 * 2 * 60 = 440`.
  - 4-match: `N = 2` extras (new blue stripe excluded from snapshot) -> `120 + 240 = 360`.
  - 3-match: `N = 2` extras -> `60 + 240 = 300`.
  - no-match control: `N = 3` blue targets (partner + 2 extras) -> `0 + 3 * 3 * 60 = 540`.
- Old Color Bomb itself is marked for removal with `destroyTicks = 4` and removed without `removedByPowerup`; `powerupExploded(COLOR)` only increments sequence. Matched items are destroyed and filtered from `DPlan_Color.getItems`, so they are not scored a second time by the activation. The new special is absent from the snapshot. Therefore no candy is removed twice; the only duplicate is the Flash batch-scoring bug scoring each survivor extra `N` times.

### Adopted project contract

Per `docs/implementation/04-scoring-and-objectives.md` ("Every removed occupant contributes exactly once to score"), the production engine uses its packed `scorePoints` contract and does **not** replicate the Flash `N*N*60` batch-scoring quirk:

- `scoreDamage(before, after, removedIds)` scores each actually removed occupant once (`candyRemoval: 20`, `specialRemoval: 60`).
- `specialCreation` scores a newly created special once (`bomb: 80`, stripe `horizontal`/`vertical`: 40).
- `specialActivation` scores the old Color Bomb once (`bomb: 80`).
- All other removed ordinary candies are 20 each; removed specials are 60 each.

For the 8x8 regression fixtures (same geometry cropped to 8x8, two blue extras at `[0,0]` and `[7,7]`, anchor at `[4,4]` or `[4,3]`):

| Scenario | Match damage | Creation | Activation | Removed by activation | Total |
|---|---:|---:|---:|---:|---:|
| 5-match + Color Bomb | 5 x 20 = 100 | Color Bomb 80 | 80 | old Color Bomb 60 + 2 extras 40 | 360 |
| 4-match + Color Bomb | 4 x 20 = 80 | stripe 40 | 80 | old Color Bomb 60 + 2 extras 40 | 300 |
| 3-match + Color Bomb | 3 x 20 = 60 | 0 | 80 | old Color Bomb 60 + 2 extras 40 | 240 |
| control (no match) | 0 | 0 | 80 | old Color Bomb 60 + 3 blue targets 60 | 200 |

The regression suite asserts the single-count score and the HUD score progression (`100 -> 180 -> 360`, `80 -> 120 -> 300`, `60 -> 240`, `200`), plus ID-level removal ownership so no matched candy, extra candy, old Color Bomb, or created special is removed or scored twice. The Flash quirk is recorded as reference evidence, not adopted as a scoring rule.

## Production implementation

- `src/domain/color-bomb.ts` (new):
  - `planColorBombActivation(game, anchor, targetColor)` runs immediately after the swap on the post-swap board and snapshots the Color Bomb's occupant ID and every eligible target-color occupant ID (`bombTargets` filter: playable, non-temporary, non-licorice, non-bomb, matching color). This is the `DPlan_Color.setup` snapshot.
  - `survivingColorBombTargets(game, plan, excludedTargetIds?)` resolves those IDs against the board after match resolution. It includes only IDs still present; matched candies already removed by the match are gone. Native match creation reuses the anchor occupant ID in place, so project command resolution collects creation occupant IDs emitted by this match resolution and passes them as `excludedTargetIds`: the reconfigured created special is excluded from the deferred snapshot, preserving the Flash snapshot-exclusion outcome. It also finds the old Color Bomb if it survived match resolution.
  - `resolveColorBombActivation(state, plan, matchRequest?, excludedTargetIds?)` awards `specialActivation.bomb` once, emits the Color Bomb special event with surviving target cells, applies one damage effect to the old Color Bomb cell (if still present) plus surviving snapshot targets, suppresses accidental auto-activation of the old Color Bomb, records damage, and schedules match wakeup/stability/transport.
  - `src/domain/command-resolution.ts`: single Color Bomb + regular branch no longer removes target candies before match resolution. It constructs the activation plan on the post-swap board, records the presentation event length, calls `resolveMatches(state, { causes: activeCauses, swapCells }, new Set([oldBombId]))`, derives same-command created occupant IDs from the appended creation events, and passes them to `resolveColorBombActivation`. The suppression set prevents accidental auto-activation of the old Color Bomb during match resolution; the pending activation still runs once with the partner color snapshot. Match creation reuses the anchor occupant ID (no `nextId` allocation), resets idle credit, suppresses the anchor's transient `remove` event while keeping damage/removal scoring, and the presentation plan chains creation after the occupant's earlier operations. Native Color Bomb target-snapshot membership for a reused anchor identity was not separately traced; the explicit exclusion preserves the established snapshot-exclusion contract.
- `src/domain/execute-effects.ts` and `src/domain/match-resolution.ts`: accept an optional `suppressedActivationIds` set used only for the pending Color Bomb occupant during match resolution.
- `src/presentation/plan.ts`: fixed the no-conversion-schedule bomb dependency branch so simple/root and chained Color Bomb target damage waits for the special's `impact` milestone (`anticipation + beam`) instead of starting at swap end. New special creation operations remain on the match timeline; the old Color Bomb activation damage/clear operations do not include the new creation's occupant ID.
- `tests/domain/color-bomb-precedence.test.ts`: 22 tests covering all five-match (four orientations x forward/reverse), 4-match (both axes x both directions), 3-match (both axes x both directions), and control (up/down x forward/reverse) scenarios:
  - match damage before creation before old Color Bomb activation event/damage;
  - created special anchor at the swapped match cell reusing the anchor (original partner) occupant ID, distinct from the old Color Bomb; `nextId` is unchanged by match creation;
  - the anchor's transient `remove` event is suppressed while its damage/removal scoring remains; creation event/board occupant use the reused ID;
  - activation removes exactly old Color Bomb + surviving snapshot extras (or 3 targets in control), never matched candies and never the new special;
  - each removed ID has one removal event and appears once in scoring;
  - full-turn recording and presentation plan keep the new Color Bomb/stripe alive, and no plan clear operation targets it;
  - forward/reverse drag parity of events, board, score, and next ID.

## Limits and follow-up boundaries

- This is a version-specific Flash SWF observation (commit/SHA above), not a claim about modern HTML5/mobile clients.
- The 8x8 production fixtures adapt the 9x9 Flash geometry by keeping every causal cell within columns/rows 0..7 (extra blues at the two corners); the 9x9 runtime evidence and 8x8 regression expectations agree on anchor, snapshot exclusion, reversed-drag parity and ordering, while scoring follows the project contract as described.
- Some 9x9 fixtures produced ordinary post-activation refill cascades after `f2` (`h4_up`, `h4_down`, `v4_right`, `h3_up`, `v3_right`); their `f20` values are recorded above to avoid confusing them with activation precedence. The production regression tests assert the synchronous accepted-command state and full-turn presence of the created special; later random cascades are not part of this rule.
