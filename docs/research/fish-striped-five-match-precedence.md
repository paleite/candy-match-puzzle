# Fish + Striped swap precedence (Flash reference)

Status: **research complete; the current 8x8 resolver already matches the Flash precedence outcome and has regression coverage. Version-specific Flash reference behavior, not modern-client parity.**

Scope: a special-special swap of a blue Swedish Fish with a yellow striped candy whose post-swap board also forms an ordinary five-match containing the Fish:

```text
B B S B B    (S = yellow striped candy)
X X F X X    (F = blue Swedish Fish; X = other colors)
```

A drag upward swaps Fish to the center of the five-blue line:

```text
B B F B B
X X S X X
```

The questions are:

1. Does the Fish + Striped combination consume or transform the Fish before ordinary match detection?
2. Does the five-match resolve first and create a Color Bomb at one of the four regular blue cells via the seeded fallback anchor?
3. Do both mechanics execute, or does the combination suppress the ordinary match?
4. Which candies are removed/scored, where is a Color Bomb anchored, what survives, and does reversed drag direction change the outcome?

## Result

**Only the Fish + Striped combination executes. The ordinary five-match is never classified, no Color Bomb is created, and no match score is awarded.**

- `SwedishFishStripedSwap.doSwap` marks both swapped cells for removal (`Board.addForRemoval`, setting `_toBeRemoved = true`) before `MatchProcessor.updateMatchCheck` runs. It also replaces both items' destruction plans with `DPlan_Simple(Temp_Blank)`, sets both `destroyTicks = 0`, marks the Fish as triggered by Striped, and clears the partner striped candy's `special` to `0`.
- `MatchProcessor.updateMatchCheck` calls `Board.getAllMatches()`, which recomputes `_mInt` through `Board.updateIntBoard()`. Now `canBeMatched()` is false for the Fish and the striped partner because both are `_toBeRemoved`, so the center of the blue line contributes `0`; the five-match is not returned by `OrthoPatternMatcher`. No `createSpecial2` / `createColor` call and no `updateMatchedScore` occur.
- This confirms the combination handler **does** change the Fish's match eligibility before match detection. The earlier hypothesis that both mechanics should execute does not hold for this Flash build, and the earlier Color Bomb + regular result cannot be extrapolated to special-special combinations.
- Both swapped candies are removed in the same destruction pass and replaced by invisible 30-tick `Temp_Blank` placeholders. The four regular blue candies initially remain on the board.
- The swapped swap itself awards no direct score. The partner striped candy never fires its own line/column blast because its `special` was cleared and its `DPlan_Striped*` plan was overwritten. The Fish's striped-triggered effect runs after its animation delay: a trigger fish flies off-board and then spawns three target fish; each hit scores +20 and converts a colored target candy into a random row/column striped candy of the target's color that auto-blasts after 10 ticks.
- Reversed drag direction is symmetric in the source (sorted special hash lookup, Fish selected by special type, both swapped cells marked for removal) and produced the same runtime outcome.
- If a five-match containing the Fish had been classified, `ItemFactory.getPowerupCoord` would reject the Fish as an anchor: `ItemSwedishFish.canBeTransformedToPowerUpByMatch()` returns false and its `DPlan_Simple` also makes `!hasDestructionItem()` false. The swapped Fish cell and the swapped striped cell (outside the line) would be ineligible, so the seeded MT fallback shuffle would select one of the four regular blue cells. That path is never reached in this scenario because match detection sees no match. No Color Bomb is anchored anywhere.

## Source baseline and fixture

- Repository: `MysticCCS/CandyCrushSaga` commit `3519c279c64aac7dca5e80b7ad280263e2456058`.
- Primary SWF: `swf/CandyCrushGame.swf`, SHA-256 `40fc784f46d567d0f39cab6a2f21773230dadee10db643804c6ee3d5a8e18dc5`.
- Decompiler: FFDec 26.6.0 ActionScript export under `/tmp/cc-decomp/game/scripts/com/midasplayer/candycrushsaga/game/games/candycrush/`. Line references below are from that export.
- Runtime: Ruffle web 0.8.0 with `CCEditor.swf` loading controlled fixture JSONs through flashvars and a real mouse drag in headless Chrome (WebGL2). Only the editor compatibility copy was patched for Ruffle; `CandyCrushGame.swf` was not modified.
- Fixtures: 9x9, `randomSeed: 12345`, `moveLimit: 50`, `numberOfColours: 6`, `scoreTargets: [100,200,300]`. Base filler uses color ids `[5,2,6,4,3]` = `R,G,Y,P,O` with formula `(x + 2*y) % 5`; no base cell is blue or yellow-patterned. Coordinates in this report are `[x,y]` = `[column,row]`.
- Tile encoding (`TileUtils` splits strings into 3-digit ascending property ids; `TileMapConstants` ids):
  - blue regular candy: `REGULAR_CANDY(2) + CANDY_COLOR_BLUE(57)` = `002057`
  - blue Swedish Fish: `FISH(49) + CANDY_COLOR_BLUE(57)` = `049057`
  - yellow row-clearing striped candy (`LINE`): `CANDY_STRIPED_LINE(45) + CANDY_COLOR_YELLOW(56)` = `045056`
  - yellow column-clearing striped candy (`COLUMN`): `CANDY_STRIPED_COLUMN(46) + CANDY_COLOR_YELLOW(56)` = `046056`
- Board setup for every test fixture: row 4 col 4 is the yellow striped tile; row 4 cols 2, 3, 5, 6 are blue regular tiles; row 5 col 4 is either the blue Fish or (in the control) a regular blue tile. The post-swap board is `B B F B B` on row 4 and `X X S X X` on row 5. Frame captures are presentation samples (~120–150 ms spacing), not exact timing measurements.

## Source trace

### 1. Swap dispatch and handler mutation

- `board/swaps/SwapSpecialHashCalculator.as:13-31` sorts the two special hashes before pairing, so Fish + LINE and Fish + COLUMN lookup the same handler regardless of active/passive drag order.
- `board/swaps/SwapSpecialCandyTableFactory.as:72-73` maps `SWEDISH_FISH` + `COLUMN` and `SWEDISH_FISH` + `LINE` to `SwedishFishStripedSwap`. `board/swaps/SwapSpecialCandy.as:23-32` calls `doSwap`.
- `board/swaps/SwedishFishStripedSwap.as:21-37`:
  - calls `_board.addForRemoval(xSwappedFrom, ySwappedFrom)` and `_board.addForRemoval(xSwappedTo, ySwappedTo)` before anything else;
  - creates `Temp_Blank(..., Constants.ITEM_SWEDISH_FISH_MIX_LINE_REMOVAL_TICKS)` at both post-swap positions (30 ticks = 1 s at 30 Hz);
  - attaches `DPlan_Simple(Temp_Blank)` to both items and sets `destroyTicks = 0` (`:49-54`);
  - calls `notifyBoardListenersAboutSpecialMixedSwap(MIX_FISH_LINE, ...)`;
  - calls `_loc2_.notifySwappedWithStripedCandy(_loc3_)` on the Fish;
  - sets the partner striped candy's `_loc3_.special = 0`.
- `Board.addForRemoval` (`board/Board.as:1396-1411`) calls `Item.setRemovalTicks(0)` (`board/Item.as:156-160`), which sets `_toBeRemoved = true`. Therefore both swapped items are immediately non-matchable under `Item.canBeMatched()` (`board/Item.as:193-196`: `!isBusy && !_toBeRemoved && !_destroyed && !isMulocked`).
- `ItemSwedishFish` has a normal color and does not override `canBeMatched()`; it is normally a match participant. It overrides `canBeTransformedToPowerUpByMatch()` to false (`board/items/ItemSwedishFish.as:94-97`).

### 2. Tick order and match suppression

`Logic.tickBoardAndUnstability` (`Logic.as:857-866`) runs:

```text
Board.tickBoard
if Board.shouldUpdateMatches -> MatchProcessor.updateMatchCheck(lastSwap, lastBlastTriggered)
Board.tickDestruction
```

`Board.tickBoard` (`board/Board.as:502-511`) calls `updateIntBoard()`, `updateRebuildMatrix()`, then `updateSwapCheck()`. At swap completion, `updateSwapCheck` (`board/Board.as:1228-1266`) invokes the swap handler (`SwedishFishStripedSwap.doSwap`) before `updateMatchCheck` runs. `updateMatchCheck` (`board/match/MatchProcessor.as:39-133`) calls `board.getAllMatches()` (`board/Board.as:1350-1355`), which calls `updateIntBoard()` (`board/Board.as:1282-1306`).

In `updateIntBoard`, each cell is `item.canBeMatched() ? item.color : 0`. After `SwedishFishStripedSwap`, the Fish and striped partner are `_toBeRemoved`, so the post-swap line `B B F B B` becomes `B B 0 B B` in `_mInt`; `OrthoPatternMatcher` finds no five-match. Consequently `MatchProcessor` does not call `addForRemoval` on the four regular blue candies, does not call `createSpecial2` / `createColor`, and does not call `updateMatchedScore` for the line.

The decompiled `Board.updateIntBoard` ends with `this._mIntIsDirty = true;` (`Board.as:1305`), which looks suspicious because it makes the dirty check always recompute. The runtime fixture resolves the ambiguity: the control fixture below shows that the same geometry does create a Color Bomb when the swapped item is a regular blue candy, while the Fish fixture shows no match removal, no match score, and no Color Bomb. The actual SWF therefore suppresses the five-match as described.

### 3. Why the Color Bomb path is unreachable here

If a five-match had been returned:

- `ItemFactory.createSpecial2` (`board/ItemFactory.as:237-260`) would create a Color Bomb for pattern 5 via `createColor(..., 0)` (`:289-296`).
- `MatchProcessor` (`board/match/MatchProcessor.as:104-130`) chooses the anchor with `ItemFactory.getPowerupCoord` (`board/ItemFactory.as:416-453`).
- Anchor eligibility requires `!item.hasDestructionItem() && item.canBeTransformedToPowerUpByMatch()` (`ItemFactory.as:455-458`). The Fish fails both tests (`ItemSwedishFish.as:94-97` and its `DPlan_Simple`), so it cannot anchor. The swapped coordinate in the match is the Fish cell; the other swapped coordinate (the striped partner) is outside the line. Therefore the swapped-coordinate preference finds nothing eligible, and the ordered match cells are shuffled with the ItemFactory MT stream; the first eligible cell is one of the four regular blue candies, never the Fish.
- This is only a hypothetical fallback: because the Fish and striped partner are marked `_toBeRemoved` before `updateMatchCheck`, `getPowerupCoord` is never called for this line and no Color Bomb is created or anchored.

### 4. Destruction, scoring, and the triggered Fish effect

- Both swapped items have `destroyTicks = 0`, so `updateRemoveDeadItems` (`board/Board.as:574-587`) removes them in the same destruction tick. `Board.removeItem` inserts each `DPlan_Simple`'s `Temp_Blank` (`board/items/Temp_Blank.as:5-14`): color 0, special 0, no view, `destroyTicks = 30`, removed after its countdown. Both swapped cells render blank until then.
- The partner striped candy's `special` was set to 0 and its original line/column destruction plan was replaced by `DPlan_Simple`, so it does not activate its own stripe blast.
- `SwedishFishHandler.removeItem` (`board/items/swedishfish/SwedishFishHandler.as:92-111`) sees the triggered Fish and calls `spawnTriggerFish` (`:287-323`): a trigger torpedo waits `29/30` s, flies off-board for 1.3 s, and on arrival calls `spawnSwedishFishTorpedo(fish)` (`:118-141,338-367`). For a striped-triggered Fish, target selection uses three targets (`FishTileSelectorOnlyJelly`, `board/items/swedishfish/FishTileSelectorOnlyJelly.as:40-107`; no semi-smart fish because `fishIsNotSpecial` is false). Each target torpedo hits a colored candy, adds 20 fish score (`Constants.SCORE_SINGLE_ITEM_BASE`), and calls `turnTargetCandyIntoLineBlast` (`SwedishFishHandler.as:203-228`): random 50/50 `LINE`/`COLUMN`, color from the target candy, installed with `setPowerupAt` and auto-blasted by `AutoBlaster` after 10 ticks. Target color 0 would be removed instead.
- Direct combo removal adds no score: `DPlan_Simple.getItemsToRemove()` is null, `forcedRemovalScore` is 0, and `powerupExploded(512)` only increments a sequence counter. Runtime HUD stays at 0 through the swap and destruction; the first score arrives with the Fish target hits and subsequent stripe auto-blasts.
- The original 2014 Flash Fish + Striped behavior above is recorded for precedence evidence only. The project's current Fish combination contract (rule ledger S02) intentionally uses the modern 2025 rework (one striped fish applying one stripe effect at its target, no target conversion). This report does not replace that modern combination effect; it establishes the combination-before-match precedence.

## Runtime observations

Fixture names and observed 9x9 results (`[x,y]` = `[column,row]`; HUD scores are sampled presentation values):

| Fixture | Tiles `[4,4]` / `[4,5]` | Drag | Observed HUD / frames | Outcome |
|---|---|---|---|---|
| `fish_stripe_line` forward | `045056` / `049057` | Fish `[4,5] -> [4,4]` | `0` at f0/f4/f12; `60` at f14; `240` at f15; `960` at f16; `1500` at f17+; long run f100 `1500` | Fish + striped removed; center blank; four blue regulars at row4 cols 2,3,5,6 intact at f4/f5; no Color Bomb in any frame; striped-trigger fish and target conversions/stripe blasts begin later |
| `fish_stripe_line` reverse | same | striped `[4,4] -> [4,5]` | `0` at f0/f12; `60` at f14; `1500` by f18/f20/f23 | Same swap outcome: both partners removed, four blue regulars intact, no Color Bomb |
| `fish_stripe_column` forward | `046056` / `049057` | Fish `[4,5] -> [4,4]` | `0` at f0/f12; `60` at f14; `1500` by f18/f20/f23 | Same swap outcome and no Color Bomb; stripe orientation does not change Fish + Striped precedence |
| `control_regular_up` | `045056` / `002057` | regular blue `[4,5] -> [4,4]` | `0` at f0; `200` at f4+ | Top row becomes five regular blues; a Color Bomb appears at `[4,4]` from f2/f4 onward and remains; bottom yellow stripe remains at `[4,5]` |

Control validation: the regular-blue control uses the exact same geometry and swap direction except that the Fish is replaced by an ordinary blue candy. The five-blue match is detected, scored (`200`), and converted into a Color Bomb at the swapped regular-blue cell `[4,4]`. This proves the fixture's geometry and match pipeline are valid and that the absence of a Color Bomb in the Fish variants is caused by the Fish + Striped handler marking the swapped cells for removal before match detection.

Additional runtime checks:

- A dark-sprite scan for the Color Bomb at board cell centers found 339–947 dark pixels in the control's `[4,4]` cell from f2 onward, while the Fish runs (forward 41 frames, long forward 101 frames, reverse 25 frames, column 25 frames) never exceeded 69 dark pixels in any cell (isolated score-popup digits) and never showed the Color Bomb sprite. Visual frame inspection agrees: no Color Bomb appears at any point.
- The four regular blue candies remain in the Fish runs at the first post-swap sample; they are not marked by a five-match. Later Fish target hits and auto-blasts/cascades can remove or move candies, so later refill state is outside the precedence question. The captured Fish runs reach HUD `1500`; the control stays at `200`.
- Reverse and column-stripe runs match the forward line run at the swap/precedence stage (both swapped cells removed, four blue regulars intact, no Color Bomb, score `0` until Fish damage).

## Current engine alignment and regression coverage

The 8x8 resolver already implements the Flash precedence outcome: `src/domain/command-resolution.ts` handles `first !== second && left.special && right.special` by planning and executing the combination effects and does not call `resolveMatches` for that swap. The `matchGroups` computed before the branch are not used to classify or create a special for a two-special swap. A short comment now records this Flash rationale in the branch.

Regression coverage is in `tests/domain/fish-striped-match-precedence.test.ts`:

- 8x8 analog layout, seed `12345`: row 3 is `B B S B B` with the center stripe (horizontal and vertical variants), row 4 has the blue Fish under the stripe; filler colors follow `R,G,Y,P,O` with `(column + 2*row) % 5` and no pre-existing match.
- Before the swap, `validateCommand` accepts the special-special swap. On the post-swap board, `groups()` returns a five-blue match containing the Fish (cells `[26,27,28,29,30]`), proving that the ordinary match would exist if match detection were allowed to run.
- `acceptCommand` produces no `creation` event, no Color Bomb occupant, no `damage` event with `match: true`, no bomb special event, and no partner striped special event. The Fish + Striped combo removes both swapped occupants and emits the Fish event, followed by target-line damage.
- With seed `12345`, the modern Fish effect selects target `62`; the target line is row 7 for a horizontal partner or column 6 for a vertical partner (`targetCells` length 8). Initial accepted score is `340` under the project single-count contract: Fish + stripe activation `30 + 30 = 60`, two special removals `60 + 60 = 120`, and eight target-line ordinary removals `8 * 20 = 160`. The no-double-count removal set is asserted. Horizontal partner leaves all four regular blue candies; vertical partner's column target removes the row-3 col-6 blue candy through the Fish line, not through a five-match.
- Forward/reverse drag directions produce the same board, score, next ID, seed, item RNG, Fish event, and event sequence after canonicalizing damage array order. Full-turn `resolveSwapTurn` asserts no creation/bomb event and no Color Bomb in the final board for both orientations and directions.
- A separate anchor check confirms the hypothetical fallback: `chooseCreationAnchor` over the post-swap five-match with seed `12345` returns the seeded regular blue cell (index `27`, row 3 col 3) and consumes the ItemFactory RNG; the Fish at index `28` is never eligible.

## Limits

- This is a version-specific Flash SWF observation (commit/SHA above), not a claim about modern HTML5/mobile clients.
- The remaining special-special matrix (Fish + Wrapped, Fish + Color Bomb, Striped + Striped, Striped + Wrapped, Wrapped + Wrapped, Color Bomb + striped/wrapped/Color Bomb) is established in [special-special-swap-match-precedence.md](special-special-swap-match-precedence.md); Fish + Fish has no Flash handler and is covered there. The combination-before-match result still must not be generalized to combinations without their own source and runtime evidence.
- The project keeps its modern 2025 Fish combination effect (S02) and its single-count scoring contract; the old 2014 Flash target-conversion/auto-blast effect and Flash's batch-scoring quirks are documented as reference evidence, not adopted as new mechanics.
- Runtime fixtures, frame captures, and the temporary probe live under `/tmp` and are not committed. Frame times are approximate presentation samples; logical ordering is established by the ActionScript trace and the observed score/frame transitions.
