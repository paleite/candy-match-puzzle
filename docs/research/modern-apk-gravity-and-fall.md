# Modern Android APK gravity, paving and fall timing (static analysis)

[OMP handoff for concurrent match timing](concurrent-match-handoff.md) covers the evidence, remaining investigation and implementation checks.

Status: **static native-code analysis of the documented modern Android APK. No APK was executed, captured or measured at runtime. Version-specific modern-client evidence, not a parity claim.**

This extends [modern-apk-special-special-precedence.md](modern-apk-special-special-precedence.md) to board layout/occupancy, gravity and fall timing. The repository has no literal `paving` term and no standalone `paving`/`pave` identifier was found in the APK strings; this report treats "paving" as **board topology/occupancy and fall-path routing** ("how cells are laid out and covered by fall paths"), together with when candies fall relative to clears, refill and settle.

## Scope and provenance

- APKM archive identifier: `com.king.candycrushsaga_1.340.0.2-13400020_2arch_7dpi_25lang_693a481daa57a99f3d937c0fa8dfc9f1`; decoded manifest reports **`com.king.candycrushsaga` 1.339.0.2 / 13390020**. Same package and checksums as [animation-resources.md](animation-resources.md) and [modern-apk-special-special-precedence.md](modern-apk-special-special-precedence.md).
- `.apkm` SHA-256: `debbdf6bd4c9185a384c6237472a501cfbd8d82f1d1e7eb1b6f4f50385165c41`; `base.apk` SHA-256: `208ecb80f2e35857db57351bfe1543b9d5b4852281df51d17bbf985eaf71d5fd`.
- Native ELF: `/tmp/candy-crush-research/arm64/lib/arm64-v8a/libcandycrushsaga.so`, SHA-256 `5f7462f00f1a932b5571f9abfa7e44466b0c4ed398932f46369d94e6ae20e77c`. Board logic is in this stripped ARM64 library; DEX/resources are not the resolution authority.
- Method: RTTI/vtable resolution, Kuna decompilation and `llvm-objdump` disassembly. Critical field offsets and constants were checked against disassembly. Addresses are ELF virtual addresses.
- No APK or extracted King file is committed. This is static code evidence only; remote/profile configuration defaults and runtime frame timings are not recoverable from the bundle and were not executed.

Project references used for comparison: [rule-ledger G01/S01/S06](../specification/rule-ledger.md), [`src/domain/transport.ts`](../../src/domain/transport.ts), [`src/domain/spawn.ts`](../../src/domain/spawn.ts), [`src/domain/resolution.ts`](../../src/domain/resolution.ts), [`src/presentation/plan.ts`](../../src/presentation/plan.ts), [`src/presentation/timing.ts`](../../src/presentation/timing.ts) and [presentation pacing](../presentation-pacing-and-semantics.md).

## Fixed logic tick versus per-frame motion

`sub_318715c` is the frame update entry:

- It accumulates `(int)(frameDeltaSeconds * 1000)` into `field_0x2b6`.
- While the accumulator is at least `0x20` ms, it subtracts 32 ms, sets the tick-context delta (`field_0x178`) to `0.032f`, and calls `sub_3187cdc` (the logic tick/state machine). The logic tick is therefore **32 ms (31.25 Hz)** when not paused/gated.
- `sub_3187218` runs once per render frame **before** the fixed-tick loop and calls per-frame board updates, including `CBoard+0x68` (item state 7/8 offset decay via `item+0x48`) and `CBoard+0x58` (falling physics/collision via `item+0x50`). It passes the real frame delta.
- `sub_318781c` runs after the fixed-tick loop for state/endgame transitions.

On the fixed tick `sub_3187cdc`, while the guarding predicates pass, the board maintenance order is:

1. `CBoard+0x38` (`0x31d5b24`): item fixed-tick state updates and **vertical fall start**.
2. `CBoard+0x48` (`0x31d639c`): **diagonal fallback**.
3. `CBoard+0x40` (`0x31d3ce0`): **state-5 removal pass** (see below).
4. `CBoard+0x50` (`0x31d5dd0`): decrement grid-cell timer counters (`cell+0x30` object `+0xc`).

The swap/match state machine runs after this board maintenance. At the end of `sub_318dfc0` (resolution), `CBoard+0x30` (`0x31d7494`, the **spawner/refill transfer pass**) runs first when the resolution entry flag `a2 & 1` is clear (non-swap resolution) and the game/level guards pass; `CBoard+0x60` (`0x31d7180`) then recomputes the board's item-idle flag (`CBoard byte +0x48`) after that spawner transfer. The gate pass reads the previous cached flag.

Consequence: modern logic advances on a fixed 32 ms clock, while visual fall integration and collision run on real frame time. Both are independent of the project's presentation plan; the project's logical tick is abstract (no wall-clock clock) and its `domainTickMilliseconds: 100` is only a nominal presentation reference.

## Board, paving and occupancy representation

- `CBoard` is constructed by `sub_31d352c` (vtable `0x4dce080`) and held at `CGameLogic::Impl +0x130`. Relevant fields:
  - `+0x28`: grid/item source (dimensions via vtable `+0x10`, cell lookup via `+0x28`, cell/item list via `+0x38`; also neighbor checks in `+0x18`/`+0x40` paths).
  - `+0xa0`: `CBoardModel` (vtable `0x4dcd2b8`, constructed by `sub_31c5a58`). Its `vtable+0x48` returns a vector of 20-byte source/destination transfer records consumed by the spawner/refill pass.
  - `+0x78`: random/helper object used by the diagonal fallback shuffle (`vtable+0x20` with tag `"StableShuffle.h"`).
  - `+0x110`: settings pointer (`GameLogicSettings`-style struct); `+0x151`: inverse `EnableConcurrentMatching` flag passed by the `CGameLogic::Impl` constructor.
- Grid cells returned by source lookup (`CBoard+0x28` objects) hold the current item pointer and cell state used by fall/spawn gates. Observed checks include cell field `+0x18 <= 0` for fall/spawn eligibility, and a cell subobject at `+0x30` whose `+0xc` integer is decremented by `CBoard+0x50` and checked by the busy predicate.
- Fallable items are recognized by item-type descriptor byte `+0xb2`; some blocker/state predicates are descriptor bytes `+0xd8`/`+0xd9`/`+0xda` and board-source helper methods (`sub_3130f68`, `sub_312cb7c`, `sub_31300e8`, `sub_3130efc`). The exact mapping to King blocker/frosting/chocolate/overlay classes was not decoded.

This corroborates the project's conceptual separation of playable/occupied/blocked cells and its requirement that blocked cells stop fall paths. It does **not** verify the project's exact frosting/chocolate/overlay rules or its explicit topological edge graph; the modern APK uses board-grid state and board-model records.

## Vertical fall

On the fixed tick, `CBoard+0x38` (`sub_31d5b24`) scans the board **bottom-up** (`y = height-1..0`, `x = 0..width-1`) and for each cell item:

1. Updates the item's fixed-tick state/timers through `item+0x58` (`sub_314a478`) with the 32 ms tick context.
2. If the item is fallable (`descriptor +0xb2`), not in states 4/1/9, its cell gate `+0x18 <= 0`, and not skipped by `UseStasisByGrid` (`settings +0x1d1` with item `+0xb8`), it calls `CBoard+0x100` (`sub_31d57b8`) to scan **downward** from the item's cell.
3. `sub_31d57b8` walks `y+1` while cells are empty and not blocked; it returns the **deepest reachable empty cell** before an obstacle/item/boundary. When `UseStasisByGrid` (`settings +0x1d1`) is set it returns after the first empty cell instead (one-cell step).
4. If the returned grid cell is empty, `CBoard+0x38` calls `item+0x178` (`sub_3149a68`). That routine:
   - computes the visual offset from the destination minus the current grid position,
   - writes the offset fields (`item+0x50` pair and a `-1` adjustment to `item+0x4c`),
   - calls `item+0x30` to **rebind the item to the destination grid cell immediately**,
   - calls `item+0x80` (`0x314a63c`), which enters **state 2** (zeroing `field_0x58` unless the item was already state 2/3).
   - `CBoard+0x38` sets fall speed `0.15f` when the item's pre-pass state was state 1.

Thus, by default, a fixed logic tick can move an item logically more than one row (to the deepest reachable cell) while its visual body animates over the gap. With `UseStasisByGrid` set, the scan returns after one empty cell, producing one-row logical steps. The scan is bottom-up, so lower items are processed first; `CBoard` occupancy is updated in place for subsequent items.

## Diagonal fallback

`CBoard+0x48` (`sub_31d639c`) runs immediately after vertical fall in the same logic tick:

- It iterates rows `y = 1..height-1` and columns, collecting empty destination cells that pass `sub_31d68cc` (checks emptiness, board/cell blockers, active vertical fallers and board-model records; consults `UseStasisByGrid` where applicable).
- For each candidate destination it looks at upper-left/upper-right diagonal cells `(x±1, y-1)` and tests the source item with `sub_31d6c9c` (fallable descriptor, not active/falling/destroyed states, cell/blocker and board-model checks, `UseStasisByGrid` rules).
- If at least two destination cells qualify, the destination coordinate list is Fisher-Yates shuffled using the board random object at `CBoard+0x78` (`Rand` call tagged `"StableShuffle.h"`).
- For each candidate destination it tries diagonal source cells in alternating side order, then moves the chosen source item:
  - `item+0x30(destinationGridCell)` rebinds the item to the destination immediately,
  - `item+0x150(±1.0f, -1.0f)` sets the visual offset,
  - `item+0x1b8` enters **state 1** (controller-driven offset motion).

The vertical pass running first corroborates vertical-supply precedence. The diagonal fallback itself corroborates the existence of diagonal filling for empty pockets. However, candidate destination order is RNG-shuffled in the modern APK and side preference alternates; the project's G01 fallback is deterministic row-major with fixed source order (documented as provisional). Exact treatment of all blockers, dispensers and model entries in `sub_31d68cc`/`sub_31d6c9c` remains unresolved.

## Item states, fall kinematics and collision

`CBoardItem` is constructed by `sub_3148f68` (primary vtable `0x4dc5498`, secondary `0x4dc59c8`). It stores a state config pointer at `+0x18`, current state at `+0x68` (setter `sub_314a8f8`), visual offsets at `+0x48`/`+0x4c`, fall speed at `+0x58`, and a motion-controller object at `+0x180`. `CBoardItemPool` (`sub_3148328`) copies a state config created by `sub_3145000` and passes it to every item.

Static defaults in `sub_3145000` (all values are overwritten when the noted settings flags are set; the input `a3` is read from the outer constructor field passed as `((uint*)outer)[0x179]`, whose domain meaning is not established):

| Config offset | Static value | Use in observed code |
|---|---|---|
| `+0x00` (float) | `5.5f` when `a3 <= 999`, `10.725f` otherwise; overridden by settings `+0x1c4` when byte `+0x1c8` is set | Linear offset decay speed for item states 7/8 in `item+0x48` |
| `+0x04` (float) | `0.032f` when `a3 <= 999`, `0.0624f` otherwise; overridden by settings `+0x1cc` when `EnableConcurrentMatching` (`+0x1d0`) is set | Fall acceleration in item states 2/3 |
| `+0x08` (float) | `0.4f` | Fall-speed cap in states 2/3 |
| `+0x0c` (int) | `4` | Copied to item `+0x134`; threshold for state 4 timer |
| `+0x10` (float) | `5.5f` | Additional controller parameter |
| `+0x14` (byte) | low byte of settings `+0x1d4` (`InstantMatchTickThreshold`) | State-2 physics guard alongside item flags `+0x150`/`+0x149` |
| `+0x15` (byte) | constructor argument | Ground/position guard flag |

Item motion paths observed:

- **State 2 (vertical fall from idle / rebinding):** per frame `item+0x50` (`sub_314a0ac`) integrates `speed += config[+0x04] * (int)(frameDeltaMs) / 32`, caps at `0.4f`, and moves the visual offset by `speed * frameDeltaMs / 32` along the item's transformed grid vector. On the fixed tick, `item+0x58` returns state 2 to state 0 when the visual offset reaches zero.
- **State 3 (spawner drop):** entered by `item+0x1e8` when a source item is transferred into the board (see refill below). It uses the same acceleration profile and transitions to state 2 after its progress/timer condition passes.
- **State 1 (diagonal fallback):** visual offset driven by the item's motion-controller object (`+0x180`) each frame; fixed tick returns to state 0 when offset reaches zero.
- **State 4:** controller-driven offset plus timer accumulation `field_0x138 += frameDelta * 30`; fixed tick transitions to state 5 when the timer exceeds `item+0x134` (default config value `4`). `item+0x78` enters state 4.
- **States 7/8:** per-frame linear offset decay using config `+0x00`; `CBoard+0x68` detects state-7 exit and invokes the board callback at `CBoard+0x40`'s embedded game-logic subobject.
- **State 5:** removal-ready; consumed by `CBoard+0x40` later in the same fixed-tick pass (after the vertical and diagonal fall passes).

Per-frame `CBoard+0x58` (`sub_31d58b4`) scans cells bottom-up. For every item in state 2/3 it computes the vertical gap to the item below using grid coordinates, config values and current offset; if the gap is `< 0.99f`, it aligns the upper item's offset to the neighbor and copies the neighbor's fall speed. It then calls `item+0x50` for every item. This is a physical collision/stacking model absent from the project's uniform move tween.

A derived consequence of the default `0.032` acceleration and `0.4`/tick cap (zero initial speed) is roughly 0.25 s for the first cell and 0.36 s for two cells before any collision/override, versus the project's uniform 0.12 s per cell. This is arithmetic from static constants, not a runtime measurement; runtime values can be overridden by settings/profile data.

## Removal, refill and settlement gates

### Removal/clear pipeline

- `item+0x78` (`sub_314a608`) enters state 4 and sets item field `+0x130` to `-1`.
- State 4's timer increments per frame at `frameDelta * 30`; fixed tick `item+0x58` moves it to state 5 once `field_0x138 > field_0x134` (default `4` from config `+0x0c`).
- On the fixed tick, **after** vertical and diagonal fall passes, `CBoard+0x40` (`sub_31d3ce0`) collects items in state 5 whose grid item pointer exists, calls `CBoard+0x10` (`sub_31d3bdc`) to detach each (`sub_314b6f8(gridItem, 0)`, `item+0x330`, lifetime/board callback), and sets board busy flag `CBoard byte +0x49 = 1`.
- At the end of resolution, `CBoard+0x60` computes item-idle byte `CBoard +0x48` by checking item states (it sets 1 by default and clears it if any grid item is in an active state such as 1, 2/3, 4, 6, 7 or 9).

The state-4/5 path is the only observed pipeline that detaches an item through `CBoard+0x40` and the lifetime callback; I infer it is the clear/crush removal path. The exact caller that enters state 4 was not traced. It does show that the APK keeps occupancy in the grid until the clear/removal timer completes, whereas the project removes the logical occupant during resolution and delays **presentation** gravity/refill through plan dependencies.

### Spawner/refill transfer

- `CBoard+0x30` (`sub_31d7494`) is called at the end of `sub_318dfc0` only on non-swap resolution when the level/state/pause guards pass.
- It reads the `CBoardModel` record vector (`field_0xa0 -> vtable+0x48`); records are 20-byte entries containing source/destination coordinates and flags.
- For each destination grid cell that exists and is not blocked (`sub_3130efc` false), it calls `CBoard+0xa8` (`sub_31d5608`). That routine finds the matching record, looks up the source grid cell, validates the source item (fallable descriptor, not falling/active/destroyed states, descriptor subtype `+0xd8`, cell gate `+0x18 <= 0`, cell timer state), then calls `item+0x1e8` (`sub_3149b4c`):
  - computes the visual offset from destination minus source with an extra `-1` row,
  - rebinds the item to the destination grid cell,
  - enters state 3,
  - marks the record flag and recurses on the source cell (chainable records).
- Color selection/RNG distribution for new items was not traced; this report only establishes the transfer/placement path and state-3 fall entry.

### Busy/idle and swap resolution gate

- `CBoard+0x80` (`sub_31d7f14`) is the board busy predicate used by the state-2 swap path; it returns true if board flag `+0x49` is set, or a grid item's forwarding method `item+0x428` (delegating to its view/controller object at `+0x78`, `vtable+0x170`) returns true, or a grid cell's timer object (`cell+0x30`, `+0xc >= 1`) is active.
- In the non-concurrent state-2 path, `sub_3187cdc` calls `CBoard+0x80`; while busy it runs item cleanup (`item+0x350` for all grid items and `sub_318d294`) and does not resolve the swap; once idle it sets state 1 and calls `sub_318dfc0(..., 1)` for swap resolution.
- In the concurrent path (`field_f58`/`EnableConcurrentMatching`), the state-2 logic scans for an unstable item (`item+0xf0`, state 8, not state 5), consults a controller state, and can call resolution with `a2=0` while the board is unstable when `AlwaysTickBoard` (`+0x1d2`) or `AlwaysClassifyMovesUnstable` (`+0x1d3`) allows it. The exact unstable/state-8 semantics are only partly mapped.

## Comparison with the project

| Area | Project (G01 / S01 / S06 / source) | Modern APK static evidence | Verdict |
|---|---|---|---|
| Board topology/paving | Explicit DAG topology; campaign emits vertical one-row edges; `canReceiveCandy` requires playable, empty, no frosting/chocolate; overlay allowed as destination but blocks vertical supply; reserved disjoint endpoints; source must be non-moving/non-overlay | Grid-source cell lookup; fall/spawn gates use empty cell, cell `+0x18`, board-source blocker helpers and `CBoardModel` records; exact blocker class mapping not decoded | **Conceptually corroborated** on empty/blocked-cell gating. Overlay/frosting/chocolate specifics and explicit edge-graph model are not verified. |
| Vertical-first gravity + diagonal fallback | Vertical edges priority `vertical` before `diagonal` before `portal`; bounded dynamic diagonal fallback fills pockets with no straight-down supply; vertical supply/dispenser wins | Fixed tick runs `CBoard+0x38` vertical start before `CBoard+0x48` diagonal fallback; diagonal helpers check empty pockets, blockers, items and model records | **Corroborated in order and concept** (vertical first, then diagonal pocket filling). |
| Diagonal candidate ordering | Deterministic row-major destination scan; fixed left/right source order; documented provisional | Fisher-Yates shuffle of candidate destinations using board RNG (`StableShuffle.h` tag); alternating side preference per candidate | **Discrepancy:** modern order is RNG-dependent; project order is deterministic. |
| Logical occupancy vs visual fall | `applyTransport` moves logical occupancy immediately to destination; arrivals next tick; moving/settling sets; match eligibility excludes `moving ∪ settling`; projection reuses planner | `item+0x178` immediately rebinds item to destination grid cell and enters state 2; visual offset/physics animates separately; spawner transfer rebinds and enters state 3; state machine waits on busy/idle in non-concurrent path | **Corroborated in intent** (logical destination ownership at fall start, separate visual motion, busy gate before swap). **Discrepancy:** APK can compact multiple cells in one logic tick (unless `UseStasisByGrid`), while project moves one row per arrival tick; APK busy/state object model differs from project in-flight sets and concurrent matching has no direct project equivalent. |
| Fall kinematics and pacing | Uniform 0.12 s `move` tween, ease none; equal-speed vertical neighbors start together; no acceleration/collision; logical tick abstract; Flash 0.0185/tick² / max 0.4 is documented as reference only | 32 ms fixed logic tick; per-frame acceleration from config `+0x04` (default 0.032 or 0.0624/tick², settings override) capped at 0.4/tick; state 2/3 integration; per-frame collision gap `<0.99f` copies neighbor speed; state 1/4 controller motion; state 7/8 decay | **Discrepancy:** project uniform tween is not modern kinematics. Modern uses accelerated per-frame motion, collision/stacking, and state-dependent offset controllers; runtime setting values/defaults are not in the APK bundle. |
| Clear/removal, refill and settle order | Clear presentation = windup 0.045 s + collapse 0.075 s; gravity/refill plan dependencies wait for destination release; logical removal is immediate in domain; temporary wrapped second blast waits for in-flight settlement; input/gates exclude `moving ∪ settling` | State-4 timer (frame-dt *30, threshold default 4) → state-5 removal pass `CBoard+0x40` after fall passes; board busy/idle flags; spawner transfer `CBoard+0x30`/`CBoard+0xa8` after non-swap resolution moves source items into empty destinations with state-3 offset | **Intent corroborated** (do not fall/refill through clearing cells; settle/busy gating; refill after resolution). **Discrepancy:** APK removal is gated by item-state timers and retains grid occupancy; project removes logical occupancy immediately and delays presentation through plan dependencies. |
| Refill/spawn model | `spawnDispensers` fills a receive-capable dispenser cell directly with a basic weighted color, marks moving, schedules arrival next tick; presentation `spawn` enters from top with 0.12 s if dispenser top-row | `CBoardModel` source→destination 20-byte records; `CBoard+0x30` finds empty destinations, `CBoard+0xa8` validates source item and calls `item+0x1e8` moving it from source cell to destination with `-1` row offset and state 3; record flag and recursive chain | **Concept partially corroborated** (only empty valid destinations receive; fall animation begins in destination). **Discrepancy:** APK transfers pre-existing source items through model entries/state 3; project directly spawns generated candies at dispensers and uses arrival ticks. Color distribution not compared. |
| Falling created specials / reveal timing (S06) | Falling created specials use `reveal: 0` and can move during transport; stationary creations reveal after 0.32 s (special) / 0.42 s (bomb) plus pop; activation waits for creation end and movement; explicitly calibrated, not exact parity | Item state machine has separate state-1/4 controller motion, state-2/3 fall physics, state-4 timer and state-7/8 offset decay; falling creation/reveal mapping to these states was not traced | **Unresolved:** project timing remains calibrated; this analysis did not recover modern creation/reveal timing, so no S06 parity claim. |
| Concurrent/stasis settings | Synchronous turn resolution; no equivalent of board-unstable concurrent ticks; baseline eligibility is `moving ∪ settling` plus transport projection. Opt-in experimental `shadow`/`age-gate` modes add complete-candidate grouping, occupant-keyed idle samples and pass-local swap-coordinate exemption; baseline remains default and no state-8/motion-controller concurrent scheduler was added. | `ConcurrentMatchingSettings` (`EnableConcurrentMatching` +0x1d0, `UseStasisByGrid` +0x1d1, `AlwaysTickBoard` +0x1d2, `AlwaysClassifyMovesUnstable` +0x1d3, `InstantMatchTickThreshold` +0x1d4) affects item config, fall scan (one-cell step), state-2 stability loop and spawner/model gates; defaults not present in bundle | **Conditional project model only:** the experimental idle gate models the native per-record threshold condition; effective settings, runtime stasis and full concurrent/unstable semantics remain unresolved. |

## When a landed match can fire

For the base CBoardItem, the concurrent matcher checks **consecutive item updates ending in idle state 0**. The update that finishes a fall can count immediately. This qualifies the [swap precedence analysis](modern-apk-special-special-precedence.md). The gate applies to ordinary match records when threshold filtering is enabled. It does not delay a record containing either swap coordinate.

### Independent ARM64 trace

I rechecked the ELF hash above and followed both the writer and reader. The constructor at `0x3148f78–90` installs the address point `0x4dc5498`. The paired zero store at `0x3148fcc` covers the counter at item offset `0x140`. Resolve these slots using the ELF relative relocations.

| Slot | Target | Observation |
| --- | --- | --- |
| +0x100 | 0x314b3cc | Tests state at +0x68 for equality to zero |
| +0xb0 | 0x314b318 | Masks out bit zero and compares with 2, accepting states 2 and 3 |
| +0x2a0 | 0x314a8f8 | Changes state and clears elapsed time at +0x60 on transition. This setter does not clear +0x140 |
| +0x58 | 0x314a478 | Updates state, then increments +0x140 for state zero or clears it otherwise at 0x314a5b8–5e8 |
| +0x108 | 0x314b3dc | Reads the 32-bit count at +0x140 |

At `0x314a50c–540`, state 1 needs both offsets zero. At `0x314a580–5b8`, states 2/3 need only vertical offset zero. Both paths can enter state zero before counting. A state change between updates need not reset the count immediately. A fall that starts and finishes between samples could therefore retain prior credit. Whether this happens in play needs a runtime trace.

At `0x31dfbe8–c88` the matcher searches the entire record for either swap coordinate. Otherwise `0x31dfc90–cd8` rejects missing cells or items and uses signed greater-than-or-equal for each count against the threshold. One failure skips the record for this pass. This is a per-record minimum, so a newly landed candy can hold back its own line while another line qualifies.

For example, assume counts of 8, 6 and 0 before the last candy lands. After the landing update they become 9, 7 and 1. Threshold 1 passes immediately if evaluated then. Threshold 2 requires one more idle update for that candy. A swap coordinate anywhere in the record bypasses this check even if a different member has count zero. These are conditional predictions, not measured delays or evidence of the active threshold.

In `src/domain/resolution.ts`, arrivals move from moving to settling and the transport pass clears settling. That exclusion tracks phase membership. It cannot represent different positive idle ages. To distinguish the models in a future capture, compare two independent lines with staggered landings and repeat with a swap endpoint in the younger line. Track landing, first match recognition and visible collapse separately. A uniform presentation delay cannot explain selective eligibility. Keep current mechanics until the active settings and behavior are verified.

**Project conditional model (2027-01-01).** The project now implements this native condition only behind explicit experimental modes (`baseline` default, `shadow` observation and `age-gate`) in `src/domain/match-eligibility.ts`, `src/domain/lifecycle.ts` and `src/domain/match-resolution.ts`; see the [implementation handoff](concurrent-match-handoff.md#experimental-implementation-status-2027-01-01). The project maps one logical tick to one idle sample, counts landing as the first sample, clears intermediate transport, preserves sample counts across fresh resolutions in age-gate mode, and keeps transport projection as an independent deferral condition. No effective Android setting, runtime threshold or native motion/removal timing was observed; the age-gate model is conditional, while separate static builder evidence updated baseline match grouping and match-created special identity.

**Caller and coordinate-lifetime follow-up (2027-01-01).** The matcher `0x31dfb60` is called only from `sub_318dfc0` at `0x318e380` (`sub_3187cdc` calls `sub_318dfc0` for state-2 `a2=1`, state-1/state-2-unstable `a2=0`, and state-5/state-8 passes). Age filtering is enabled only with an active board (`CBoard+0x48 == 0`), `CGameState+0xd4 == 0`, `EnableConcurrentMatching` (`settings+0x1d0`) set and `InstantMatchTickThreshold` (`settings+0x1d4`) at least 1; other paths pass `x7=0` or skip the call. Settings are refreshed from `CGameUpdater+0x940` config and bound under `"ConcurrentMatchingSettings"`; the initial audit found no static defaults or deserializer, while the later static follow-up below found path-level zero defaults via `sub_313c874`/`sub_3105c38` (observer overrides remain unresolved). Swap positions live at `Impl+0x160..+0x16f` as two int32 pairs initialized and cleared to `(-1,-1)`: accepted swap path `label_318a2b8` writes them and enters state 2; failed swaps do not; state-2 result processing clears them at `0x3188338`. `a2=0` passes during active state 2 can still see them; runtime occurrence/order remains unverified.

**Identity and sample-clock follow-up (2027-01-01).** Item `+0x140` is cleared by `CBoardItem` construction (`0x3148fcc`) and pool/board reset (`0x314ad48`), incremented/cleared only by fixed-tick update `0x314a478` based on final state (`0x314a5cc–0x314a5e8`), and read by slot `+0x108` (`0x314b3dc`). The vertical board pass `sub_31d5b24` is the only `item+0x58` sample site, called once per grid item before fall/state/stasis checks; diagonal/removal/spawner passes do not sample. Board passes can be skipped by pause/guard conditions and non-concurrent active-swap freeze; `UseStasisByGrid` skips movement/depth but not sampling. Per-frame state 6/7/8 transitions to state 0 can retain prior credit without a sampled non-idle update; spawn/swap/place transitions also preserve credit until a sampled non-idle state. Pool release resets the counter before free-list reuse, but reused pointers can repeat `+0x190` while `+0x18c` increments; `+0x190`/pointer is not generation-unique. Special creation/conversion path is statically resolved below: `ChangeItemType` -> `ConfigureBoardItem` and the match-creation destruction plan both reconfigure the existing `CBoardItem` in place and reset `+0x140`; the pool-replacement branch is not used by these paths. The project model uses stable occupant IDs and one logical tick per sample, so skipped passes and per-frame credit edges remain documented approximations.

To reproduce with LLVM, set `f` to the ELF path above and check the relocation targets before inspecting the instruction ranges.

```sh
llvm-readelf -r "$f" | grep -E '4dc(54f0|5548|5598|55a0|5738) '
llvm-objdump -d --start-address=0x314a478 --stop-address=0x314a604 "$f"
llvm-objdump -d --start-address=0x31dfbe8 --stop-address=0x31dfcdc "$f"
```

### Static follow-up (2027-01-01)

Four bounded static ARM64 follow-ups on the same ELF SHA-256 (`5f7462f00f1a932b5571f9abfa7e44466b0c4ed398932f46369d94e6ae20e77c`; no runtime capture) tightened the remaining questions:

- **Settings defaults and provenance.** `CGameUpdaterProvider` (`sub_3111950`) passes provider `+0x268` via `sub_3112d64` as arg 61 of `CGameUpdater` (`sub_31031cc`), stored at `CGameUpdater+0x940` (`0x31039a4`). `sub_3105c38` copies this object through `sub_313e720` into settings `+0x1d0..+0x1d4` (`0x31065b4/0x31065cc/0x31065d8/0x31065ec`). The config candidate built by `sub_313c874` at `sp+0x4c0` zeroes all five source fields (`+0x1c1` EnableConcurrentMatching, `+0x1d4` UseStasisByGrid, `+0x1d8` InstantMatchTickThreshold, `+0x1dc`/`+0x1dd` AlwaysTickBoard/AlwaysClassifyMovesUnstable); no direct writes were found before apply. Observer callbacks in `sub_313e720` can mutate the wrapper and source-wrapper setter thunks exist (`0x313fd08..0x313fe34`), but runtime callers/registration remain unresolved. Path-level static defaults are therefore all zero, which leaves the gate inactive unless an override/observer supplies values; no bundled plaintext keys were found and runtime values remain unknown.
- **`CGameState+0xd4` and clean state-2 ordering.** `CGameState+0xd4` starts 0 (`0x319b154`), is set to 1 while entering state 8 (`sub_31885e4` at `0x3188728–0x3188738`; three paths in `sub_3191488`), and cleared on state5→1 (`sub_318781c` at `0x3187a9c–0x3187aac`). Nonzero forces gate filter bits `x7=0` and forces state 6 via `0x31897a8`; exact semantic name is not resolved (endgame/lockdown inference, not pause). On the clean non-concurrent swap path (`f58==0`, board not busy), `sub_3187cdc` enters state 1 and calls `sub_318dfc0(..., a2=1)` at `0x3187f64` with live coords, processes results, then clears coordinates at `0x3188338`; no `a2=0` pass occurs with live coords. Live-coordinate `a2=0` passes require `f58!=0` with pending unstable item/type-4 result (`0x3187dd0–0x3188014`), or busy board (`slot+0x80` true) + `AlwaysTickBoard`; they keep state 2 and coordinates live across 32 ms logic steps.
- **Gate geometry, stale reuse and retry.** Matcher record `+0x40` (geometry span) differs from `+0x28` (filtered members). Rule id 3 span is the unfiltered bbox cross through the anchor; rule id 4 first expands bounds via `sub_31bbecc` in up to two passes over adjacent unclaimed valid same-color cells when both bbox dimensions exceed 1 (second pass only if the first changed a bound), then dispatches on expanded-bbox dimensions/invalid counts: 4×3 `0x31bc8a0` (middle 2×2 base + four corners, 8 cells), 3×4 `0x31bd134` (symmetric, 8 cells), 5×3 with invalid≤1 `0x31bc8a0` (7 cells), 3×5 with invalid≤1 `0x31bd134` (7 cells), else `0x31bdce0` (scan 2×2 seeds x-outer/y-inner, keep the last x with a valid seed and its lowest y, then up to two synchronous 4-neighbor expansion passes inside the expanded bbox; empty span if no seed). Empty span bypasses gate. Record-vector reuse is conditioned on `CGameLogicShuffler` slot `+0x20` (`0x31fb3d0`, state != disabled `0x4fb20c0`), i.e. its active animation states, plus a separate state-2 handler bypass `sub_31eb3e0`; skip `0x31e044c` only advances the record pointer and retry comes from the next allowed state-machine pass (state 1/2/5/8, 32 ms accumulator).
- **Conversion identity, spawner sampling and frame edges.** `ConfigureBoardItem` (`0x319a6e4`) rewrites `CBoardItemData` at `+0x70` in place (`0x312b850`) then calls reset `0x314ac84` (`0x319a87c`/`0x319a880`), clearing `+0x138..+0x147` including `+0x140` while retaining the same item pointer. The match-creation call site is resolved: matcher `sub_31dfb60` invokes anchor `CBoardItem vtable+0x398` (`0x314b1a4`) -> behavior `vtable+0xe0` (`CBoardItemNormalBehavior`, `0x34adf84`) -> `CDestructionPlanFactory` (`Impl+0xa48`) slot `+0x58` (`0x319f548`) -> `CDestructionPlanSpawnItem` (`vtable+0x68=0x31b1eb4`); `sub_318fee0` calls `ConfigureBoardItem` on the same anchor item, so match-created specials retain item/occupant identity and reset idle credit. Vertical pass `sub_31d5b24` samples every occupied grid cell before spawner transfer (`0x3187d90` vs ~`0x318f35c`), including grid-resident source cells, not pending non-grid spawner items; `0x3149b4c` moves the same item to state 3 and its next sampled update clears credit. Direct `+0x140` writes in item code remain ctor/reset/tick; virtual reset sites `0x31aeea8`/`0x31aef20` are unrelated `sub_31aeda0` interface calls on another object's `vtable+0x2b8`, and alias paths remain unresolved. State setter `0x314a8f8` and per-frame 6/7/8→0 preserve `+0x140` until a sample; board/vertical passes skip under guards, including swap-freeze while both coordinate pairs are live and `f58==0`, and multiple 32 ms logic steps can run per frame.
- **Board-idle cache and gate activation ordering.** `CBoard+0x60` (`0x31d7180`) sets byte `+0x48` to 1 (all-idle) and clears it for bound grid items in states `{1,2,3,4,6,7,9}` (state 5 skipped; 0/8/10 ignored). `CBoard` constructor initializes `+0x48/+0x49` to 0 (`0x31d3588`), so the raw constructed board is active; no refresh call occurs in the inspected setup region (`0x3180dd0..0x3183200`) or the post-construction host setup sequence after `0x3180364` (`0x3107330..`), and the only board `vtable+0x60` call targeting `[x19+0x130]` is `0x318f368` at resolution end after spawner transfer. Wrapper primary vtable `0x4dc8868` slot `+0x60` (`0x3180a50`) and secondary vtable `0x4dc88c8` slot `+0x60` (`0x3180990`) forwarding thunks exist for later calls; no static constructor-to-first-refresh path invokes them (external runtime callers remain untraced). Gate setup (`0x318e320–0x318e380`) reads the cached getter (`vtable+0x78`) before calling the matcher: cached 1 supplies `x7=0` and disables age filtering; cached 0 enables filtering subject to `CGameState+0xd4 == 0`, `EnableConcurrentMatching != 0` and threshold >= 1.
- **Wall helper and irregular bbox follow-up.** `sub_312cb7c` is `CandyWallsUtil::HasWallBetween` and reads directional per-item wall bytes at `+0x38..+0x3b`; the project has no wall-layer model, so wall-gated rule-4 corners/expansion cannot be represented and are modeled wall-free. Rule id 4 calls `sub_31bbecc` from builder `0x31ba430` when both bbox dimensions exceed 1; it runs exactly the two-pass boundary expansion over adjacent unclaimed valid same-color cells (the second pass only when the first changed any bound), then its expanded bounds feed invalid counting, canonical helper dispatch and `sub_31bdce0`. The returned boolean reports whether a valid wall-free 2×2 seed exists in the expanded bounds. Expansion/seed live in shared `src/domain/rule4-bounds.ts`; builder claimed-bitmap grouping/claims are resolved and implemented in `src/domain/specials.ts` (claimed anchors skipped, claimed-cell arm boundaries, row+column/bbox claim set/clear, rule-4 active-axis/clamp) and verified against a Unicorn emulator over 200 random boards/418 records; `matchGateCells(..., { expanded: true })` consumes native final bounds without re-expansion.

**Project conditional updates (2027-01-01).** `src/domain/specials.ts` implements the native claimed-bitmap builder for all modes (using shared `src/domain/rule4-bounds.ts`); `src/domain/match-gate.ts` computes the `+0x40` gate span (rule-3 cross; rule-4 base/corner/expansion helpers, exact two-pass bbox expansion, expanded-bbox invalid-count dispatch and last-x seed/fallback expansion using execution-board validity) and consumes already-expanded native record bounds when called with `expanded: true`; age-gate eligibility, swap exemption, observations and deferred liveness use `gateCells`/`gateMemberIds` with empty-span bypass and missing-member reporting. `Resolution.boardAllIdle` plus optional persisted `Game.boardAllIdle` cache the native `+0x48` all-idle flag: non-baseline resolutions default to the constructor's active value and inherit a persisted cache, baseline strips it, and `refreshBoardIdleCache` updates both fields at match-pass completion and logical tick boundaries after same-tick events finish; mid-command refresh was removed from `acceptCommand` to preserve prior-pass reads. `matchGateDecision` reads the cached value: cached all-idle disables age filtering, while cached active enables threshold/swap checks. The active approximation includes `moving ∪ settling`, valid pending arrivals and pending transport events (covering transport scheduled by applied matches/command effects); `MatchObservation` reports `boardAllIdle`/`gateActive`. In-place combination/sugar-crush conversions and match-created specials retain occupant IDs and reset credit through `resetIdleLifecycle` (native `ConfigureBoardItem` reset); match creation suppresses the anchor's transient `remove` event and chains presentation creation for the reused ID; Color Bomb same-command match-created IDs are excluded from the deferred target snapshot to preserve the Flash snapshot-exclusion contract. Color Bomb post-effect match wakeups propagate pass-local swap coordinates in non-baseline modes. Baseline/default age-gate behavior is unchanged; baseline grouping and match-creation identity now follow the static native builder evidence. Remaining conditional limits: absent project wall model, literal retry cadence, native Color Bomb target-snapshot membership for reused creation identity, native removal/animation active-state mapping, external runtime wrapper callers (static setup path invokes no refresh) and runtime implementation of skipped passes/`a2=0`.

## Related documentation observations

- The repository uses no literal "paving" term; G01 is the relevant transport/gravity contract.
- Scout survey found stale documentation unrelated to this APK pass: G02 still says "Defer portals until core gravity works" while portal transport is implemented and tested, and older implementation-audit docs still describe removed presentation components. They are noted here rather than changed as part of the APK corroboration.

## Limits

- Static ELF analysis only; no APK execution, frame capture, or profile/server configuration retrieval. Runtime fall durations, setting defaults, and animation speeds were not measured.
- Exact mapping of King blocker types, overlays, frosting/chocolate and board-model record flags to project layers is incomplete; the runtime stasis/match threshold values and observer overrides, `CGameState+0xd4` semantic name, live state-2 `a2=0` pass ordering, item states 8/10 and the meaning of the `sub_3145000` input `a3` remain unresolved. The audited config-construction path statically zeroes all five concurrent fields, but effective runtime settings are unknown.
- The state-4 entry caller and its animation/visual mapping were not fully traced; the state-4/5 removal interpretation is based on the observed timer, state-5 consumption and lifetime-callback detach path.
- Color generation/refill distribution and special-creation/reveal timings were not established. Match-creation call site and identity are resolved (in-place `ConfigureBoardItem` on anchor `CBoardItem`, credit reset), builder claimed-bitmap grouping/claims are resolved and implemented/verified, and no static constructor-to-first-refresh refresh path was found (wrapper forwarding thunks exist; external runtime callers untraced). Remaining unresolved: wall-gated rule-4 geometry (the project has no wall model for `CandyWallsUtil::HasWallBetween`), native removal/animation active-state mapping, unstable `a2=0` passes, literal retry cadence, native Color Bomb target-snapshot membership for reused creation identity, native match-creation anchor selection (`sub_31e0880` bbox-cross order/cap 7 and unresolved item-type predicates `+0xb6`/`+0xa8`/`+0xda`; project retains Flash ordered-cell selection), swap-freeze/skipped-pass mapping to project ticks and runtime sample cadence. The `0x31aeea8`/`0x31aef20` sites are resolved as unrelated `sub_31aeda0` calls through a different object's `vtable+0x2b8`, not item reset.
- Modern APK findings are version-specific (`1.339.0.2 / 13390020`) and must remain distinct from the Flash 2014 reference and from project calibrations. Baseline match grouping and match-created special identity were updated to the statically resolved native builder/creation evidence; the opt-in idle-gate experiment is documented separately and is not a parity claim, and rule ledger G01 remains a project decision/provisional contract with modern static corroboration and named discrepancies.
