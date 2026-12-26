# Implementation Plan: Direct versus adjacent damage

## Goal

Separate direct hit cells from adjacent blocker cells in match damage and apply each layer rule independently. After this change, an adjacent match hit damages frosting, chocolate, and licorice only. It no longer damages jelly under a blocker, damages overlay, or removes a non-licorice occupant. Direct hits damage overlay, occupants, jelly, frosting, and chocolate with exact per-effect accounting.

## Current state

Current repository facts:

- `src/domain/special-effects.ts` exports `matchDamageCells(game: Game, matched: readonly number[]): number[]`. The function starts with a `Set` of matched cells. It adds each orthogonal neighbor that has `game.frosting[neighbor]`, `game.chocolate[neighbor]`, or `game.board[neighbor]?.licorice`. It returns one flat cell list with no direct/adjacent distinction.
- `src/domain/match-resolution.ts` `resolveMatches` calls `executeEffects(next.game, [{ cells: matchDamageCells(next.game, pattern.cells) }])` for each match pattern.
- `src/domain/effects.ts` exports `countEffectHits(effects: readonly (readonly number[])[], cellCount: number): number[]`. It deduplicates each effect with `new Set(effect)`, adds one hit per cell per effect, and sums hits across effects into one count array.
- `src/domain/damage.ts` `applyDamage(game: Game, effects: readonly (readonly number[])[])` uses `countEffectHits`. For each cell it removes a non-armed occupant only when `hits[index] > game.overlay[index]`. It reduces `overlay` and `frosting` by the total `hits[index]`. It removes chocolate when `hits[index] > 0`. It reduces `jelly` by `Math.max(0, hits[index] - game.overlay[index])`.
- `src/domain/execute-effects.ts` exports `Effect` as a direct-cell variant with `cells` and optional `suppressActivation`, or a fish variant with `fish`, optional `special`, `excluded`, and optional `reservations`. `executeEffects` activates specials from `effect.cells`, filters retained armed wrapped cells from `effect.cells`, calls `applyDamage(game, [effect.cells.filter(...)])`, and emits `{ kind: 'damage', cells: effect.cells, removedIds }`.
- `src/domain/core.ts` `Game` contains `board`, `jelly`, `frosting`, `chocolate`, and `overlay`. `Candy` has mutually exclusive `special`, `licorice: true`, and `armed: true` variants.
- `src/levels/schema.ts` validates `frosting` layers 0 to 5, `overlay` layers 0 to 2, `jelly` layers 0 to 2, boolean `chocolate`, and boolean `licorice`. The schema rejects chocolate on frosting or overlay. The schema rejects licorice on frosting, chocolate, or overlay.
- `src/domain/command-resolution.ts` builds `Effect[]` with `cells` and `suppressActivation`. `src/domain/combinations.ts` `planCombination` returns `footprints` as cell lists that `command-resolution.ts` maps to `cells`. `src/domain/delayed-effects.ts` calls `executeEffects(game, [{ cells: areaCells(...) }])`.
- `src/domain/causality.ts` `recordDamage` detects board occupant removal, chocolate removal, and frosting layer reduction by comparing `state.game` and `game`.
- `src/PixiBoard.tsx` consumes `DamagePresentationEvent` from `src/domain/execute-effects.ts` and renders a flash for every index in `event.cells`.

Current defect: `matchDamageCells` mixes matched cells and adjacent blocker cells in one footprint. `applyDamage` then treats every hit in that footprint as a direct hit. An adjacent match hit can reduce jelly and overlay on the blocker cell. The `hits - overlay` jelly formula also mixes overlay absorption with jelly damage.

The target rule is in [rule ledger](../specification/rule-ledger.md) B01: `Jelly loses layer on occupant removal or direct hit. Frosting loses layer on adjacent match or direct hit. Overlay protects occupant on first hit. Deduplicate per effect, not across effects.` [architecture](../architecture.md) identifies this defect. [mechanical evidence](../research/mechanical-evidence.md) lists B01 and B02 as blocked parity evidence. The [target contract](../specification/target-contract.md) authorizes implementation without controlled observations under the 2026-12-25 maintainer decision.

## Target design

Define `DamageEffect` in `src/domain/effects.ts`:

```ts
export type DamageEffect = Readonly<{ cells: readonly number[]; adjacent?: readonly number[] }>
```

- `cells` is the list of direct-hit cells. Existing `Effect.cells` retains this field name and meaning.
- `adjacent` is the optional list of adjacent-only hit cells. Adjacent cells never appear in `cells` for the same effect.
- `effectTargets(effect, cellCount)` normalizes one effect. It removes duplicate indices from `cells`, removes duplicate indices from `adjacent`, removes `adjacent` indices that are already in `cells`, and throws `RangeError` for a non-integer or out-of-range index. Different effects are never deduplicated against each other.
- `applyDamage(game, effects)` processes effects in array order. Within one effect, it applies all `cells` before `adjacent`. Each cell receives at most one hit from each channel for that effect. Separate effects can hit the same cell again.

Direct and adjacent outcomes:

| Target | Direct hit in `cells` | Adjacent hit in `adjacent` |
|---|---|---|
| `overlay` | Loses one layer. When an overlay layer absorbs the hit, the occupant survives this effect. | No change. |
| Occupant | Removed when `overlay` is 0 and the occupant is not `armed`. | No change for normal or special occupants. Removes a `licorice` occupant. |
| `licorice` occupant | Removed when `overlay` is 0. | Removed. The level schema guarantees `overlay` is 0 on a licorice cell. |
| `jelly` | Loses one layer. One layer per effect even when the same effect also removes the occupant. | Loses one layer only when the adjacent hit removes a `licorice` occupant. |
| `frosting` | Loses one layer. | Loses one layer. |
| `chocolate` | Removed. Sets `chocolateRemoved`. | Removed. Sets `chocolateRemoved`. |
| `armed` occupant | Survives the hit. `overlay`, `jelly`, `frosting`, and `chocolate` still take damage. | No change. |

Accounting details:

- Overlay has independent layers. Each direct-hit effect consumes one overlay layer. A cell with `overlay` 1 and two separate direct-hit effects loses overlay on the first effect and keeps the occupant, then removes the occupant on the second effect.
- Jelly does not subtract `overlay`. A direct hit loses one jelly layer even when overlay absorbs the hit. Overlay protects only the occupant.
- Adjacent hits never affect `overlay` or `jelly` directly. Adjacent chocolate removal does not reduce jelly under chocolate. Adjacent licorice removal is occupant removal, so it reduces jelly by one layer.
- When a direct hit removes an occupant and the cell has jelly, the direct hit and the occupant removal are the same effect. Jelly loses one layer, not two.
- When an effect removes an occupant, `remaining` decreases by one only for a non-licorice, non-bomb occupant whose color equals `game.level.targetColor`. This preserves the current target-count behavior.
- Chocolate is boolean. The first direct or adjacent effect removes present chocolate and sets `chocolateRemoved`. Later hits in the same call do nothing to that cell.
- `matchDamageEffect(game, matched)` returns `cells` equal to unique matched indices. It returns `adjacent` equal to unique orthogonal neighbors not in `cells` that have frosting layers, chocolate presence, or a licorice occupant. Two matched cells adjacent to the same blocker produce one adjacent hit for that blocker because `adjacent` is a set for that match effect.
- `executeEffects` activates specials only from `effect.cells` because `adjacent` is adjacent-only blocker damage. Before `applyDamage`, `executeEffects` filters retained armed wrapped indices from both `cells` and `adjacent`. Its `damage` presentation event uses the union of original `cells` and `adjacent` so adjacent blockers still show a visual effect.
- `resolveMatches` creates one `DamageEffect` from `matchDamageEffect(next.game, pattern.cells)` for each match pattern. Each pattern is one separate effect. Repeating a match in a later resolution step or cascade hits the same blocker again as a separate effect.

### Decisions and unresolved questions

Provisional project decisions:

- **Provisional project decision:** `cells` means direct-hit cells and optional `adjacent` means adjacent-only cells. Deduplicate within one effect. Do not deduplicate across separate effects. This field naming is coordinated with package 02.
- **Provisional project decision:** A direct hit always reduces jelly by one layer, even when an overlay layer absorbs the hit for the occupant. Overlay protects the occupant only. This follows the B01 wording `Jelly loses layer on occupant removal or direct hit` and `Overlay protects occupant on first hit`.
- **Provisional project decision:** Adjacent hits damage only frosting layers, chocolate presence, and licorice occupants. Adjacent hits do not damage overlay, jelly, normal occupants, or special occupants. Adjacent licorice removal triggers a jelly layer loss because it is occupant removal.
- **Provisional project decision:** Both direct hits and adjacent hits remove chocolate. This preserves the existing intent of `matchDamageCells` and supports B02 chocolate removal attribution. Chocolate has no layer counter.
- **Provisional project decision:** Each overlay layer absorbs one direct-hit effect. With `overlay` 2, the first two direct-hit effects keep the occupant and the third direct-hit effect removes the occupant.
- **Provisional project decision:** An `armed` wrapped occupant survives `applyDamage` direct hits. This preserves the current immunity while the delayed wrapped effect resolves. Other layers on the cell still take direct damage.
- **Provisional project decision:** `applyDamage` processes effects in array order and applies direct hits before adjacent hits within one effect. Multi-effect callers get deterministic outcomes. Current callers pass one effect per `applyDamage` call.

Historical and parity evidence:

- [Mechanical evidence](../research/mechanical-evidence.md) B01 and B02 are `Blocked`. No controlled King observations were recorded for direct match, adjacent match, blast, repeated hit, overlay, jelly, frosting, chocolate, or licorice interactions.
- The exact overlay-to-jelly interaction, adjacent chocolate and licorice behavior, and repeated-hit order are provisional project decisions, not observed King behavior. The 2026-12-25 maintainer authorization makes these executable decisions. No unresolved implementation choice blocks this package.

## File map

| Action | Path | Symbols | Purpose |
|---|---|---|---|
| Modify | `src/domain/effects.ts` | `DamageEffect`, `effectTargets` | Define direct and adjacent fields. Replace `countEffectHits` with per-effect normalization and validation. |
| Modify | `src/domain/damage.ts` | `applyDamage`, `DamageResult` | Apply exact direct and adjacent outcomes per effect and layer. |
| Modify | `src/domain/special-effects.ts` | `matchDamageEffect` | Replace `matchDamageCells` with a typed direct and adjacent match effect. |
| Modify | `src/domain/match-resolution.ts` | `resolveMatches` | Pass `matchDamageEffect` output to `executeEffects`. |
| Modify | `src/domain/execute-effects.ts` | `Effect`, `executeEffects` | Keep `cells` as direct hits, carry `adjacent`, filter retained cells from both fields, and emit the union for presentation. |

This plan file `docs/implementation/01-mechanical-correctness.md` is documentation only and is not part of the runtime patch.

Inspected files with no runtime change:

- `src/domain/combinations.ts` returns `footprints` as direct-hit cell lists.
- `src/domain/command-resolution.ts` already passes `cells` and `suppressActivation` in the supported `Effect` shape.
- `src/domain/delayed-effects.ts` already passes `{ cells: ... }` direct-hit effects to `executeEffects`.
- `src/domain/causality.ts` compares board, chocolate, and frosting transitions and needs no signature change.
- `src/domain/core.ts` already stores all required layer arrays and occupant variants.
- `src/levels/schema.ts` already bounds all layer counts and rejects incompatible blocker combinations.
- `src/PixiBoard.tsx` and `src/domain/resolution.ts` use the unchanged `DamagePresentationEvent` shape.

## Dependencies

- Earlier work packages: none. Package 01 is the first package in [the implementation plan](../implementation-plan.md).
- Current source dependencies:
  - `src/domain/core.ts` supplies `Game`, `Board`, and `Candy`.
  - `src/domain/effects.ts` supplies `stripeCells` and `areaCells` to `src/domain/special-effects.ts`, `src/domain/delayed-effects.ts`, and `src/domain/combinations.ts`.
  - `src/domain/execute-effects.ts` calls `applyDamage`, `fishCandidates`, and `specialCells`.
  - `src/domain/match-resolution.ts` calls `matchDamageEffect` and `executeEffects`.
- Downstream packages:
  - Package 02 (`docs/implementation/02-match-wave-protection.md`) consumes `DamageEffect` with `cells` and `adjacent`, `matchDamageEffect`, and `effectTargets`.
  - Package 03 consumes the unchanged `DamagePresentationEvent` shape and the union of direct and adjacent cells.
  - Package 04 consumes `Game.remaining` and layer state updated by `applyDamage`.

## Implementation steps

### 1. Define the direct and adjacent effect contract

**Files**

- `Modify: src/domain/effects.ts`

**Changes**

- Export `DamageEffect` with `cells` and optional `adjacent`.
- Replace `countEffectHits` with `effectTargets`.
- Validate each direct and adjacent cell index and throw `RangeError` for invalid values.
- Deduplicate `cells` within one effect. Deduplicate `adjacent` within one effect. Remove any adjacent index that is also a direct cell in the same effect.
- Keep `stripeCells` and `areaCells` unchanged.

**Code shape**

```ts
import type { Board } from './core'

export type Axis = 'horizontal' | 'vertical'

export type DamageEffect = Readonly<{ cells: readonly number[]; adjacent?: readonly number[] }>

export function stripeCells(board: Board, size: number, anchor: number, axis: Axis): number[] {
  const cells = [anchor]
  const stride = axis === 'horizontal' ? 1 : size
  for (const direction of [-1, 1]) {
    for (let target = anchor + direction * stride; target >= 0 && target < board.length; target += direction * stride) {
      if (axis === 'horizontal' && Math.floor(target / size) !== Math.floor(anchor / size)) break
      cells.push(target)
      if (board[target]?.licorice) break
    }
  }
  return cells
}

export function areaCells(boardSize: number, anchor: number, radius: number): number[] {
  return Array.from({ length: boardSize * boardSize }, (_, index) => index).filter(index =>
    Math.abs(Math.floor(index / boardSize) - Math.floor(anchor / boardSize)) <= radius &&
    Math.abs(index % boardSize - anchor % boardSize) <= radius)
}

/** Normalize one effect. Each cell is hit at most once per effect and direct cells win over adjacent cells. */
export function effectTargets(effect: DamageEffect, cellCount: number): Readonly<{ cells: readonly number[]; adjacent: readonly number[] }> {
  const cells = new Set<number>()
  for (const index of effect.cells) {
    if (!Number.isInteger(index) || index < 0 || index >= cellCount) throw new RangeError('Invalid effect cell: ' + index)
    cells.add(index)
  }
  const adjacent = new Set<number>()
  for (const index of effect.adjacent ?? []) {
    if (!Number.isInteger(index) || index < 0 || index >= cellCount) throw new RangeError('Invalid adjacent effect cell: ' + index)
    if (!cells.has(index)) adjacent.add(index)
  }
  return { cells: [...cells], adjacent: [...adjacent] }
}
```

**Validation**

- Run `rg -n "countEffectHits" src` after all steps. It must return no matches.

### 2. Rewrite damage accounting per effect

**Files**

- `Modify: src/domain/damage.ts`

**Changes**

- Change `applyDamage` to accept `readonly DamageEffect[]`.
- Process each effect with `effectTargets`.
- Apply direct hits first. Decrement `overlay` when it is above zero and keep the occupant. Otherwise remove a non-armed occupant. Decrement `frosting` and `jelly` and remove present `chocolate`.
- Apply adjacent hits after direct hits. Remove `licorice` occupants and decrement `jelly` for that occupant removal. Decrement `frosting` and remove present `chocolate`. Do not change `overlay`, `jelly` directly, or non-licorice occupants.
- Keep `removedIds`, `remaining`, `chocolateRemoved`, and `DamageResult` contract.
- Remove the `countEffectHits` import.

**Code shape**

```ts
import type { Game } from './core'
import { type DamageEffect, effectTargets } from './effects'

export type DamageResult = Readonly<{ game: Game; removedIds: ReadonlySet<number>; chocolateRemoved: boolean }>

/** Apply each effect once per cell. Direct hits damage layers and occupants. Adjacent hits damage blockers only. */
export function applyDamage(game: Game, effects: readonly DamageEffect[]): DamageResult {
  const board = [...game.board]
  const jelly = [...game.jelly]
  const frosting = [...game.frosting]
  const overlay = [...game.overlay]
  const chocolate = [...game.chocolate]
  const removedIds = new Set<number>()
  let remaining = game.remaining
  let chocolateRemoved = false
  const removeOccupant = (index: number): void => {
    const occupant = board[index]
    if (!occupant) return
    board[index] = null
    removedIds.add(occupant.id)
    if (!occupant.licorice && occupant.special !== 'bomb' && occupant.color === game.level.targetColor) remaining = Math.max(0, remaining - 1)
  }
  for (const effect of effects) {
    const targets = effectTargets(effect, board.length)
    for (const index of targets.cells) {
      if (overlay[index]! > 0) overlay[index] = overlay[index]! - 1
      else {
        const occupant = board[index]
        if (occupant && !occupant.armed) removeOccupant(index)
      }
      if (frosting[index]! > 0) frosting[index] = frosting[index]! - 1
      if (chocolate[index]) { chocolate[index] = false; chocolateRemoved = true }
      if (jelly[index]! > 0) jelly[index] = jelly[index]! - 1
    }
    for (const index of targets.adjacent) {
      const occupant = board[index]
      if (occupant?.licorice) {
        removeOccupant(index)
        if (jelly[index]! > 0) jelly[index] = jelly[index]! - 1
      }
      if (frosting[index]! > 0) frosting[index] = frosting[index]! - 1
      if (chocolate[index]) { chocolate[index] = false; chocolateRemoved = true }
    }
  }
  return {
    game: { ...game, board, remaining, chocolate, frosting, overlay, jelly },
    removedIds, chocolateRemoved,
  }
}
```

**Validation**

- Run `pnpm typecheck`. The `DamageResult` consumers in `src/domain/execute-effects.ts` must compile after step 4.
- Inspect a direct hit on a cell with `overlay` 1 and `jelly` 1. The occupant must remain and `jelly` must become 0.
- Inspect an adjacent hit on a cell with `frosting` 2 and `jelly` 1. `frosting` must become 1 and `jelly` must remain 1.

### 3. Split match damage into direct and adjacent cells

**Files**

- `Modify: src/domain/special-effects.ts`
- `Modify: src/domain/match-resolution.ts`

**Changes**

- Replace `matchDamageCells` with `matchDamageEffect(game, matched): DamageEffect`.
- Set `cells` to unique matched indices.
- Set `adjacent` to unique orthogonal neighbors of matched cells that are not in `cells` and that have frosting layers, chocolate presence, or a licorice occupant.
- Keep `specialCells` and `fishCandidates` unchanged.
- Update `resolveMatches` to pass `matchDamageEffect(next.game, pattern.cells)` to `executeEffects`.

**Code shape**

`src/domain/special-effects.ts`:

```ts
import type { Game } from './core'
import { areaCells, stripeCells, type DamageEffect } from './effects'
import type { Special } from './specials'

export function specialCells(game: Game, anchor: number, special: Exclude<Special, 'fish'>, color?: Game['level']['targetColor']): number[] {
  const size = 8
  const cells = special === 'horizontal' || special === 'vertical'
    ? stripeCells(game.board, size, anchor, special)
    : special === 'wrapped' ? areaCells(size, anchor, 1)
    : game.board.flatMap((occupant, index) => occupant && !occupant.licorice && occupant.special !== 'bomb' && occupant.color === color ? [index] : [])
  return [...new Set([anchor, ...cells])].filter(index => game.level.topology.playable[index])
}

/** Ordered candidate tiers; caller owns seeded selection and reservations. */
export function fishCandidates(game: Game, excluded: ReadonlySet<number>): number[] {
  const available = game.board.flatMap((occupant, index) => !excluded.has(index) && game.level.topology.playable[index] && ((occupant && !occupant.armed) || game.frosting[index] || game.chocolate[index] || game.jelly[index] || game.overlay[index]) ? [index] : [])
  const objectives = available.filter(index => game.jelly[index] || game.frosting[index] || (game.remaining > 0 && !game.board[index]?.armed && !game.board[index]?.licorice && game.board[index]?.special !== 'bomb' && game.board[index]?.color === game.level.targetColor))
  const blockers = available.filter(index => game.chocolate[index] || game.overlay[index] || game.board[index]?.licorice)
  return objectives.length ? objectives : blockers.length ? blockers : available
}

/** Direct hits cover matched cells. Adjacent hits cover blockers next to matched cells. */
export function matchDamageEffect(game: Game, matched: readonly number[]): DamageEffect {
  const cells = [...new Set(matched)]
  const direct = new Set(cells)
  const adjacent = new Set<number>()
  for (const index of cells) {
    for (const neighbor of [index - 1, index + 1, index - 8, index + 8]) {
      if (neighbor < 0 || neighbor >= game.board.length) continue
      if (Math.abs(neighbor % 8 - index % 8) + Math.abs(Math.floor(neighbor / 8) - Math.floor(index / 8)) !== 1) continue
      if (direct.has(neighbor)) continue
      if (game.frosting[neighbor] || game.chocolate[neighbor] || game.board[neighbor]?.licorice) adjacent.add(neighbor)
    }
  }
  return { cells, adjacent: [...adjacent] }
}
```

`src/domain/match-resolution.ts`:

```ts
import { mergeCauses, recordDamage } from './causality'
import type { Candy } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import type { Resolution } from './resolution'
import { matchDamageEffect } from './special-effects'
import { groups } from './specials'

export function resolveMatches(state: Resolution, preferredAnchors: readonly number[] = []): Resolution {
  const settled = state.game.board.map(occupant => occupant && !state.moving.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return state
  const creations = new Map<number, Candy>()
  let nextId = state.game.nextId
  for (const pattern of patterns) {
    if (!pattern.special) continue
    const anchor = [...preferredAnchors, ...pattern.intersections, ...pattern.cells].find(index => pattern.cells.includes(index) && settled[index] && !settled[index].special && !state.game.overlay[index])
    if (anchor !== undefined) creations.set(anchor, { id: nextId++, color: settled[anchor]!.color, special: pattern.special })
  }
  let next: Resolution = state
  for (const pattern of patterns) {
    const causes = mergeCauses(...pattern.cells.map(index => state.cellCauses.get(index) ?? []))
    const damage = executeEffects(next.game, [matchDamageEffect(next.game, pattern.cells)])
    next = { ...recordDamage(next, damage.game, causes), activeCauses: causes, presentation: [...next.presentation, ...damage.presentation], moving: new Set([...next.moving].filter(id => !damage.removedIds.has(id))) }
    for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1)
  }
  const board = next.game.board.map((occupant, index) => occupant ?? creations.get(index) ?? null)
  const cellCauses = new Map(next.cellCauses)
  for (const [index, creation] of creations) {
    if (board[index]?.id !== creation.id) continue
    const pattern = patterns.find(candidate => candidate.cells.includes(index))!
    cellCauses.set(index, mergeCauses(...pattern.cells.map(cell => state.cellCauses.get(cell) ?? [])))
  }
  return { ...next, cellCauses, game: { ...next.game, board, nextId }, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
}
```

**Validation**

- Run `rg -n "matchDamageCells" src` after this step. It must return no matches.
- Inspect a horizontal match next to a cell that has `frosting` 2 and `jelly` 1. The `damage` presentation event must include the matched cells and the adjacent blocker cell. `frosting` must become 1 and `jelly` must remain 1.

### 4. Carry the adjacent channel through effect execution

**Files**

- `Modify: src/domain/execute-effects.ts`

**Changes**

- Define `Effect` with the `DamageEffect` cell variant and the existing fish variant.
- Keep `effect.cells` as direct-hit cells for special activation and fish exclusion.
- Filter retained armed wrapped indices from both `cells` and `adjacent` before calling `applyDamage`.
- Keep `DamagePresentationEvent` shape unchanged. Set its `cells` field to the union of original `cells` and `adjacent` so adjacent blockers still receive visual feedback.
- Keep fish targeting, wrapped conversion, wrapped arming, delayed scheduling, and failure budget behavior unchanged.

**Code shape**

```ts
import type { Game } from './core'
import { applyDamage } from './damage'
import type { DamageEffect } from './effects'
import { nextRandom } from './random'
import { fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type DamagePresentationEvent = Readonly<{ kind: 'damage'; cells: readonly number[]; removedIds: readonly number[] }> | Readonly<{ kind: 'special'; special: Special; anchor: number; target?: number }>
export type Effect = (DamageEffect & { suppressActivation?: ReadonlySet<number> }) | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number> }
export function executeEffects(initial: Game, initialEffects: readonly Effect[]) {
  let game = initial
  const presentation: DamagePresentationEvent[] = []
  const pending = [...initialEffects]
  const activated = new Set<number>()
  const removedIds = new Set<number>()
  let chocolateRemoved = false
  const delayed: { occupantId: number; radius: number }[] = []
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (cursor >= 4096) return { game: { ...game, status: 'failed' as const }, removedIds, chocolateRemoved, delayed, presentation }
    const queued = pending[cursor]!
    let effect: DamageEffect & { suppressActivation?: ReadonlySet<number> }
    if ('fish' in queued) {
      const candidates = fishCandidates(game, new Set([...queued.excluded, ...(queued.reservations ?? [])]))
      if (!candidates.length) continue
      const [random, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(random * candidates.length)]!
      queued.reservations?.add(target)
      presentation.push({ kind: 'special', special: 'fish', anchor: [...queued.excluded][0] ?? target, target })
      const occupant = game.board[target]
      if (queued.special === 'wrapped' && occupant && !occupant.special && !occupant.licorice && !occupant.armed && !game.overlay[target]) {
        game = { ...game, board: game.board.map((item, index) => index === target ? { id: occupant.id, color: occupant.color, special: 'wrapped' as const } : item) }
        effect = { cells: [target] }
      } else {
        effect = { cells: queued.special && queued.special !== 'fish' ? specialCells(game, target, queued.special) : [target] }
      }
    } else effect = queued
    const retained = new Map<number, NonNullable<Game['board'][number]>>()
    for (const index of new Set(effect.cells)) {
      const occupant = game.board[index]
      if (!occupant?.special || game.overlay[index] || activated.has(occupant.id) || effect.suppressActivation?.has(occupant.id)) continue
      activated.add(occupant.id)
      const special: Special = occupant.special
      if (special !== 'fish') presentation.push({ kind: 'special', special, anchor: index })
      if (special === 'fish') {
        pending.push({ fish: true, excluded: new Set(effect.cells) })
      } else {
        const color = special === 'bomb' ? game.level.weights.map((_, colorIndex) => (['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const)[colorIndex]!).reduce((best, candidate) => game.board.filter(item => item && !item.armed && !item.licorice && item.special !== 'bomb' && item.color === candidate).length > game.board.filter(item => item && !item.armed && !item.licorice && item.special !== 'bomb' && item.color === best).length ? candidate : best) : undefined
        pending.push({ cells: specialCells(game, index, special, color).filter(cell => cell !== index) })
        if (special === 'wrapped') {
          retained.set(index, { id: occupant.id, color: occupant.color, armed: true })
          delayed.push({ occupantId: occupant.id, radius: 1 })
        }
      }
    }
    const damageEffect: DamageEffect = {
      cells: effect.cells.filter(index => !retained.has(index)),
      adjacent: effect.adjacent?.filter(index => !retained.has(index)),
    }
    const result = applyDamage(game, [damageEffect])
    game = { ...result.game, board: result.game.board.map((occupant, index) => retained.get(index) ?? occupant) }
    presentation.push({ kind: 'damage', cells: [...new Set([...effect.cells, ...(effect.adjacent ?? [])])], removedIds: [...result.removedIds] })
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)), presentation }
}
```

**Validation**

- Run `pnpm typecheck`. `Effect` literals in `src/domain/command-resolution.ts` and `src/domain/delayed-effects.ts` must compile without edits because `cells` remains the direct-hit field.
- Inspect a wrapped special activation. The armed wrapped cell must remain on the board, its cell must be absent from the immediate `applyDamage` effect, and its delayed effect must schedule one tick later.

### 5. Confirm unchanged callers and boundaries

**Files**

- `Inspect only: src/domain/command-resolution.ts`
- `Inspect only: src/domain/delayed-effects.ts`
- `Inspect only: src/domain/combinations.ts`
- `Inspect only: src/domain/causality.ts`
- `Inspect only: src/domain/core.ts`
- `Inspect only: src/levels/schema.ts`
- `Inspect only: src/PixiBoard.tsx`

**Changes**

- Do not change `src/domain/command-resolution.ts`. Combination footprints, converted special cells, and bomb partner cells are direct hits in `cells`. No command effect uses `adjacent`.
- Do not change `src/domain/delayed-effects.ts`. The wrapped blast cell list is a direct-hit `cells` effect.
- Do not change `src/domain/combinations.ts`. `CombinationPlan.footprints` remains a list of direct-hit cell lists.
- Do not change `src/domain/causality.ts`. `recordDamage` detects board removal, chocolate removal, and frosting reduction from before/after game state. Adjacent chocolate removal and adjacent frosting reduction remain attributed to the pattern causes because `applyDamage` updates those arrays.
- Do not change `src/domain/core.ts` or `src/levels/schema.ts`. Existing layer arrays and schema bounds support all accounting rules.
- Do not change `src/PixiBoard.tsx` or `src/domain/resolution.ts`. `DamagePresentationEvent` keeps its `{ kind: 'damage', cells, removedIds }` shape.

**Code shape**

```ts
// src/domain/command-resolution.ts — unchanged callers
for (const cells of plan.footprints) effects.push({ cells: cells.filter(index => !retainedCells.has(index)), suppressActivation: suppressed })
for (const [index, occupant] of game.board.entries()) if (occupant && conversions.has(occupant.id)) effects.push({ cells: [index] })
if (special === 'bomb' && first !== second && !partner.licorice) effects.push({ cells: specialCells(game, anchor, 'bomb', partner.color), suppressActivation: new Set([game.board[anchor]!.id]) })
const damage = executeEffects(game, effects)

// src/domain/delayed-effects.ts — unchanged caller
const damage = executeEffects(game, [{ cells: areaCells(8, anchor, radius).filter(index => state.game.level.topology.playable[index]) }])
```

**Validation**

- Run `rg -n "matchDamageCells|countEffectHits" src`. It must return no matches.
- Run `pnpm typecheck`, `pnpm lint`, and `pnpm build`. All three commands must exit 0.

## Invariants

- `DamageEffect.cells` always means direct-hit cells. `DamageEffect.adjacent` always means adjacent-only cells.
- One effect applies at most one hit per cell per channel. A cell present in both `cells` and `adjacent` for one effect receives one direct hit and no adjacent hit.
- Separate effects apply separate hits. No code deduplicates cells across distinct effects.
- Adjacent hits never change `overlay` or `jelly` directly. Adjacent hits never remove a normal or special occupant. Adjacent hits remove only licorice occupants among occupants.
- A direct hit with an overlay layer above zero consumes one overlay layer and keeps the occupant alive for that effect.
- A direct hit reduces jelly by one layer even when overlay absorbs the hit for the occupant.
- Removing a licorice occupant with an adjacent hit reduces jelly by one layer.
- Removing chocolate with an adjacent hit does not reduce jelly on the chocolate cell.
- Frosting loses one layer at most per effect per cell across direct and adjacent channels.
- Armed wrapped occupants are never removed by `applyDamage`. `executeEffects` also excludes retained armed cells from both direct and adjacent damage for the current effect.
- `applyDamage` keeps `removedIds` equal to the set of occupant IDs removed by the call. `remaining` decrements only for removed non-licorice, non-bomb occupants matching `game.level.targetColor`.
- `chocolateRemoved` is true only when a present chocolate cell becomes false during the call.
- `DamagePresentationEvent` keeps its existing shape. Its `cells` field contains direct and adjacent cells for visual feedback.

## Edge cases and failure behavior

- Adjacent match beside multi-layer frosting with jelly underneath: frosting loses one layer and jelly stays unchanged. Jelly only changes on a direct hit, occupant removal, or adjacent licorice removal.
- Adjacent match beside chocolate with jelly underneath: chocolate is removed and `chocolateRemoved` is true. Jelly stays unchanged.
- Adjacent match beside licorice with jelly underneath: licorice occupant is removed, its ID enters `removedIds`, and jelly loses one layer. `remaining` does not change for licorice.
- Direct hit on a cell with `overlay` 1, an occupant, and `jelly` 1: overlay becomes 0, occupant remains, and jelly becomes 0.
- Two separate direct-hit effects on a cell with `overlay` 1: the first effect consumes overlay and keeps the occupant. The second effect removes the occupant. Jelly loses one layer per direct-hit effect up to its layer count.
- One effect lists the same direct cell twice: one direct hit only. Two effects each list the cell once: two direct hits.
- Two matched cells in one match group are adjacent to the same frosting cell: `matchDamageEffect` places that frosting cell in `adjacent` once. Frosting loses one layer for that match group.
- A cascade or a second match group hits a remaining blocker: that group is a separate effect. Frosting loses another layer, and chocolate or licorice already removed is not removed again.
- Adjacent hit on a cell with `overlay` and `frosting`: frosting loses one layer. Overlay stays unchanged because adjacent hits do not affect overlay.
- Direct hit on an `armed` wrapped occupant: the occupant stays on the board. Jelly, frosting, overlay, and chocolate at that cell still take direct damage. `executeEffects` additionally filters retained armed cells out of the direct and adjacent lists before calling `applyDamage`.
- Invalid cell index: `effectTargets` throws `RangeError` for a negative index, non-integer index, or index at or beyond `board.length`. The exception propagates before any layer mutation because `effectTargets` runs before the direct and adjacent loops for that effect. Earlier effects in the same `applyDamage` call have already mutated local copies only, so the caller does not receive a partial `DamageResult`.
- Empty `adjacent` array or omitted `adjacent`: `effectTargets` returns an empty adjacent list and direct hits behave as before.
- Match next to a blocker that is not frosting, chocolate, or licorice: no adjacent hit is recorded. Overlay and jelly alone do not create an adjacent hit.

## Verification

Run these exact commands from the repository root:

1. `pnpm typecheck`
2. `pnpm lint`
3. `pnpm build`

All three commands must exit 0 with no new warnings.

Run symbol checks:

1. `rg -n "matchDamageCells|countEffectHits" src` must return no matches.
2. `rg -n "DamageEffect|effectTargets|matchDamageEffect" src` must list `src/domain/effects.ts`, `src/domain/damage.ts`, `src/domain/special-effects.ts`, `src/domain/match-resolution.ts`, and `src/domain/execute-effects.ts` as expected.

Manual scenarios using the level editor `Playtest` flow in `src/editor/LevelEditor.tsx`:

1. **Adjacent frosting does not clear jelly.**
   - Level setup: place `frosting` 2 and `jelly` 1 at a cell. Arrange a valid three-candy match next to that cell. Do not place chocolate, licorice, or overlay on the frosting cell.
   - Action: perform the adjacent match.
   - Expected: frosting layers change from 2 to 1. Jelly layers stay at 1. The adjacent blocker cell appears in the damage flash. No occupant is removed from the frosting cell.
2. **Adjacent chocolate does not clear jelly.**
   - Level setup: place `chocolate: true` and `jelly` 1 at a cell. Arrange a valid three-candy match next to that cell. Keep chocolate away from frosting and overlay as required by the schema.
   - Action: perform the adjacent match.
   - Expected: chocolate is removed. Jelly stays at 1. Chocolate does not grow for that completed command because chocolate removal is attributable to the command.
3. **Adjacent licorice clears jelly through occupant removal.**
   - Level setup: place licorice and `jelly` 1 at a cell. Licorice cannot share a cell with frosting, chocolate, or overlay. Arrange a valid match next to the licorice cell.
   - Action: perform the adjacent match.
   - Expected: licorice is removed. Jelly changes from 1 to 0. The HUD target count does not decrease for licorice removal.
4. **Direct hit absorbs overlay before removing the occupant.**
   - Level setup: place an occupant under `overlay` 1 and `jelly` 1. Arrange a match that includes that occupant's cell, or use a special blast that directly hits that cell.
   - Action: resolve one direct-hit effect on the cell.
   - Expected: overlay changes from 1 to 0. The occupant remains. Jelly changes from 1 to 0.
   - Follow-up: apply a second direct-hit effect to the same cell in the same resolution or a later resolution step.
   - Expected: the occupant is removed. Jelly remains at 0. The occupant ID appears in the damage event `removedIds`.
5. **Repeated-hit layering.**
   - Level setup: place `frosting` 2 next to a match. Perform one adjacent match, then allow a second separate match effect adjacent to the remaining frosting.
   - Expected: frosting loses one layer per separate effect and reaches 0 after the second effect. One match group with two matched cells next to the same frosting cell loses only one layer for that group.
6. **Regression of normal match and target count.**
   - Level setup: use a normal level with no blockers near a match.
   - Action: perform a three-candy match containing the target color.
   - Expected: every matched candy is removed, `remaining` decreases by one per removed target-color candy, presentation still flashes matched cells, and gravity and cascade continue normally.
7. **Regression of wrapped, fish, and combinations.**
   - Action: activate a wrapped special, a fish special, and a stripe plus stripe combination.
   - Expected: activation and timing are unchanged. Wrapped stays armed until its delayed effect. Fish still selects via seeded random. Combination footprints still apply as direct hits. Damage events include expected cells.
8. **Adjacent match beside overlay and frosting.**
   - Level setup: place `frosting` 1, `overlay` 1, and `jelly` 1 at a cell. Arrange a match next to that cell.
   - Action: perform the adjacent match.
   - Expected: frosting changes from 1 to 0. Overlay stays 1. Jelly stays 1.

No new automated tests are added. `AGENTS.md` requests manual verification and no new tests unless explicitly requested.

## Acceptance criteria

- `src/domain/effects.ts` exports `DamageEffect` with exact field names `cells` and optional `adjacent`, and exports `effectTargets`.
- `countEffectHits` and `matchDamageCells` no longer exist in `src`.
- `src/domain/damage.ts` `applyDamage` accepts `readonly DamageEffect[]`, deduplicates within each effect, and does not deduplicate across effects.
- An adjacent match hit beside frosting, chocolate, or licorice never damages jelly directly. Adjacent licorice removal damages jelly through occupant removal.
- An adjacent match hit beside a blocker never changes overlay and never removes a non-licorice occupant.
- A direct match hit on a cell with overlay consumes one overlay layer and keeps the occupant for that effect. Jelly loses one layer for that direct hit.
- A direct match hit on a cell with no overlay removes the occupant, removes one jelly layer, and reduces target count for a matching target-color occupant.
- Frosting loses one layer per effect per cell. Direct and adjacent hits from the same effect count once.
- Chocolate is removed by direct or adjacent hits and sets `chocolateRemoved`.
- `remaining`, `removedIds`, `chocolateRemoved`, `DamageResult`, `DamagePresentationEvent`, and armed wrapped immunity keep their documented contracts.
- All callers use `{ cells, adjacent? }` correctly. `command-resolution.ts`, `delayed-effects.ts`, and `combinations.ts` remain valid without duplicating direct-hit cell lists.
- `pnpm typecheck`, `pnpm lint`, and `pnpm build` exit 0.
- Manual scenarios 1 to 8 produce the expected outcomes and record the exact commit revision in the PR description.

## Known limits and parity evidence

- [Mechanical evidence](../research/mechanical-evidence.md) B01 and B02 remain `Blocked`. The repository contains no controlled King observations.
- Exact King behavior for overlay and jelly interaction, adjacent damage to chocolate and licorice, and repeated-hit order is unverified. The decisions above are provisional project decisions under the 2026-12-25 maintainer authorization.
- This package does not change match-wave ownership, special activation deduplication, scoring, objectives, presentation events, or campaign progress. Package 02 owns match-wave protection and activation. Package 03 owns presentation event delivery and per-sprite ownership.
- Match groups are still processed one pattern at a time in `resolveMatches`. Protection of newly created specials across one match wave remains package 02 scope.
- The presentation layer still renders one flash per damage event cell. Distinguishing direct and adjacent visuals is outside package 01 scope.
