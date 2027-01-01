# Special-special swap match precedence (Flash reference matrix)

Status: **research complete; the current 8x8 resolver's two-special branch is consistent with every special-special combination handler in this Flash build. No resolver refactor was required. Fish + Fish is not a Flash combination and is documented separately below. Version-specific Flash reference behavior, not modern-client parity. Modern Android APK static analysis is recorded separately in [modern-apk-special-special-precedence.md](modern-apk-special-special-precedence.md); it supports the same combo-first precedence and Fish + Fish = three fish.**

This extends [Fish + Striped swap precedence](fish-striped-five-match-precedence.md) to the remaining special-special pairs:

| Swap combination | Simultaneous ordinary match |
|---|---|
| Color Bomb + regular | Verified in prior task: resolves, creates special |
| Fish + Striped | Verified: suppressed |
| Fish + Wrapped | Verified: suppressed |
| Fish + Fish | Flash has no handler; match-forming swap resolves; non-match swap fails |
| Striped + Striped | Verified: suppressed |
| Striped + Wrapped | Verified: suppressed |
| Wrapped + Wrapped | Verified: suppressed |
| Color Bomb + striped / wrapped / fish | Verified: suppressed (old Color Bomb consumed) |
| Color Bomb + Color Bomb | Source: suppressed trivially (both colorless and removed) |

## Mechanism: match eligibility at match-processing time

The decisive ordering is not a global "match before destruction" or "combination before match" rule. It is the state of each occupant when `MatchProcessor.updateMatchCheck` rebuilds the match grid:

1. `Logic.tickBoardAndUnstability` (`Logic.as:857-866`) runs `Board.tickBoard`, then `MatchProcessor.updateMatchCheck`, then `Board.tickDestruction`.
2. `Board.tickBoard` (`board/Board.as:502-511`) runs `updateIntBoard()`, `updateRebuildMatrix()`, and then `updateSwapCheck()`. The special-special swap handler executes inside `updateSwapCheck` (`Board.as:1228-1266`), before match processing.
3. `MatchProcessor.updateMatchCheck` (`board/match/MatchProcessor.as:39-133`) calls `Board.getAllMatches()`, which calls `updateIntBoard()` (`board/Board.as:1350-1355`). `updateIntBoard` (`Board.as:1282-1306`) maps each cell to `item.canBeMatched() ? item.color : 0`.
4. `Item.canBeMatched()` (`board/Item.as:193-196`) is `!isBusy() && !_toBeRemoved && !_destroyed && !isMulocked()`. `addForRemoval`/`setRemovalTicks` (`Board.as:1396-1411`, `Item.as:156-160`) sets `_toBeRemoved = true` (and a positive `removalTicks` makes `isBusy()` true); `Item.destroy()` (`Item.as:258-260`) sets `_destroyed = true`.
5. `OrthoPatternMatcher` treats `0` (`COLOR_NONE`) as a break. A five-match formed by the swap is classified only if all five cells remain matchable when `MatchProcessor` runs. Otherwise the swapped cell contributes `0` and the line is not returned; no match removal, match score, `createSpecial2` call, Color Bomb creation, or anchor selection occurs for that line.

Three distinct eligibility concepts must not be conflated:

| Concept | Responsibility | Failure consequence |
|---|---|---|
| Match eligibility | Whether an occupant can participate in match detection (`canBeMatched()` at `MatchProcessor` time) | Cell contributes `0` to `_mInt`; line breaks and is not classified |
| Anchor eligibility | Whether a matched occupant can become a newly created special (`ItemFactory.getPowerupCoord`: `!hasDestructionItem() && canBeTransformedToPowerUpByMatch()`) | Match may classify but anchor chooses another cell; Fish is matchable but never anchor-eligible |
| Activation target eligibility | Whether an occupant can be affected by a special's destruction plan / targeting filter | Determines damage/removal outcome, not whether the line forms |

A Fish is normally colored and matchable (`ItemSwedishFish` inherits `Item.canBeMatched`), but it is not anchor-eligible (`ItemSwedishFish.as:94-97` overrides `canBeTransformedToPowerUpByMatch()` to false). Once a combination handler marks it for removal, it also loses match eligibility. The same distinction separates a matched ordinary candy (matchable and potentially anchor-eligible) from a Color Bomb (color 0, non-matchable) or temporary item.

### Additional source subtleties

- `TemporaryItem` overrides `isToBeRemoved()` to true and `canBeTransformedToPowerUpByMatch()` to false, but does not override `canBeMatched()` (`board/TemporaryItem.as:3-21`). Since `canBeMatched()` checks the private `_toBeRemoved` field rather than the virtual `isToBeRemoved()`, a temporary item can remain matchable unless separately marked removed, busy, or destroyed.
- New items created through `Board.setPowerupAt` (`Board.as:2140-2182`) are inserted through `removeItem`/`__createNewItemAt` into a `FallingColumn` rather than directly into `_m`. They are therefore absent from `_mInt` during the immediate `MatchProcessor` pass and enter `_m` on a later falling-column snap (`FallingColumnLogic.as:219-250,266-285,590-608`).
- `ItemFactory.getPowerupCoord` (`board/ItemFactory.as:416-453`) first checks swapped coordinates, then shuffles all ordered match cells using the ItemFactory MT stream and picks the first cell satisfying `!hasDestructionItem() && canBeTransformedToPowerUpByMatch()` (`:455-458`). This is why a Fish match can still create a Color Bomb at a regular blue cell while never anchoring on the Fish.

## Handler matrix (source)

Paths below are under `board/swaps/` unless noted. Runtime confirmation is in the next section.

| Pair | Handler / lookup | Mutations before `MatchProcessor` | Swapped colored occupants matchable? | Post-swap five-match |
|---|---|---|---|---|
| Color Bomb + regular (prior) | `ColorBombSwap.as:16-35` | Marks only the Color Bomb for removal at its post-swap cell; regular partner untouched | Regular partner remains matchable; Color Bomb color 0 | Resolves; match-created special anchored at swapped regular cell survives snapshot |
| Fish + Striped (prior) | `SwedishFishStripedSwap.as:21-37` | `addForRemoval(from/to)` both; `Temp_Blank(30)` + `DPlan_Simple`, `destroyTicks=0`; Fish trigger striped; partner `special=0` | Neither (`_toBeRemoved=true`, `isBusy()==false`) | Suppressed |
| Fish + Wrapped | `SwedishFishWrappedSwap.as:21-40` | `addForRemoval(from/to)` both; `Temp_Blank(20)` + `DPlan_Simple`, `destroyTicks=0`; Fish trigger wrapped; partner `special=0` | Neither (`_toBeRemoved=true`) | Suppressed |
| Fish + Color Bomb | `SwedishFishColorBombSwap.as:21-40` | `addForRemoval(from/to)` both; `Temp_Blank(30)` + `DPlan_Simple`, `destroyTicks=0`; Fish trigger Color Bomb; Color Bomb `special=0` | Neither (`_toBeRemoved=true`; Color Bomb also color 0) | Suppressed |
| Striped + Striped | `StripedStripedSwap.as:17-38` | `Board.transform` both swapped cells to LINE/COLUMN (colors unchanged, plans replaced), then `addForRemoval(from/to)` both with ticks 0 | Neither (`_toBeRemoved=true`) | Suppressed |
| Striped + Wrapped | `StripedWrappedSwap.as:23-84` | Scans clamped 3x3 around active item at destination; builds `Temp_Blank(40)` and `DPlan_3x3`/`DPlan_Simple`, sets `destroyTicks=0`, and calls `addForRemoval(x,y,20)` on every unlocked non-ingredient/non-frog cell in the 3x3 (both swapped cells are inside: active is center, passive is adjacent) | Neither; all affected 3x3 cells have `removalTicks=20` and/or `_toBeRemoved=true` | Suppressed (line broken by busy/removed cells) |
| Wrapped + Wrapped | `WrapWrapSwap.as:19-40` | Creates two offline `Temp_Wrapped` items with new IDs and `DPlan_Bomb_5x5`; assigns `DPlan_Bomb_5x5` to active/passive; `addForRemoval(from/to,0)` both | Neither (`_toBeRemoved=true`); offline `Temp_Wrapped` items are not in `_m` during immediate match check | Suppressed |
| Color Bomb + Striped | `StripedColorBombSwap.as:24-76` | Scans same-color transformable cells excluding partner: existing same-color stripes get `setRemovalTicks(27+8k)` (`_toBeRemoved`, busy); other same-color cells replaced with `Temp_Line`/`Temp_Column` via `setPowerupAt` (inserted into falling column, off `_m` during immediate match check); Color Bomb and partner get `Temp_Blank(48)` + `DPlan_Simple` and `destroy()` (`_destroyed=true`, `destroyTicks=5`) | Neither swapped item; partner destroyed, Color Bomb destroyed; converted same-color temps are absent from `_m` at immediate match check | Suppressed |
| Color Bomb + Wrapped | `WrapColorBombSwapToWraps.as:19-63` | Scans same-color transformable cells excluding partner: existing wraps and converted wraps get `setRemovalTicks(27+4k)` (busy/`_toBeRemoved`); Color Bomb and partner get `Temp_Blank(48)` + `DPlan_Simple` and `addForRemoval(x,y,0)` | Neither; all same-color wraps are busy/`_toBeRemoved`; converted wraps are inserted into falling columns and also have removal ticks | Suppressed |
| Color Bomb + Color Bomb | `ColorBombColorBombSwap.as:17-26` | `DPlan_ColorColor` setup; `addForRemoval(from/to,0)` both | Both color 0 and `_toBeRemoved` | No ordinary line through either cell; suppressed trivially |
| Fish + Fish | **No table entry** in `SwapSpecialCandyTableFactory.as:57-93` | Handler lookup returns null (`SwapSpecialCandy.as:23-43`); no mutation | Both Fish stay matchable (colors intact; inherited `canBeMatched`) | Match-forming swap is accepted by `isSwapReaction` and the ordinary five-match resolves; non-matching swap fails/reverts |

Notes:

- Every Flash special-special combination handler marks or destroys both swapped colored occupants (or, for Striped + Wrapped, marks the entire 3x3 including both) before `MatchProcessor`. This is why the blanket two-special branch in the current engine produces the same precedence for all Flash-supported special-special pairs.
- Drag direction is symmetric for every handler (`SwapSpecialHashCalculator` sorts hashes; Fish is selected by special type; both from/to cells are marked). Striped + Striped swaps which swapped cell receives LINE vs COLUMN depending on from/to, and Striped + Wrapped centers its 3x3 on the active destination, but both directions still suppress the match.
- `StripedColorBombSwap`'s converted `Temp_Line`/`Temp_Column` items can remain individually matchable after they later enter the grid; that is a later-tick interaction outside immediate swap precedence. In the immediate pass they are in falling columns, and the partner is destroyed, so no five-match through the swap is classified. `WrapWrapSwap` similarly creates offline `Temp_Wrapped` items that can later become matchable while their countdown runs.
- Excluded from this matrix: Jelly Frog and UFO subclasses, shielded/locked cells, and `_freeSwitchAccepted` swaps where the swap handler is bypassed (`Board.as:1252`).

## Runtime fixtures

Harness baseline: `MysticCCS/CandyCrushSaga` commit `3519c279c64aac7dca5e80b7ad280263e2456058`, `CandyCrushGame.swf` SHA-256 `40fc784f46d567d0f39cab6a2f21773230dadee10db643804c6ee3d5a8e18dc5`, FFDec 26.6.0 export, Ruffle web 0.8.0 with the patched editor copy (`CCEditor-runtime.swf`) and real mouse drags in headless Chrome (WebGL2).

Fixture layout for every new pair: 9x9, `randomSeed: 12345`, `moveLimit: 50`, `numberOfColours: 6`, `scoreTargets: [100,200,300]`. Base filler uses color ids `[5,2,6,4,3]` = `R,G,Y,P,O` with `(x + 2*y) % 5` (no base blue). Row 4 (`y=4`) has blue regular tiles `002057` at columns 2, 3, 5, 6 and a special tile at column 4; row 5 (`y=5`) has the second special tile at column 4. The fixture is stable before the drag (no pre-existing 3-match). Drag is bottom `[4,5] -> top [4,4]` unless noted. Special tile strings: blue Fish `049057`, red Fish `049055`, yellow LINE stripe `045056`, blue COLUMN stripe `046057`, yellow wrapped `047056`, blue wrapped `047057`, Color Bomb `044`.

| Fixture / pair | Initial top `[4,4]` / bottom `[4,5]` | Observed HUD (approx. frames) | Ordinary match / Color Bomb outcome |
|---|---|---|---|
| `control_regular_up` (prior control) | yellow stripe `045056` / regular blue `002057` | `0` at f0; `200` at f4+ | Five blue match resolves; **Color Bomb created at `[4,4]`** and remains; bottom yellow stripe remains |
| `fish_stripe_line` (prior) | yellow stripe `045056` / blue Fish `049057` | `0` until f13; `60`, `240`, `960`, `1500` after fish effect | Suppressed; four blue regulars intact at f4/f5; no Color Bomb |
| `fish_wrapped_up` | yellow wrapped `047056` / blue Fish `049057` | `0` through f8/f12; later old Fish effect reaches `3800` | Suppressed; four blue regulars intact at f4; no Color Bomb |
| `fish_color_up` | Color Bomb `044` / blue Fish `049057` | Existing Color Bomb visible at f0, consumed during swap; `0` through f16, `60` at f20 from Fish effect | Suppressed; no new Color Bomb; four blue regulars intact early |
| `striped_striped_up` | yellow LINE `045056` / blue COLUMN `046057` | `1620` by f4 from row/column blasts | Suppressed; no 200 match popup; no Color Bomb |
| `striped_wrapped_up` | yellow wrapped `047056` / blue COLUMN `046057` | `12960` by f8 from 3x3/beam blasts | Suppressed; no Color Bomb |
| `wrapped_wrapped_up` | yellow wrapped `047056` / blue wrapped `047057` | `1080` at f2, `2160` at f4, `2220` at f8 | Suppressed; 5x5 blasts; no Color Bomb |
| `color_striped_up` | Color Bomb `044` / blue COLUMN `046057` | Existing Color Bomb consumed; `0` until f2, `1200` at f4, `2520` at f8 | Suppressed; converted same-color temp stripes/blasts; no new Color Bomb |
| `color_wrapped_up` | Color Bomb `044` / blue wrapped `047057` | Existing Color Bomb consumed; `2160` at f4, `4320` at f8 | Suppressed; converted same-color wraps/blasts; no new Color Bomb |
| `fish_fish_up` | red Fish `049055` / blue Fish `049057` | `200` at f2, `260` at f12 | **Match resolves; Color Bomb created at `[3,4]` (row 4, col 3)**; top blue Fish matched and removed; red Fish remains at bottom; no Fish + Fish combination |
| `fish_fish_rev` | same board; drag top red Fish down | `200` at f2, `260` at f12 | Same Color Bomb anchor `[3,4]` and outcome |
| `fish_fish_nomatch_up` | red Fish / blue Fish with no blue line | `50` moves, `0` score throughout | No match, no handler, swap reverts/fails without spending a move; no Color Bomb |

Observations / checks:

- All frames for the seven new suppressed pairs show no persistent Color Bomb sprite. The only new Color Bomb among the new pair fixtures appears in `fish_fish_up`/`fish_fish_rev` at `[3,4]` from f2 onward (dark brown sprite signature >850 dark pixels per frame at that cell; the only other high dark-pixel hits were transient `Delicious!`/`Tasty!` text overlays or score popups, not a board cell sprite).
- The Fish + Fish Color Bomb anchor at row 4 col 3 matches `getPowerupCoord`: the matched top center is the swapped Fish (ineligible anchor; `canBeTransformedToPowerUpByMatch=false`), the other swapped cell is the red Fish at row 5 (outside the blue line), and the seeded MT shuffle over the five ordered cells picks one of the four regular blue cells; it picked column 3. This is the same relative fallback position predicted for the 8x8 regression fixture.
- For Fish + Fish, match score `200` is the Flash five-match score (`size * 40`); the later `260` comes from the matched blue Fish's normal trigger effect. For the suppressed pairs, first HUD jumps are combo-effect scores (e.g. `1620`, `1080`, `1200`, `12960`, `4320`), not five-match scores; Flash's `removedByPowerup` loop batch-scoring quirk makes those values much larger than the project's single-count contract. The HUD values above are reference observations only.
- Fish combos in Flash still show the old 2014 effects (e.g. `fish_wrapped_up` and `fish_color_up` later convert targets to wrapped/Fish items via trigger fish), while the project uses the modern 2025 Fish effects under S02. That difference is independent of the precedence question: in every Flash-supported special-special pair, the swap handler suppresses the simultaneous match; Fish + Fish has no handler at all.
- Frame times are approximate presentation samples, not exact logical timing. Fixtures and screenshots live under `/tmp` and are not committed; the fixture definitions above and source traces are the reproducible evidence.

## Current engine alignment

A temporary 8x8 probe (same geometry as the Fish + Striped regression: row 3 `B B special B B`, Fish/other special at `[4,4]` bottom center, seed `12345`, drag bottom special up) exercised every pair against the current resolver. All produced:

- zero `creation` events;
- zero `damage` events with `match: true`;
- zero new Color Bomb occupants;
- the expected existing combination effect events (e.g. `combo: wrapped-stripe`, stripe cross, bomb conversions, Fish events).

Results by pair (current project scoring, temporary probe only): Fish + Wrapped score `440`; Fish + Color Bomb `830` (old bomb activation event, no new Color Bomb); Striped + Striped `440`; Striped + Wrapped `940`; Wrapped + Wrapped `680`; Color Bomb + Striped `1090`; Color Bomb + Wrapped `1230`; Color Bomb + Color Bomb `1520`; Fish + Fish `240` (project modern three-fish combination, no Color Bomb).

This matches the Flash precedence for every Flash-supported special-special handler (`src/domain/command-resolution.ts:36` executes combination effects and does not resolve `matchGroups` for that swap). No production logic change or new tests were required. Existing `tests/domain/combinations.test.ts` covers all pair effects; `tests/domain/fish-striped-match-precedence.test.ts` covers the previously verified Fish + Striped simultaneous-match case.

### Fish + Fish exception

Flash 2014 has **no Fish + Fish combination handler**. Therefore:

- A match-forming Fish + Fish swap is an ordinary match swap: the five-match resolves, the matched Fish and regular candies are removed, a Color Bomb is created at a fallback regular blue anchor, and the other Fish survives.
- A non-matching Fish + Fish swap fails and reverts without spending a move.
- The project's Fish + Fish = three fish combination is a modern 2025 contract under rule ledger S02, not a Flash 2014 behavior. The current resolver keeps that modern behavior and suppresses simultaneous matches through the blanket two-special branch.
- Static analysis of the documented modern Android APK (1.339.0.2 / 13390020) resolves the Fish + Fish existence and effect count in favor of the existing contract: `CSpecialMatcherFish` registers Fish + Fish mode 0, its `CDestructionPlanFish` effect descriptor requests 3 fish, and modern swap resolution executes special-special handlers before ordinary pattern-match rebuild. See [modern-apk-special-special-precedence.md](modern-apk-special-special-precedence.md). The APK was not executed, so runtime verification remains outstanding; do not extend the Flash matrix itself with modern behavior.

## Remaining limits / follow-ups

- Version-specific Flash SWF evidence for the matrix itself; modern APK static analysis is in [modern-apk-special-special-precedence.md](modern-apk-special-special-precedence.md) and was not runtime-executed.
- The matrix covers ordinary five-match geometry through the swapped cell and the immediate `MatchProcessor` pass. Later-tick interactions of `StripedColorBombSwap` converted `Temp_Line`/`Temp_Column` items and `WrapWrapSwap` `Temp_Wrapped` countdown items are only briefly characterized in source and runtime captures; they are outside immediate swap precedence.
- Jelly Frog/UFO/subclass swap handlers, locked/shielded cells, and free-switch bypasses were not runtime-tested.
- The mechanism is explicit: precedence follows whether swapped colored cells remain matchable (`canBeMatched()`) when match processing rebuilds `_mInt`, not a generic rule that every combination or every match always wins.
