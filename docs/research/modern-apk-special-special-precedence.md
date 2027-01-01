# Modern Android APK special-special precedence and Fish + Fish (static analysis)

[OMP handoff for concurrent match timing](concurrent-match-handoff.md) covers the evidence, remaining investigation and implementation checks.

Status: **static native-code analysis of the documented modern Android APK. No APK was executed or runtime-captured. Version-specific modern-client evidence, distinct from the Flash 2014 reference in [special-special-swap-match-precedence.md](special-special-swap-match-precedence.md).**

## Scope and provenance

- Source bundle: Internet Archive item `com.king.candycrushsaga_1.340.0.2-13400020_2arch_7dpi_25lang_693a481daa57a99f3d937c0fa8dfc9f1`, as documented in [animation-resources.md](animation-resources.md).
- `.apkm` SHA-256: `debbdf6bd4c9185a384c6237472a501cfbd8d82f1d1e7eb1b6f4f50385165c41`.
- Contained `base.apk` SHA-256: `208ecb80f2e35857db57351bfe1543b9d5b4852281df51d17bbf985eaf71d5fd`.
- Decoded manifest: package `com.king.candycrushsaga`, `versionName 1.339.0.2`, `versionCode 13390020`. The archive/bundle identifier says `1.340.0.2`; this report uses the decoded manifest version.
- Native library: `/tmp/candy-crush-research/arm64/lib/arm64-v8a/libcandycrushsaga.so`, SHA-256 `5f7462f00f1a932b5571f9abfa7e44466b0c4ed398932f46369d94e6ae20e77c`. Game logic is in this stripped ARM64 ELF; Java/DEX and bundled resource files are not the resolution authority.
- Tooling: RTTI/vtable inspection, Kuna decompilation and `llvm-objdump` disassembly. Decompiler field/variable annotations were checked against disassembly and vtables where they affect a conclusion.
- No APK or extracted King file is committed to this repository. Addresses below are ELF virtual addresses in the native library.

This is **static code evidence**, not a runtime observation. Server- or profile-provided configuration values, default feature flags, exact tick/visual timing and animation presentation were not executed. Class names come from RTTI where available; otherwise functions are identified by address and observed role.

## Item identities and registered special matchers

`sub_1d6593c` maps board-item type hashes to enum values; the debug type-name table at `.rodata` `0x97d2f3` names the relevant enum values. `sub_1d658f4` compares a 16-byte pair descriptor.

| Hash | Enum | Meaning |
|---|---|---|
| `0x5d651981` | 1 | Striped Row |
| `0xfd158dc5` | 2 | Striped Column |
| `0xd1fdf61f` | 3 | Wrapped |
| `0x91f7daa3` | 5 | Color Bomb / Bomb |
| `0x84be4d88` | 6 | Swedish Fish |

`CGameLogic::Impl` constructor `sub_3180dd0` builds the special-matcher manager at field `0x188` via `sub_31e1f84`. The registered matcher vector includes the following special-special pairs, in order:

1. `CSpecialMatcherBombBomb` (Bomb + Bomb)
2. `CSpecialMatcherBombWrap` (Bomb + Wrapped)
3. `CSpecialMatcherBombLine` (Bomb + striped)
4. `CSpecialMatcherWrapLine` (Wrapped + striped)
5. `CSpecialMatcherLineLine` (Striped Row + Striped Column)
6. `CSpecialMatcherFish` entries:
   - mode 5: Fish + Striped Row (`0x5d651981`)
   - mode 4: Fish + Striped Column (`0xfd158dc5`)
   - mode 1: Fish + Wrapped (`0xd1fdf61f`)
   - mode 0: Fish + Fish (`0x84be4d88` + `0x84be4d88`)
7. `CSpecialMatcherBombFish` (Bomb + Fish)
8. `CSpecialMatcherWrapWrap` (Wrapped + Wrapped)
9. Newer item matchers (Color Bomb with normal types, Coconut, UFO, Frog) and a final `CSpecialSingleMatcher`

Relevant matcher details:

- `CSpecialMatcherFish`: vtable `0x4dcf078`, typeinfo `0x4dcf0a0`, `canMatch` `0x31e61a8`, handler `0x31e61f0`. Mode is stored at object offset `+0x38`; `canMatch` compares the pair descriptor against the matcher's configured pair. Fish + Color Bomb is **not** one of its pairs.
- `CSpecialMatcherBombFish`: vtable `0x4dcf0c8`, `canMatch` `0x31e6e30`, handler `0x31e6e58`. It handles Bomb + Fish separately from the four `CSpecialMatcherFish` modes.
- `sub_31eb338`/`sub_31eb3e0` test matcher pairs in both swap directions, so drag direction does not change which pair matches.

## Swap-resolution ordering

### Pre-swap classification (`sub_3189c04`)

`sub_3189c04` is `CGameLogic::Impl`'s primary-vtable slot 25 (vtable slot address `0x4dc8c88`). It separates forced swaps, concurrent classification and direct swap commit:

- If the command has the forced-copy bit (`a3 & 1`), it clears the field `0xc38` buffer, sets `field_ac1 = 1`, and commits the swap without special or normal match classification. `sub_318dfc0` later skips the special-combination branch when `field_ac1` is set. This is analogous to the Flash free-switch bypass and is excluded from the standard special-special matrix.
- If `GameLogicSettings.EnableConcurrentMatching` (`+0x1d0`) is false, it commits the swap directly and sets state 2. Special-combination checking happens during subsequent state resolution.
- If concurrent matching is enabled, it calls `sub_31eb204(specialMgr, swapCoords)` **before** simulating ordinary matches. If `sub_31eb204` finds a special-special pair, it marks both swapped items through item `vtable+0x4d0(item, 1)`, skips ordinary match simulation, commits the swap and sets state 2. If no special-special pair is found, it temporarily swaps the board and calls `COrthoPatternMatcher` `vtable+0x10` to classify ordinary matches; matched cells are marked via item `vtable+0x4d0(1)`, and the swap is accepted or rejected based on the resulting classification.

### Resolution and combo-first execution (`sub_318dfc0`)

`sub_318dfc0` is called from the logic state machine `sub_3187cdc` with a swap-resolution flag (`a2 = 1`) or ordinary-resolution flag (`a2 = 0`).

1. With `a2 & 1` and no forced-swap flag (`field_ac1 == 0`), it calls `sub_31eb3e0(specialMgr, swapCoords, &ctx)`.
2. `sub_31eb3e0` first checks `sub_31eb204`. It fetches both items at the swap coordinates, calls each registered matcher's `canMatch` (`vtable+0x10`) in both directions, marks both items with `vtable+0x4d0(item, 0)`, invokes the matched matcher's handler (`vtable+0x18`), runs effect hooks, and returns 1.
3. **If a combination executed**, `sub_318dfc0` sets `a2 = 0` and gets `v20` from `COrthoPatternMatcher`'s getter `vtable+0x20` (`0x1d4658c`) **without calling `vtable+0x10` (`0x31ba430`) to rebuild matches**, then passes that cached list to normal match processing `sub_31dfb60`. The state machine clears the matcher cache via `vtable+0x18` (`0x31ba3dc`) at the end of tick processing, and the swap's normal flow does not rebuild it on the combo branch. Thus immediate ordinary-match classification for that swap is skipped.
4. **If no combination executed**, it uses an existing cached match list when present; otherwise it calls `COrthoPatternMatcher` `vtable+0x10` with the board and concurrent-matching setting, then processes matches through `sub_31dfb60`.

Therefore the static modern-client ordering is: **registered special-special combination detection and handler execution precede ordinary pattern-match rebuild/classification; when a combination executes, the ordinary matcher rebuild is skipped for that swap.** This agrees with the Flash 2014 precedence outcome and the project's blanket two-special branch in `src/domain/command-resolution.ts` for all supported pairs, including Fish + Fish. The branch still processes any cached matches passed to `sub_31dfb60`, but normal combo resolution does not populate a fresh match list first.

## Fish + Fish and Fish partners

### Existence and plan creation

Fish + Fish is a registered modern combination (`CSpecialMatcherFish` mode 0). Its handler `0x31e61f0` branches on config bytes `+0x1c5`/`+0x1c4` into `0x31e63c8` or `0x31e68ac`; both branches build the same effect plan:

- Marks both Fish items through `vtable+0x1f8(..., 6)`.
- Selects the partner; for Fish + Fish, the partner is Fish, so the plan's partner-is-Fish flag (`+0x31`) is true.
- Calls `CDestructionPlanFactory` `vtable+0x70` (`0x319f70c`), which constructs `CDestructionPlanFish` via `0x31b2068` (vtable `0x4dcc130`). The handler stores mode `0` in the plan at `+0x18`, the color at `+0x1c`, midpoint at `+0x20`, and partner-is-Fish at `+0x31`.
- The non-mode-0 Fish pair modes are 5/4/1 (Striped Row/Column/Wrapped), selecting the corresponding single-fish behavior via the same plan; Fish + Color Bomb is handled by `CSpecialMatcherBombFish` instead (`handler 0x31e6e58`, which adds fish effect code `0x2a` and marks the Fish partner).

### Effect count: three fish for Fish + Fish

The Fish plan's type ID is 5 (`CDestructionPlanFish` `vtable+0x30` returns 5). During destruction-plan processing, `sub_318b3f0` (called from `sub_318dfc0` resolution at `0x318e7a4` and `0x318e974`) checks for plan type 5 and calls `sub_31b2254` to build an effect descriptor. For a plan whose one-shot flag `+0x30` is clear and whose `mode == 0` or activation counter `+0x2c == 4`:

- effect descriptor `+0x0` = plan midpoint (`+0x20`);
- effect descriptor `+0xc` = **`3` when the partner-is-Fish flag `+0x31` is set, otherwise `1`**;
- effect descriptor `+0x10` = mode (`+0x18`);
- effect descriptor `+0x18` = color (`+0x1c`);
- plan flag `+0x30` is set, so the descriptor is emitted once.

`sub_318b3f0` passes the descriptor to `CGameLogic::Impl` field `+0x200`, which is a `CTorpedoSpawner` (vtable `0x4dd01e8`). `CTorpedoSpawner` `vtable+0x10` (`0x31f8194`) forwards it to a `CGameLogicTorpedo` (vtable `0x4dcf5a8`) whose `vtable+0x10` (`0x31ee690`) calls `0x31ee734`. That routine iterates the selected target entries and spawns one fish/torpedo via `0x31ee998` per entry, stopping when the descriptor count at `+0xc` is reached. Since Fish + Fish sets the partner-is-Fish flag, its descriptor requests **three fish targets** (up to three entries from the target list), matching project rule S02. Non-Fish Fish partners (Striped Row/Column/Wrapped) carry count 1.

This is static evidence that Fish + Fish is a real modern combination and that it produces three fish, not the Flash 2014 no-handler ordinary-match behavior. `CSpecialMatcherFish` also has a concurrent-specific item-marking block in the branch where config `+0x1c4`/`+0x1c5` are both false; the two handler branches otherwise construct the same plan/effect.

## Concurrent matching

`sub_3263b88` binds `ConcurrentMatchingSettings` in `GameLogicSettings`:

| Offset | Serialized name | Use |
|---|---|---|
| `+0x1d0` | `EnableConcurrentMatching` | Gates pre-swap classification, concurrent stability work and threshold flags |
| `+0x1d1` | `UseStasisByGrid` | Feature flag |
| `+0x1d2` | `AlwaysTickBoard` | Allows board ticking from the state-2 path |
| `+0x1d3` | `AlwaysClassifyMovesUnstable` | Affects the swap-unstable classification flag |
| `+0x1d4` | `InstantMatchTickThreshold` | Threshold passed into normal match processing |

No concrete values for these fields were found in the APK bundle's assets/resource files; the binding code defines field names and offsets only. The APK is therefore silent on runtime defaults (likely supplied by live configuration, but that source is not established here).

Code-level effects:

- `sub_3189c04` only performs its pre-swap ordinary-match simulation and its pre-check of `sub_31eb204` when `EnableConcurrentMatching` is true. Either way, the special-special handler still runs through `sub_318dfc0`'s swap-resolution path before ordinary match rebuild.
- `sub_3187cdc` handles state 2 with a stability check when concurrent matching is active; the `AlwaysClassifyMovesUnstable` and `AlwaysTickBoard` settings influence that path. This changes when ordinary matches are processed while the board is moving/unstable.
- In `sub_318dfc0`, when `CBoard+0x78` is false, concurrent matching is enabled, the `CGameLogic::Impl +0x6c8` object's `vtable+0x238` predicate is false and `InstantMatchTickThreshold >= 1`, `sub_31dfb60` receives a packed concurrent flag plus the threshold (bit 32 set, low bits threshold) along with the swap coordinates.
- In `sub_31dfb60`, match records containing either swap coordinate bypass the threshold gate and are processed. Match records not containing swap coordinates require the per-cell item virtual method at item `vtable+0x108` to satisfy the threshold comparison for every cell; otherwise that match record is skipped for that pass. For CBoardItem this is the [consecutive idle update count](modern-apk-gravity-and-fall.md#when-a-landed-match-can-fire).
- For match type 4 records, `sub_31dfb60` passes the `CandyMatcher` concurrent flag (`+0x50`) into `sub_31e1230`; other match types go through `sub_31e10b8` without that argument.

Consequences for the question: concurrent matching **does** change ordinary simultaneous-match behavior by adding pre-swap classification, a stability state-machine path, and threshold-based filtering/delay for match records not involving the swapped cells. It does **not** alter special-special precedence: a special-special swap is recognized by `sub_31eb204` before ordinary simulation when concurrent (and before ordinary matcher rebuild at resolution in both modes), and the combo branch skips the ordinary matcher rebuild. No examined path resolves a special-special combination together with an ordinary line match in the same swap step. Actual runtime behavior depends on the unresolved config defaults and was not executed.

## Project alignment and limits

- **S02 Fish + Fish (three fish):** supported by static APK evidence: registered Fish + Fish mode 0, `partnerIsFish` true, effect descriptor count 3, consumed as the fish/torpedo spawn loop bound. Keep the project's existing three-fish combination.
- **Two-special precedence:** supported by static APK evidence: special-special matcher handler runs before ordinary pattern matcher rebuild, and the combo branch skips that rebuild for the swap. The project's blanket two-special branch (no ordinary match resolution on special-special swaps) agrees; no production logic change is required.
- **Fish + Striped/Wrapped and Fish + Color Bomb:** registered as separate matcher entries/modes; static code confirms their existence and placement ahead of ordinary matching. Fish + Color Bomb conversion-loop details were not fully decompiled, so this report does not claim full effect-level parity with S02 for it.
- **Concurrent matching:** structure and settings mapping are established, but runtime defaults and timing are not; treat it as conditional modern-client behavior. The base item counts idle updates, including the update that completes a fall.
- **Static-only limits:** no runtime APK execution or capture; forced/free-swap bypasses and locked/shielded/blocker interactions are excluded; decompiler output is not source code. This report is version-specific modern Android evidence and does not replace the Flash 2014 reference matrix in [special-special-swap-match-precedence.md](special-special-swap-match-precedence.md).
