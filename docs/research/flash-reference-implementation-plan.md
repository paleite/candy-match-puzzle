# Flash wrapped-four reference contract and implementation plan

Date: 2026-12-28

Status: **implemented and tested (2026-12-28) for the approved Flash reference contract.** Production implementation and regression tests now exist; section 8 records the finalized discrepancy matrix, intentional deviations and unresolved static-probe choices. This remains version-specific Flash evidence, not a modern-client parity claim. Follow-up: on 2027-01-01 the baseline match traversal and match-created occupant identity were superseded by modern APK static evidence (native claimed-bitmap builder and in-place anchor identity; see rule ledger M03/M04 and concurrent-match handoff); the Flash traversal row below is retained as historical reference.

## 1. Scope and evidence boundary

This contract describes the observed/static behavior of the Flash reference client `MysticCCS/CandyCrushSaga` (`swf/CandyCrushGame.swf`, commit `3519c279c64aac7dca5e80b7ad280263e2456058`, SHA-256 `40fc784f46d567d0f39cab6a2f21773230dadee10db643804c6ee3d5a8e18dc5`, FFDec 26.6.0 export). It is **version-specific Flash behavior**, not an automatic parity claim for modern HTML5/mobile clients. Per `AGENTS.md` and `docs/research/mechanical-evidence.md`, unverified modern behavior remains a proposal until separately reviewed.

Evidence labels used below:

- **Static source:** read from FFDec ActionScript export.
- **Bytecode-confirmed:** verified against FFDec pcode where needed (`canBeMatched`, `calculateReasonableStability`, `_lastSwap`, tick methods).
- **Runtime-confirmed:** observed in Ruffle web 0.8.0 with `CCEditor.swf` loading a controlled fixture and a real drag; see section 6 and `flash-reference-fixtures.json`.
- **Cross-version corroboration:** same pattern/logic present in archived Flash builds, not runtime-tested.
- **Unresolved:** needs a dedicated fixture, runtime run, or target footage.

Reference fixtures live in [flash-reference-fixtures.json](flash-reference-fixtures.json). Full original research is in [wrapped-four-match-investigation.md](wrapped-four-match-investigation.md).

## 2. Normative resolution contract

### 2.1 Inputs and authoritative state

Resolution operates on a settled logical board plus an explicit command context:

| Input | Required content | Why |
| --- | --- | --- |
| Board cells | Occupant identity, color, ordinary/special/temporary kind, mulock/lock/shield state, busy/removal/destroy state | Match eligibility and destruction plans depend on state at each phase boundary. |
| Swap descriptor | Source cell, destination cell, moved occupant IDs, swap axis (`horizontal`/`vertical`), and gesture origin/direction for diagnostics | Creation-anchor preference uses both swapped cells; stripe orientation uses swap axis; gesture reversal must not change result. |
| Last swap | Most recent swap descriptor, including failed/reversed swaps for Flash parity | Flash `_lastSwap` is never cleared and is reused by cascade match checks and creation. |
| Seeded RNG | Game seed and derived `ItemFactory` RNG stream state | Fallback creation-anchor shuffle is deterministic per seed and must not use ambient randomness. |
| Tick/phase | Logical tick occurrence, not animation callback timing | Stability gates, countdown pausing, and phase ordering are logical. |

Presentation/animation must never decide logical outcomes. It consumes logical events emitted by the authoritative resolver.

### 2.2 Phase order (Flash reference)

The Flash tick order in `Logic.tickBoardAndUnstability` / `Board.tickBoard` / `Board.tickDestruction` is:

1. **Board update:** save old positions, portals, falling items, board-item ticks, rebuild `_mInt`, rebuild unified grid, swap check.
2. **Match check (conditional):** `shouldUpdateMatches()` must be true. It runs `MatchProcessor.updateMatchCheck(board.getLastSwap(), lastBlastTriggered)`. Normal play has `_spawnSpecialCandy = true`, so this condition is `calculateReasonableStability()`; `enterLastBlast()` sets `_spawnSpecialCandy = false`, making match updates unconditional during last blast.
3. **Destruction tick:**
   1. `updateWannaDies` (temporary items, blockers, outside-board items),
   2. `updateDestructionPlans` (queued non-immediate plans tick and request targets),
   3. `updateRemovePendingItems` (`_recursionFind` expands pending removals through destruction plans, then marks items destroyed),
   4. `updateRemoveDeadItems` (items whose `destroyTicks == 0` are removed and may insert a destruction item),
   5. empty-tile-hit handling,
   6. move grid items into falling columns,
   7. add items on top / cannons,
   8. `updatePostTickStability`, then reset transient flags.
4. **Stability update:** `updateStability()` saves/updates `_isReasonableStable` and `_isStable`, emits transitions, then clears `_unstableActionThisTick = false` and `_isFirstStable = false`. `calculateReasonableStability()` is false if any active swap exists, if `_unstableActionThisTick` is true, or if falling columns are not empty.

**Contract invariant:** match detection and second-blast triggering are state-driven at phase boundaries. They do not depend on how long an animation runs.

### 2.3 Match detection and eligibility

Decision table for occupants entering `_mInt` (used by `getAllMatches`):

| Occupant state | Enters color match grid? | Evidence |
| --- | --- | --- |
| Ordinary color candy, not busy/destroyed/marked `_toBeRemoved`, not mulocked | Yes, with its color | Static/bytecode `Board.updateIntBoard` + `Item.canBeMatched`. |
| Wrapped candy (ground or match-created) | Yes, with its color, until marked/removed/destroyed | Static/bytecode; wrapped has normal color and no `canBeMatched` override. |
| Striped / color bomb | Yes if `canBeMatched()` and color applies; color bomb has color 0 so it does not form a color line | Static source; color 0 filtered by matcher. |
| Licorice / other special item | Only as far as `canBeMatched()` allows; a match-created anchor must additionally pass `canBeTransformedToPowerUpByMatch()` | Static source. |
| `Temp_Wrapped` before `_toBeRemoved` / `_destroyed` | **Yes in static code:** `TemporaryItem` overrides `isToBeRemoved() => true` and `canBeTransformedToPowerUpByMatch() => false`, but does **not** override `canBeMatched()`; `Item.canBeMatched()` checks private `_toBeRemoved`, not the virtual `isToBeRemoved()`. | Static + bytecode; runtime matchability edge unresolved (probe in fixtures). |
| Any item after match marking (`setRemovalTicks` sets `_toBeRemoved = true`) or destruction | No | Static/bytecode. |

Match scanning follows Flash `MatchPatterns` order, outer patterns then row-major cells, marking all cells of each found match consumed:

1. `MATCH_ID_5` — 5×1, transposable.
2. `MATCH_ID_TorL` — 3×3, not transposable (requires width ≥ 3 and height ≥ 3 at a cell).
3. `MATCH_ID_4` — 4×1, transposable.
4. `MATCH_ID_3` — 3×1, transposable.

`MatchPattern.isMatch` uses `width >= w && height >= h` or, when transposable, the swapped dimensions. Classification uses the match's pattern ID:
- `5` → color bomb,
- `TorL` → wrapped,
- `4` → striped (orientation rule below),
- `3` → no creation item.

**Contract invariant:** a straight four containing a wrapped candy is matched as a color four (`MATCH_ID_4`) unless a higher-priority `5` or `TorL` match consumes the cells first. Wrapped occupancy is not a suppression condition.

### 2.4 Creation anchor and stripe orientation

For a match that creates a special (pattern `5`, `TorL`, or `4`), the match processor:

1. Collects all matched cells in order: vertical arm at `match.x` from north to south inclusive, then horizontal arm west to east excluding `match.x`.
2. Assigns the creation item to an anchor chosen by `ItemFactory.getPowerupCoord(board, cells, lastSwap)`:
   - **First pass:** scan cells in that order. Return the first cell equal to either swapped cell (`xSwappedFrom/ySwappedFrom` or `xSwappedTo/ySwappedTo`) whose item is eligible: non-null, no destruction item, `canBeTransformedToPowerUpByMatch()` true. This excludes wrapped/other specials and temporary items.
   - **Fallback:** copy all cells and apply `Random.shuffle` backed by `ItemFactory`'s `MtRandom`; scan the shuffled array for the first eligible item. Return null if none.
3. Sets the chosen anchor item's destruction plan to the creation item, removal ticks 0, and `destroyTicks = 0`; other matched items keep default `destroyTicks = 4`.

Eligibility differs from anchor-as-creation assignment: `Item.isVeryBasicNonMulockedCandy()` excludes color/striped/wrapped specials and mulocked candies; `TemporaryItem.canBeTransformedToPowerUpByMatch()` is false. The wrapped cell can participate in the match but is never chosen as the creation anchor.

**Stripe orientation decision table (pattern `4`):**

| `SwapInfo` passed to `createSpecial2` | Flash result | Current-contract equivalent |
| --- | --- | --- |
| non-null and `isHorizontal()` true (same y) | `ItemType.LINE`, `DPlan_Line` — clears a row | row-clearing / current `horizontal` special |
| non-null vertical (different y) | `ItemType.COLUMN`, `DPlan_Column` — clears a column | column-clearing / current `vertical` special |
| null | `COLUMN` (`Boolean(param2)` false branch) | column-clearing |

For a **valid direct swap** creating a first-time straight four, the swap axis is perpendicular to the line (see rejected horizontal setup in fixtures): a horizontal four requires a vertical swap, and a vertical four requires a horizontal swap. Therefore direct wrapped-four creations produce column-clearing striped candy for horizontal fours and row-clearing striped candy for vertical fours. The line-vs-swap-axis difference becomes observable for **cascade** matches because the stale `_lastSwap` is reused.

### 2.5 RNG derivation

Flash `EngineFactory` seeds `MtRandom` with `GameConf.randomSeed()` when non-zero (otherwise `GameSeedProvider` chooses a 1–999 seed), calls `nextInt(2147483647)` once, and constructs `ItemFactory` with that derived seed. `ItemFactory` uses `new MtRandom(itemSeed)` for both color generation and `Random.shuffle`; `Random.shuffle` is a descending Fisher–Yates loop (`i = length; --i; j = nextInt(i + 1)`).

For fixed preset-color boards, no color-generation draws occur before the first match, so the fallback shuffle is deterministic from `(gameSeed, inputCellOrder)`. Verified examples:

| Game seed | ItemFactory seed | Shuffled match cells (input order A4,B4,C4,D4) | First eligible with wrapped at C4 |
| --- | --- | --- | --- |
| `12345` | `1845187042` | `[B4, D4, C4, A4]` | `B4` |
| `2` | `1872583848` | `[C4, A4, B4, D4]` | `A4` (wrapped at C4) or `C4` (wrapped at B4) |
| `3` | `218175338` | `[C4, D4, B4, A4]` | `D4` |

Runtime runs matched the `12345 → B4`, `2 → A4`, and mirror `2 → C4` predictions, confirming the seed derivation/shuffle model on the tested board. Any implementation must keep RNG explicit in domain state (no `Math.random`) and document `ItemFactory` seed advancement if random color generation occurs before a match.

### 2.6 First blast and creation insertion ordering

For a straight four containing an existing wrapped candy:

1. The match processor marks all match cells for removal and assigns the creation item to the chosen eligible anchor (which is **not** the wrapped cell).
2. During removal expansion (`_recursionFind`), the wrapped item's existing `DPlan_Bomb` is triggered. Its `setup` snapshots the 3×3 neighbors around the wrapped item (excluding center) at that moment. The creation item does not exist yet, so it cannot appear in the first blast target list.
3. Pending matched items are destroyed. The anchor has `destroyTicks = 0`, so it is removed during `updateRemoveDeadItems` in that tick and inserts the creation item at its current position (grid or falling column) via `DPlan_Simple.getDestructionItem()`. Ordinary matched items, including the wrapped item, have default `destroyTicks = 4`; their `destroy()` happens during pending removal, then `Item.tick` decrements `destroyTicks` over later ticks before `canRemove()` becomes true.
4. When the wrapped item is finally removed, its `DPlan_Bomb.getDestructionItem()` inserts `Temp_Wrapped` (same color; initialized with 5 countdown ticks and `destroyTicks = 10`) at the wrapped item's position. `Temp_Wrapped` has its own `DPlan_Bomb` with no destruction item.
5. Creation items and `Temp_Wrapped` are ordinary falling items during gravity and settle at their new positions before the second blast.

**Contract invariant:** the only reason the creation survives the first blast is that the first blast target snapshot occurs before creation insertion. A same-wave protection flag is not part of the Flash rule.

### 2.7 Stability gate, countdown, and second blast

Critical distinction between two stability reads:

- `shouldUpdateMatches()` uses **freshly calculated** `calculateReasonableStability()` in the current tick: no active swaps, `_unstableActionThisTick == false`, and `hasNoFallingColumns()`.
- `Temp_Wrapped.wannaDie()` reads **stored** `_board.isReasonableStable()`, which is updated at the end of the previous tick in `updateStability()`.

Countdown contract for `Temp_Wrapped`:

- Initial `_wannaDieTicks = 5`.
- `wannaDie()` decrements by one only when `_isReasonableStable` is true; otherwise it pauses.
- The counter is **never reset** on instability. It can only decrease.
- In `tickDestruction`, `updateWannaDiesItemsOnBoard` visits unified-grid items. When `wannaDie()` returns true (`_wannaDieTicks == 0`), it calls `_reallyAddForRemoval`, which adds the item to `_toRemoveCoords` once. Later in the same tick's `updateRemovePendingItems`, `_recursionFind` expands removal through the item's `DPlan_Bomb`, which snapshots the **current** 3×3 neighbors around `Temp_Wrapped` (after gravity) and triggers the second blast.
- `_recursionFind` also discards a pending item when `isToBeRemoved() && !wannaDie()`. Because `TemporaryItem.isToBeRemoved()` is always true, another blaze/plan blasting `Temp_Wrapped` while its countdown is nonzero calls `wannaDie()` and skips it (except potential countdown acceleration/double-call edge noted below).
- If `Temp_Wrapped` is inside the second blast, damage is applied normally. If the created striped candy lies inside that 3×3, it is destroyed and its `DPlan_Line`/`DPlan_Column` is queued/activated; if it lies outside, it is untouched. There is no same-wave protection.
- Second blast origin is the **settled** `Temp_Wrapped` cell at the time of the blast, not the original wrapped cell. For a `Temp_Wrapped` whose column has open space below, gravity moves it before the countdown completes.

**Unresolved edge:** if another destruction plan reaches pending `Temp_Wrapped` in the same tick as `updateWannaDies`, `_recursionFind` calls `wannaDie()` again while `_isReasonableStable` may still be true from the prior tick. That could decrement the countdown more than once in a tick. This interaction is documented in the static probe and needs a dedicated runtime fixture before being encoded as a strict rule.

### 2.8 Cascades and `_lastSwap`

- `Board._doSwap()` creates a new `SwapInfo` and assigns `_lastSwap`, including when invoked for a failed swap reversal (`isFailed = true`).
- No method clears `_lastSwap`; `Board.getLastSwap()` returns the most recent swap descriptor.
- `Logic.tickBoardAndUnstability` passes `board.getLastSwap()` to every `MatchProcessor.updateMatchCheck`, including cascade match checks after gravity settles.
- Consequences:
  - A cascade pattern-4 creation uses the last swap's axis for stripe orientation, even if the swap was made many gravity ticks earlier.
  - Anchor preference checks whether any cell of the new cascade match equals the stale swapped-from/to cells and is eligible.
  - Failed swaps overwrite `_lastSwap` with the reversed-coordinate `SwapInfo`; the physical pair and axis are unchanged.
  - Before any swap, `_lastSwap` is null, so pattern-4 creation chooses column-clearing (`COLUMN`).
- Current repository engine derives orientation from the match line and does not persist a last-swap descriptor; this is a documented divergence to resolve during implementation.

## 3. State-driven evaluation vs plan-driven execution

**Recommendation: use state-driven authoritative resolution with explicit phase boundaries and per-trigger destruction snapshots; emit an immutable logical event trace for presentation.**

| Approach | Fit with Flash evidence | Risks |
| --- | --- | --- |
| Up-front full-board resolution plan | Poor if computed once before resolution | Freezes first-blast targets before creation insertion; cannot model post-gravity `Temp_Wrapped` origin, paused countdown ticks, cascade `_lastSwap`, or temporary-item matchability without inventing protection exemptions. Likely causes the current `protectedIds` complexity. |
| Pure state machine with phase boundaries (recommended) | Matches Flash tick/destruction structure | Requires explicit phase/tick model and deterministic event ordering; presentation must be downstream. |
| Plan per phase/trigger (e.g. destruction plans) inside state machine | Matches Flash `DPlan_Bomb`/`DPlan_Simple`/`DPlan_Line`/`DPlan_Column` semantics | Individual plans must still read live board state at setup/tick time; do not fold into a single upfront plan. |

Concretely, the resolver should expose a deterministic step/advance operation that processes logical phases (input → match scan → match classification/creation assignment → first-blast trigger planning → destruction/removal/insertion → gravity/settling → stability update → delayed second-blast trigger → cascade). Each emitted event carries stable occupant IDs and coordinates, e.g. match detected, first blast snapshot, creation inserted, temporary pending wrapped inserted, gravity settled, second blast snapshot, special activated. Presentation schedules cosmetics from the event trace and never calls back into logic.

## 4. Current engine abstractions to replace or remove

Inspected files (read-only): `src/domain/specials.ts`, `src/domain/match-wave.ts`, `src/domain/execute-effects.ts`, `src/domain/delayed-effects.ts`, `src/domain/match-resolution.ts`, `src/domain/command-resolution.ts`, `src/domain/transport.ts`, `src/domain/eligibility.ts`, `src/domain/damage.ts`, `src/domain/special-effects.ts`, `src/domain/interaction.ts`.

| Current abstraction / behavior | Flash reference invariant | Disposition in plan |
| --- | --- | --- |
| `MatchWave.protectedIds` / `protectedIndices()` and `executeEffects()` skipping `protectedCells`, including for delayed wrapped second blasts; `tests/domain/protection.test.ts` asserting created striped survives delayed effect | First blast snapshots before creation insertion (so creation survives naturally); second blast has **no** same-wave protection and activates a created striped if inside 3×3 (runtime-confirmed F1/F2/F3) | Make first-blast snapshot ordering the invariant; remove delayed-effect protection and update/remove the protection assertion under reviewed contract. Re-evaluate whether any immediate-wave reservation is still needed. |
| Retained wrapped occupant with `armed: true`; `colorAt()` excludes armed wrapped from match detection; `eligibility`/interaction/damage treat armed as special lifecycle | Flash removes original wrapped after 4 destroy ticks and inserts `Temp_Wrapped`; `Temp_Wrapped` is a temporary color occupant whose `canBeMatched()` is inherited, with its own 5-tick stability-gated `wannaDie` and second-blast plan | Replace `armed` retained wrapped with an explicit pending-wrapped temporary occupant/lifecycle (`tempWrapped` id/color/position, `wannaDieTicks=5`, `destroyTicks=10`) and define matchability/swap eligibility to match the reviewed Flash contract. Remove `armed` from ordinary color matching and update callers. |
| `delayed-effects.ts` rescheduling based on `isInFlight` and arbitrary `delayTicks`; reschedule while moving/settling | `Temp_Wrapped` gravity is normal falling; countdown decrements only on reasonable-stable ticks and pauses, never resets; second blast triggers when countdown reaches 0 | Model stable-tick countdown explicitly (pause when not reasonable-stable) and trigger on expiry; keep occupant-ID tracking only for transport/presentation. No rolling reschedule delays. |
| `chooseCreationAnchor()` fixed preference order and row-major fallback (A4 first) | Swapped-cell preference (either swapped cell, in match-cell enumeration order) then seeded `Random.shuffle` fallback over eligible cells; wrapped/temporary/special cells excluded; no fixed row-major fallback | Implement deterministic + seeded selection using explicit domain RNG state; update anchor fixtures with seeds; document RNG draw order. |
| `reserved` and blanket `occupant.special`/`licorice` skips in `chooseCreationAnchor` | Anchor eligibility is `canBeTransformedToPowerUpByMatch()` + no destruction item; temporary items excluded; match-created special is inserted after first-blast snapshot | Retain only eligibility predicates that matter after ordering fixes; do not use reservations as a substitute for phase ordering unless an independent rule requires it. |
| `groups()` derives stripe orientation from match line (`special='vertical'` for horizontal 4 etc.) | Pattern 4 orientation uses `SwapInfo.isHorizontal()` (swap axis); horizontal swap → row-clear (`LINE`), vertical/null → column-clear (`COLUMN`); cascades reuse `_lastSwap` | Persist swap descriptor/lastSwap in state; compute creation orientation from swap axis; distinguish row-clear vs column-clear names explicitly. For valid direct wrapping fours both rules agree, but cascade behavior requires the swap rule. |
| No persisted `lastSwap` for cascades | `_lastSwap` updates on every `_doSwap` including failed reverse swap and is never cleared; cascade scan/anchor/orientation reuse it | Add explicit lastSwap state and a cascade probe fixture before changing behavior. |
| Current match grouping/priority not proven identical to Flash pattern-order matcher | Flash order `[5, TorL, 4, 3]`, row-major, consumed cells; TorL before 4 | Add overlap/TorL fixture or explicitly document intentional deviation; do not silently generalize. |
| Existing armed-wrapped removal path: independent effect can remove armed wrapped and cancel delayed explosion | Flash pending `Temp_Wrapped` is skipped by other destruction-plan recursion while `wannaDie()` false (subject to unresolved double-decrement edge); matchability still inherits color rules | Make pending-wrapped lifecycle explicit; add runtime probe before deciding exact interaction with simultaneous blasts and matching. |

### Abstractions that remain valid

- Occupant IDs and anchors for tracking transport and events.
- Logical event emission separate from presentation.
- Explicit seeded randomness in domain state.
- Bounded resolution (guard against infinite cascade/temporary loops; Flash uses finite plans/counters and tick loops).
- Board topology/overlay/blocker modeling independent of presentation.

## 5. Incremental implementation plan (after fixture/contract review)

1. **Freeze fixture expectations.** Review `flash-reference-fixtures.json` fields and decide which client rules are adopted (Flash vs modern target). Do not wire production tests yet.
2. **Add explicit swap context and lastSwap state.** Carry source/destination/occupant IDs/axis into match resolution; persist lastSwap per Flash lifecycle; make it available to match classification/creation and cascades.
3. **Update stripe orientation + match priority.** Separate row-clear/column-clear semantics from line orientation; implement/test the `[5, TorL, 4, 3]` decision table and document any intentional deviation.
4. **Implement seeded creation-anchor selection.** Replace row-major fallback with swapped-cell eligibility preference plus Fisher–Yates shuffle using explicit MT state; add fixtures for seeds `12345`, `2`, `3` and mirror variants. Verify no hidden RNG draws on preset boards.
5. **Fix destruction/creation ordering.** Ensure first-blast target snapshots occur before creation insertion; anchor removal/insertion and ordinary 4-tick destroy delay are distinct; capture first-blast targets per trigger, not from an upfront plan. Remove same-wave protection for delayed second blasts.
6. **Replace armed retained wrapped with pending temporary occupant.** Insert `Temp_Wrapped` after original wrapped removal; implement 5-tick reasonable-stability countdown that pauses (never resets); trigger second blast at settled cell; define matchability/swap behavior and other-blast interaction from the reviewed contract. Remove obsolete `armed` exclusions that only existed because the original wrapped was retained.
7. **Add cascade cascade/termination tests.** Verify stale-lastSwap orientation/anchor and bounded resolution; verify second-blast failure when created striped is outside 3×3; verify `Temp_Wrapped` settled position after multi-row gravity.
8. **Add runtime/runnable fixture harness (research/tooling only).** Keep the Ruffle/editor compatibility approach documented as a dev harness if it is retained; do not ship a patched proprietary SWF in production assets or repo. Alternatively implement a small local fixture harness using only our own code for deterministic domain checks.
9. **Re-run lint, typecheck, build, and scoped tests only after implementation edits.** No production checks were run for this documentation-only pass.

## 6. Verification matrix

| Fixture / probe | What it locks | Evidence now |
| --- | --- | --- |
| `variant_a_regular_completes_vertical` | Swapped-destination anchor B4; vertical-swap column stripe; first blast before creation; gravity to row 5; second blast activation | Static + runtime-confirmed (Ruffle) |
| `variant_b_wrapped_completes_vertical_seed_12345` | Wrapped matchable; wrapped excluded as anchor; seeded shuffle → B4; activation | Static + runtime-confirmed |
| `variant_b_wrapped_completes_vertical_seed_2_anchor_outside` | Seed-dependent shuffle → A4; creation stays at [1,4]; second blast misses it; no activation | Static + runtime-confirmed |
| `mirrored_variant_b_wrapped_vertical_seed_2` | Mirrored row `B W B B`; seed → C4; gravity; activation clears column 3 | Static + runtime-confirmed |
| `wrapped_endpoint_variation_static` | Wrapped at endpoint; swapped destination anchor; blast boundary behavior | Static only |
| `variant_b_horizontal_wrapped_move_rejected` | No positive horizontal wrapped-in-four setup from a stable board | Static logical proof |
| `temp_wrapped_matchability_and_lifecycle` probe | Inherited matchability, countdown no-reset/pause, skip in other plan recursion, unresolved match interaction | Static + bytecode; runtime interaction unresolved |
| `last_swap_lifecycle_and_cascade_orientation` probe | `_lastSwap` updates on failed swap, never cleared, cascade orientation/anchor reuse | Static + bytecode; fixture pending |
| `match_priority_torl_over_four` probe | Pattern-order and TorL precedence | Static + bytecode; overlap fixture pending |

Runtime harness notes (research only): Ruffle web 0.8.0 selfhosted in headless Chrome with WebGL2; `CCEditor.swf` loaded fixtures via `gameconf` flashvar (`#` → `"`). Ruffle 0.8.0 rejected the possessive regex `/^[01]++$/` in `BinaryStringConverter` during editor `gameConfCopy`, so a temporary copy `/tmp/CandyCrushSaga/swf/CCEditor-runtime.swf` changed only that regex literal to equivalent `/^[01]+?$/`; the gameplay `CandyCrushGame.swf` remained untouched. This is an editor/player compatibility workaround, not a modification of game rules. Original `CCEditor.swf` alone fails at Play under Ruffle with the same error for its default level, so this is a Ruffle/AS3 regex limitation rather than a fixture defect. Without WebGL2, Ruffle's Canvas renderer also fails at `BitmapData.draw` during `startGame`.

## 7. Open questions to resolve before strict implementation

1. **Temp_Wrapped match interaction:** if a settled `Temp_Wrapped` is color-matched before its countdown expires, what exact outcome (new special creation, removal ticks, second-blast timing) occurs? Static code predicts it can enter `_mInt` and be marked `_toBeRemoved`, while its overridden `wannaDie` continues to ignore `_removalTicks`; runtime confirmation needed.
2. **Temp_Wrapped vs another blast in the same tick:** `_recursionFind` calls `wannaDie()` while filtering pending items; confirm whether this can double-decrement countdown.
3. **Cascade fixture:** construct a deterministic gravity cascade with wrapped four and horizontal/vertical prior swap to verify `_lastSwap` orientation and anchor reuse.
4. **T/L overlap fixture:** construct a cascade (not a first-time direct swap) where TorL and four overlap; verify exact match-cell consumption and creation.
5. **Modern clients:** no evidence yet that modern HTML5/mobile matches Flash `Temp_Wrapped` matchability, seeded shuffle, `_lastSwap` reuse, or T/L priority. Treat any production adoption as a separate approved contract decision.
6. **Board shape/topology:** Flash fixtures are 9×9 with full Latin fill; current repo domain uses 8×8. Decide how reference fixtures map onto repo topology before writing tests.

## 8. Implementation record and final discrepancy matrix (2026-12-28)

Production implementation landed with regression coverage in `tests/domain/flash-reference.test.ts` plus updated domain characterization/reference suites (`special-groups`, `creation-anchor`, `protection`, `wrapped-timing`, `causal-resolution`, `cascade-settlement`, `chocolate-causality`, `combinations`, `command-resolution`, `presentation-sequencing`, `blocker-damage`).

Key modules: `src/domain/eligibility.ts`, `specials.ts`, `creation-anchor.ts`, `temporary-wrapped.ts`, `random.ts`, `core.ts`, `match-wave.ts`, `match-resolution.ts`, `command-resolution.ts`, `gameplay-rules.ts`, `resolution.ts`, `event-queue.ts`, `execute-effects.ts`, `damage.ts`, `special-effects.ts`, `combinations.ts`, `interaction.ts`, `progress.ts`, `PixiBoard.tsx`, `pixi-art.ts`, `GameScreen.tsx`, `levels/debug.ts`, and `simulation/simulator.ts`.

Fixture adaptation: the 9×9 Flash Latin boards are cropped to the production 8×8 topology (rows 0..7, columns 0..7), which preserves every causal cell for Variant A, Variant B, mirrored Variant B, and the wrapped endpoint fixture. Variant B seed 3 changes one non-causal refill color (`x=2,y=2` blue→red) to isolate second-blast activation from a cascade through the temporary wrapped; the causal match/first blast/gravity support/second blast are unchanged. That cascade interaction is separately tested as the documented static-probe choice.

| Mechanic | Previous behavior | Reference behavior | Implemented behavior | Evidence | Regression test | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Match pattern order and consumption | Connected-component merging of intersecting runs/squares; one special per group; fixed priority | Flash pattern-outer row-major `[5, TorL, 4, 3]`; clamped arms; consumed anchor cells; overlapping lower-priority matches remain | Historical Flash traversal implemented 2026-12-28; superseded 2027-01-01 by native claimed-bitmap builder in `src/domain/specials.ts` (M03); canonical project cell arrays remain row-major and creation-anchor order remains vertical-then-horizontal | Static + bytecode Flash source; modern APK static evidence supersedes traversal | `special-groups.test.ts`, `flash-reference.test.ts` | Superseded 2027-01-01 by native claimed-builder baseline |
| Wrapped color match participation | Armed wrapped occupants excluded from `groups()` | Wrapped contributes color; `Temp_Wrapped` inherits `canBeMatched` in static code | `canParticipateInColorMatch()` includes wrapped and temporary wrapped; temporary wrapped cannot become a creation anchor | Static + bytecode; runtime unresolved for temp match interaction | `special-groups.test.ts`, `flash-reference.test.ts` static-probe test | Implemented; temp-match interaction documented unresolved choice |
| Creation-anchor selection | Destination/source order, fixed intersection/row-major fallback | Flash vertical-then-horizontal ordered cells; eligible swapped coordinate first; else seeded MT Fisher–Yates shuffle; no eligible cell means no creation | `creation-anchor.ts` + persisted `Game.itemRng`; swapped-coordinate scan returns before shuffle; shuffle consumes RNG even on no eligible cell | Static + runtime-confirmed fixtures | `creation-anchor.test.ts`, `flash-reference.test.ts` Variant A/B seeds 12345/2/3, mirror, endpoint | Implemented |
| RNG stream and persistence | Mulberry32 for refill and fixed fallback; no ItemFactory seed/stream | `MtRandom` seeded from game seed via `nextInt(2147483647)`; shared refill/creation-anchor stream; descending Fisher–Yates | `random.ts` MT19937 state (`seed/index/words`); `deriveItemRng`; `spawn.ts` draws MT; `Game.itemRng` persisted by attempt schema; replay deterministic | Static + runtime-confirmed seeds | `creation-anchor.test.ts`, `flash-reference.test.ts` seeds/replay/persistence, `wrapped-timing.test.ts` | Implemented |
| Stripe orientation and lastSwap | Orientation from match line; no persisted last swap | Pattern-4 horizontal swap → row clear; vertical/null → column clear; `_lastSwap` never cleared, including failed swap reversal, reused by cascades | `creationSpecial(pattern, lastSwap)`; `Game.lastSwap` updated on accepted and failed physical swaps; `resolveMatches` uses persisted descriptor | Static + runtime-confirmed F1/F2/F3 | `creation-anchor.test.ts`, `flash-reference.test.ts` lastSwap/failed swap | Implemented |
| First-blast snapshot and creation insertion | `protectedIds`/`protectedIndices`/wave protection across delayed blast | First `DPlan_Bomb` snapshots current neighbors before creation item exists; no blanket second-blast protection | Removed protection sets and `delayed-effects.ts`; match/command resolution executes effects/removal before creation/temporary insertion; second blast activates included created stripe | Static + runtime-confirmed | `protection.test.ts`, `flash-reference.test.ts` Variant A | Implemented |
| Wrapped lifecycle and pending occupant | Retained ordinary wrapped with `armed: true`; rolling reschedule by in-flight check | Original removed; `Temp_Wrapped` inserted with color/provenance, 5 stable ticks, `destroyTicks=10`, current-position second blast | Explicit `TemporaryWrapped` occupancy metadata; `temporary-wrapped.ts` insertion/stability/second-blast; original wrapped id absent after first blast | Static + runtime-confirmed color/position; countdown source static | `wrapped-timing.test.ts`, `protection.test.ts`, `flash-reference.test.ts` | Implemented |
| Stability countdown timing | Arbitrary delay/reschedule while moving/settling | Countdown decrements only when stored previous-tick reasonable stability is true; pauses without reset; fresh stability schedules match checks | `Resolution.stability.previousReasonableStable`; phase-6 `stability` event; `calculateReasonableStability`; countdown never resets; stability reaches zero once per tick | Static + bytecode; runtime timing not measured | `wrapped-timing.test.ts`, `flash-reference.test.ts` Variant A countdown/decrement | Implemented (single decrement per tick chosen for double-call edge) |
| Second blast activation and boundaries | Same-wave protection prevented activation; current anchor captured only via moving occupant ID | Second blast snapshots current settled 3×3, clips boundaries, recursively activates included specials exactly once, outside creates no activation | `resolveStabilityTick` uses current occupant cell, filters playable cells, shares wave activation dedup, schedules transport; created stripe inside activates, outside remains | Static + runtime-confirmed F1/F2/F2_A4/F3; endpoint static | `flash-reference.test.ts` Variant A/B seeds/mirror/endpoint/multi-row/multiple specials, `protection.test.ts` | Implemented |
| Independent blast interaction with pending temp wrapped | Armed wrapped could be removed by another effect, canceling delayed blast | Static `_recursionFind` skips pending `Temp_Wrapped` while `wannaDie()` false; Fandom corroborates non-removal by other effects | `canBeRemovedByEffect` and `canActivateDestructionEffect` skip temporary wrapped; bomb/fish target filters exclude it; ordinary damage/layers still apply | Static + community corroboration; runtime unverified | `protection.test.ts` independent blast, `blocker-damage.test.ts` both pulses | Implemented narrowly; double-decrement unresolved |
| Deferred match ownership and causes | Preferred occupant/anchor claims plus causes | Independent owner causes and stable member IDs; deferred formations re-resolve on settled board | `MatchContext` stores cause owners only; `resolveMatches` preserves intersecting owners/causes and pending request causes; `recordDamage` prunes; `completeCommands` checks deferred/pending/arrival/temp causes | Architectural invariant + tests | `causal-resolution.test.ts`, `cascade-settlement.test.ts`, `chocolate-causality.test.ts` | Implemented |
| Failed swap context | No persisted failed swap descriptor | Failed swap reversal overwrites `_lastSwap` with reversed descriptor; pair/axis same | `advanceResolution` rejected physical attempt sets `lastSwap.failed=true` with swapped occupant IDs, no move/RNG spend; accepted swap persists descriptor | Static + bytecode Flash source | `flash-reference.test.ts` failed swap | Implemented |
| Modern-client / unsupported features | Research-only boundary | Flash evidence does not establish modern HTML5/mobile parity | No modern parity claim; version-specific Flash contract only; Fish extension labeled project extension | Scope constraint | Documentation | Intentional deviation / unsupported |

Unresolved static-probe choices (not claimed as runtime-confirmed Flash behavior): (1) temporary wrapped color matching is enabled per inherited static `canBeMatched`, and a full Latin Variant B seed-3 cascade can match it before countdown expiry; tests isolate both that interaction and the clean second-blast activation; (2) independent blasts skip pending temporary wrapped and cannot double-decrement countdown; (3) `resolveStabilityTick` decrements at most once per logical tick; (4) no dedicated runtime fixture was added for these edges in this pass — the existing Ruffle harness was not extended, so they remain explicitly isolated static-probe choices for future runtime confirmation.
