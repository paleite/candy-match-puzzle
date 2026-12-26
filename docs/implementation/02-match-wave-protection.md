# Implementation Plan: Match-wave creation protection and special activation

## Goal

Make match-wave identity explicit in the domain state. Protect specials created by a match wave from damage and activation for the rest of that wave. Activate each existing special at most once per wave. Choose special creation anchors deterministically in the order destination, source, intersection, then row-major eligible cell. Preserve the package 01 direct/adjacent damage contract.

## Current state

- `src/domain/resolution.ts` defines `Resolution` without wave identity. `ResolutionEvent` has `effect`, `match`, `arrival`, `transport`, `input` and `terminal` variants. `createResolution()` builds the initial `Resolution`.
- `src/domain/execute-effects.ts` defines `Effect` and `executeEffects(initial, initialEffects)`. `executeEffects()` owns a local `activated` set for one call only. It has no wave parameter, no creation protection set and no priority for protected occupants.
- `src/domain/execute-effects.ts` calls `applyDamage` with cell arrays only. Package 01 changes this contract to `DamageEffect` with direct `cells` and optional `adjacent` fields, exported from `src/domain/effects.ts`, and adds `matchDamageEffect()` in `src/domain/special-effects.ts`.
- `src/domain/match-resolution.ts` defines `resolveMatches(state, preferredAnchors = [])`. It computes `patterns` with `groups(settled, 8)`, builds a local `creations` map, and calls `executeEffects()` separately for each pattern. Each call creates a fresh `activated` set. Creations are placed after the pattern loop. The inline anchor search uses `[...preferredAnchors, ...pattern.intersections, ...pattern.cells]`.
- `src/domain/match-resolution.ts` schedules delayed wrapped effects with `scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1)`. Delayed effects carry no wave identity.
- `src/domain/specials.ts` defines `Special`, `groups(board, size)` and `footprint()`. `groups()` returns `cells`, `special` and `intersections`. Intersection order follows horizontal pattern discovery order and can repeat a cell.
- `src/domain/command-resolution.ts` defines `acceptCommand(state, command)`. It runs combination or special effects through `executeEffects(game, effects)`. Combination conversions are changed on the board before `executeEffects()` runs. Combination footprint effects suppress activation only for the two original specials. Conversion activation effects are appended in board scan order. Combination footprint effects can include conversion cells.
- `src/domain/command-resolution.ts` schedules the follow-up match with `{ kind: 'match' }` and does not pass the swap destination/source order to `resolveMatches()`.
- `src/domain/delayed-effects.ts` defines `scheduleWrappedEffect()` and `resolveWrappedEffect()`. `resolveWrappedEffect()` calls `executeEffects(game, [{ cells: areaCells(...) }])` and schedules follow-up wrapped effects without a wave identity.
- `src/domain/gameplay-rules.ts` defines `gameplayRules` and `evaluateTerminal()`. `evaluateTerminal()` runs `completeCommands()`, completes the shuffle logic and evaluates win/loss/terminal status. It does not clear wave state.
- `src/domain/event-queue.ts` defines `ScheduledEvent<Payload>`, `schedule()`, `takeDue()` and `advance()`. The generic payload already carries arbitrary event data at integer logical ticks. No change is required in `event-queue.ts`.
- `src/domain/combinations.ts` defines `planCombination(game, source, destination)`. It builds `conversions` by scanning `game.board` in row-major order. Conversion order is already deterministic. No change is required in `combinations.ts`.
- `src/domain/effects.ts`, `src/domain/damage.ts` and `src/domain/special-effects.ts` are owned by package 01 in `docs/implementation/01-mechanical-correctness.md`. This plan consumes `DamageEffect`, `effectTargets()`, `matchDamageEffect()` and `applyDamage(game, effects)` without changing their direct/adjacent accounting.

## Target design

### Wave identity and lifecycle

Add **Proposed** module `src/domain/match-wave.ts`. It owns the wave types, wave registry helpers, protection lookup and creation anchor selection.

```ts
export type MatchWave = Readonly<{
  id: number
  origin: 'command' | 'match'
  protectedIds: ReadonlySet<number>
  activatedIds: ReadonlySet<number>
}>
```

Add `wave: WaveState` to `Resolution`. `WaveState` stores `nextId`, `activeId` and a map of waves by ID. Wave IDs increase monotonically within one attempt.

The lifecycle is:

1. `acceptCommand()` starts a `command` wave before it runs command effects.
2. `resolveMatches()` starts a `match` wave when it finds at least one match group. The protected set contains every occupant ID created by that resolve call.
3. `executeEffects()` receives the active `MatchWave`. It returns an updated `MatchWave` whose `activatedIds` contains every special occupant ID activated during that call. The wave does not mutate input sets.
4. `scheduleWrappedEffect()` stores the originating `waveId` in the queued `effect` event payload.
5. `resolution.ts` activates the stored wave for an `effect` event before it calls `rules.effect()`. `resolveWrappedEffect()` executes damage under that originating wave. Follow-up wrapped effects keep that `waveId`.
6. `startWave()` keeps only stored waves that a pending `effect` event references. It then adds the new wave and sets `activeId` to the new wave ID. A delayed effect from an older wave still finds its own wave by ID.
7. `evaluateTerminal()` calls `clearWaves()` so completed attempts retain no wave state.

A match wave remains current through its pattern damage, chain activations, the match phase effect processing, and any delayed wrapped effects that the wave scheduled. A later match resolution on the settled board after gravity starts a new match wave.

### Creation protection

Match-created special occupant IDs enter `MatchWave.protectedIds` before the pattern effects execute. `executeEffects()` computes protected cell indices from `protectedIds` against the current board before every effect.

- Activation skips a protected cell.
- Direct damage `cells` and adjacent-only `adjacent` lists remove protected indices before `applyDamage()`.
- Fish candidate selection excludes protected cell indices.
- Protection follows occupant ID through transport.

Creations remain placed after the pattern loop, as in the current implementation. The wave protection set makes the rule explicit across pattern calls and delayed wrapped effects. The match that creates the special still applies its own direct and adjacent damage to the anchor cell before creation placement. Later effects in the same wave do not damage the protected cell or activate the protected special.

Combination-converted specials are not protected. The rule ledger requires converted specials to activate in row-major order. `command-resolution.ts` excludes conversion cells from combination footprints until their explicit conversion activation effects run.

### Activation deduplication

`executeEffects()` copies `wave.activatedIds` into a local `activated` set. It checks `protectedIds` and `activated` before activation. It adds the occupant ID to `activated` before it pushes any follow-up effect. It returns the updated `activatedIds` set on the new wave.

All pattern calls inside one `resolveMatches()` call share one wave object and one growing `activatedIds` set. Delayed wrapped effects that belong to that wave use the same stored wave. An existing special cannot activate twice in one wave even when multiple effects cover its cell.

### Creation anchors

Add `chooseCreationAnchor(pattern, preferredAnchors, board, overlay, reserved)` in `src/domain/match-wave.ts`.

The candidate order follows rule M04:

1. `preferredAnchors` in supplied order. `acceptCommand()` supplies destination, then source.
2. `pattern.intersections` in ascending cell index.
3. `pattern.cells` in ascending cell index.

A candidate is eligible only when all conditions hold:

- The candidate is a cell of the current match pattern.
- The candidate is not reserved by an earlier creation in the same wave.
- The cell has a non-null occupant.
- The occupant has no existing `special`, is not `licorice` and is not `armed`.
- The cell has no `overlay`.

Sort and deduplicate `pattern.intersections` in `groups()` so intersection fallback is row-major.

`resolveMatches()` receives `preferredAnchors` for every direct swap path. `acceptCommand()` stores `[second, first]` in the scheduled match event payload after command effects, so the destination/source preference survives special and combination swaps. Arrival-triggered cascade matches have no swap preference and fall back to intersections then row-major cells.

### Decisions and unresolved questions

#### Provisional project decisions

- **Wave boundary:** A command wave starts for accepted commands that apply effects. A match wave starts for each `resolveMatches()` call with at least one match group. A cascade match after gravity is a new match wave. A delayed wrapped effect belongs to the wave that scheduled it, even when a newer wave exists.
- **Protected scope:** Protection excludes protected cells from direct damage, adjacent-only damage, activation and fish target selection. It also preserves layers at the protected cell for later effects in the same wave. The creating match already applied its own damage to the anchor cell before placement.
- **Combination conversions:** Converted specials are excluded from footprint damage until explicit conversion activation effects process them in row-major order. They are not in the protected set.
- **Wave cleanup:** Waves remain stored while a pending `effect` event references their ID. `startWave()` prunes unreferenced waves. `evaluateTerminal()` clears all waves.
- **Unknown wave behavior:** An `effect` event with an unknown `waveId` throws `Error('Unknown match wave: ' + waveId)`. The pruning invariant prevents this state. Resolution budget exhaustion still returns `game.status = 'failed'`.

#### Historical and parity evidence

- Rule S05, rule M04 and the combination activation order are documented in `docs/specification/rule-ledger.md` as adopted prior art plus project decisions. They are not verified King behavior.
- `docs/research/mechanical-evidence.md` lists M03, M04, S02, S03, S05 and related rows as `Blocked`. No controlled observations exist for newly created specials in a blast path, simultaneous blasts, reverse swipe direction, cascade-only matches or wrapped timing.
- The 2026-12-25 maintainer authorization in `docs/specification/target-contract.md` and `docs/research/mechanical-evidence.md` permits implementation from the existing rule ledger and prior art without controlled observations. These evidence limits do not block this plan.

## File map

| Action | Path | Symbols | Purpose |
| --- | --- | --- | --- |
| Create | `src/domain/match-wave.ts` | `WaveOrigin`, `MatchWave`, `WaveState`, `emptyWaveState`, `startWave`, `activeWave`, `storeWave`, `activateStoredWave`, `clearWaves`, `protectedIndices`, `chooseCreationAnchor` | Own wave identity, lifecycle, protection lookup and deterministic creation anchor selection |
| Modify | `src/domain/specials.ts` | `groups` | Sort and deduplicate `intersections` for row-major fallback |
| Modify | `src/domain/execute-effects.ts` | `Effect`, `executeEffects` | Accept a `MatchWave`, skip protected cells, deduplicate activation through `wave.activatedIds`, return the updated wave and preserve `DamageEffect` |
| Modify | `src/domain/resolution.ts` | `ResolutionEvent`, `Resolution`, `ResolutionRules`, `createResolution`, `advanceResolution` | Store wave state, carry `waveId` on effect events, carry `preferredAnchors` on match events, activate the stored wave for delayed effects |
| Modify | `src/domain/match-resolution.ts` | `resolveMatches` | Start a match wave with creation IDs, choose anchors with `chooseCreationAnchor`, share one wave across pattern effects, schedule delayed effects with the wave ID |
| Modify | `src/domain/command-resolution.ts` | `acceptCommand` | Start a command wave, exclude conversion cells from footprints, schedule the match with destination/source preferences, pass the wave to delayed effects |
| Modify | `src/domain/delayed-effects.ts` | `scheduleWrappedEffect`, `resolveWrappedEffect` | Carry and use the originating wave ID, store the updated wave, keep the wave ID on follow-up wrapped effects |
| Modify | `src/domain/gameplay-rules.ts` | `evaluateTerminal` | Clear wave state at terminal evaluation |

## Dependencies

- Package 01: `docs/implementation/01-mechanical-correctness.md` supplies `DamageEffect` and `effectTargets()` in `src/domain/effects.ts`, `matchDamageEffect()` in `src/domain/special-effects.ts`, `applyDamage(game, readonly DamageEffect[])` in `src/domain/damage.ts`, and package 01 edits to `src/domain/execute-effects.ts` and `src/domain/match-resolution.ts`. Apply package 01 first.
- Package 01 direct/adjacent contract: `DamageEffect` is `Readonly<{ cells: readonly number[]; adjacent?: readonly number[] }>`. `Effect` is `(DamageEffect & { suppressActivation?: ReadonlySet<number> }) | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number> }`. `matchDamageEffect(game, matched)` returns `DamageEffect` with direct matched cells in `cells` and adjacent-only blockers in `adjacent`.
- Current source dependencies: `src/domain/core.ts` for `Board`, `Candy`, `Game`, `src/domain/event-queue.ts` for `schedule`, `src/domain/causality.ts` for `mergeCauses` and `recordDamage`, `src/domain/combinations.ts` for `planCombination`, `src/domain/transport.ts` for `applyTransport` and `planTransport`, and `src/domain/interaction.ts` for `SwapCommand`.
- Later packages: package 03 consumes `PresentationEvent` and `Resolution` without changing wave internals. Package 05 keeps `groups()`, `move()` and `validateCommand()` behavior and adds its shuffle counter independently in `evaluateTerminal()`. Package 04 scoring and package 06 progress do not read wave state.

## Implementation steps

### 1. Create the match-wave module

**Files**

- Create: `src/domain/match-wave.ts` (**Proposed**)

**Changes**

- Add wave types and wave registry helpers.
- Add protection lookup by occupant ID.
- Add deterministic creation anchor selection in M04 order.
- Keep `match-wave.ts` free of runtime imports from `resolution.ts` to avoid an import cycle. Use type-only imports for `Resolution`.

**Code shape**

```ts
import type { Board, Game } from './core'
import type { Resolution } from './resolution'

export type WaveOrigin = 'command' | 'match'

export type MatchWave = Readonly<{
  id: number
  origin: WaveOrigin
  protectedIds: ReadonlySet<number>
  activatedIds: ReadonlySet<number>
}>

export type WaveState = Readonly<{
  nextId: number
  activeId: number | null
  waves: ReadonlyMap<number, MatchWave>
}>

export function emptyWaveState(): WaveState {
  return { nextId: 1, activeId: null, waves: new Map() }
}

export function startWave(state: Resolution, origin: WaveOrigin, protectedIds: ReadonlySet<number> = new Set()): { state: Resolution; wave: MatchWave } {
  const referenced = new Set<number>()
  for (const event of state.queue.pending) {
    if (event.payload.kind === 'effect') referenced.add(event.payload.waveId)
  }
  const waves = new Map<number, MatchWave>()
  for (const [id, wave] of state.wave.waves) {
    if (referenced.has(id)) waves.set(id, wave)
  }
  const id = state.wave.nextId
  const wave: MatchWave = { id, origin, protectedIds: new Set(protectedIds), activatedIds: new Set() }
  waves.set(id, wave)
  return { state: { ...state, wave: { nextId: id + 1, activeId: id, waves } }, wave }
}

export function activeWave(state: Resolution): MatchWave {
  const id = state.wave.activeId
  const wave = id === null ? undefined : state.wave.waves.get(id)
  if (!wave) throw new Error('No active match wave')
  return wave
}

export function storeWave(state: Resolution, wave: MatchWave): Resolution {
  const waves = new Map(state.wave.waves)
  waves.set(wave.id, wave)
  return { ...state, wave: { ...state.wave, waves } }
}

export function activateStoredWave(state: Resolution, waveId: number): Resolution {
  if (!state.wave.waves.has(waveId)) throw new Error('Unknown match wave: ' + waveId)
  return { ...state, wave: { ...state.wave, activeId: waveId } }
}

export function clearWaves(state: Resolution): Resolution {
  return { ...state, wave: { nextId: state.wave.nextId, activeId: null, waves: new Map() } }
}

export function protectedIndices(game: Game, wave: MatchWave): ReadonlySet<number> {
  const indices = new Set<number>()
  if (!wave.protectedIds.size) return indices
  for (let index = 0; index < game.board.length; index++) {
    const occupant = game.board[index]
    if (occupant && wave.protectedIds.has(occupant.id)) indices.add(index)
  }
  return indices
}

export function chooseCreationAnchor(
  pattern: Readonly<{ cells: readonly number[]; intersections: readonly number[] }>,
  preferredAnchors: readonly number[],
  board: Board,
  overlay: readonly number[],
  reserved: ReadonlySet<number>,
): number | undefined {
  const patternCells = new Set(pattern.cells)
  const candidates = [
    ...preferredAnchors,
    ...[...new Set(pattern.intersections)].sort((first, second) => first - second),
    ...[...pattern.cells].sort((first, second) => first - second),
  ]
  const checked = new Set<number>()
  for (const index of candidates) {
    if (checked.has(index)) continue
    checked.add(index)
    if (!patternCells.has(index) || reserved.has(index)) continue
    const occupant = board[index]
    if (!occupant || occupant.special || occupant.armed || occupant.licorice || overlay[index]) continue
    return index
  }
  return undefined
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: `src/domain/match-wave.ts` type-checks under strict TypeScript with `noUncheckedIndexedAccess`, and the module introduces no runtime import cycle because its `resolution.ts` import is type-only.

### 2. Stabilize match group intersection order

**Files**

- Modify: `src/domain/specials.ts`

**Changes**

- Export `MatchGroup` for callers that need the `groups()` return shape.
- Deduplicate and sort `intersections` in ascending cell order inside `groups()`.
- Keep the return properties `cells`, `special` and `intersections` unchanged.
- Keep `footprint()` unchanged.

**Code shape**

```ts
import type { Board, Color } from './core'
export type Special = 'horizontal' | 'vertical' | 'wrapped' | 'bomb' | 'fish'
export type MatchGroup = Readonly<{ cells: number[]; special?: Special; intersections: number[] }>
type Pattern = { cells: number[]; kind: 'horizontal' | 'vertical' | 'square' }
export function groups(board: Board, size: number): MatchGroup[] {
  const patterns: Pattern[] = []
  const colorAt = (index: number) => board[index]?.armed || board[index]?.licorice || board[index]?.special === 'bomb' ? undefined : board[index]?.color
  for (let index = 0; index < board.length; index++) {
    const color = colorAt(index)
    if (!color) continue
    for (const stride of [1, size]) {
      const previous = index - stride
      if (previous >= 0 && (stride === size || index % size !== 0) && colorAt(previous) === color) continue
      const cells = [index]
      for (let next = index + stride; next < board.length && (stride === size || Math.floor(next / size) === Math.floor(index / size)) && colorAt(next) === color; next += stride) cells.push(next)
      if (cells.length >= 3) patterns.push({ cells, kind: stride === 1 ? 'horizontal' : 'vertical' })
    }
    if (index % size < size - 1 && index + size + 1 < board.length && [index + 1, index + size, index + size + 1].every(cell => colorAt(cell) === color)) patterns.push({ cells: [index, index + 1, index + size, index + size + 1], kind: 'square' })
  }
  const connected: Pattern[][] = []
  for (const pattern of patterns) {
    const overlapping = connected.filter(group => group.some(other => other.cells.some(cell => pattern.cells.includes(cell))))
    for (const group of overlapping) connected.splice(connected.indexOf(group), 1)
    connected.push([pattern, ...overlapping.flat()])
  }
  return connected.map(group => {
    const cells = [...new Set(group.flatMap(pattern => pattern.cells))].sort((a, b) => a - b)
    const horizontal = group.filter(pattern => pattern.kind === 'horizontal')
    const vertical = group.filter(pattern => pattern.kind === 'vertical')
    const intersections = [...new Set(horizontal.flatMap(pattern => pattern.cells.filter(cell => vertical.some(other => other.cells.includes(cell)))))].sort((first, second) => first - second)
    let special: Special | undefined
    if (group.some(pattern => pattern.kind !== 'square' && pattern.cells.length >= 5)) special = 'bomb'
    else if (intersections.length) special = 'wrapped'
    else if (horizontal.some(pattern => pattern.cells.length === 4)) special = 'vertical'
    else if (vertical.some(pattern => pattern.cells.length === 4)) special = 'horizontal'
    else if (group.some(pattern => pattern.kind === 'square')) special = 'fish'
    return { cells, special, intersections }
  })
}
export function footprint(board: Board, size: number, anchor: number, special: Special, color?: Color): number[] {
  const row = Math.floor(anchor / size), column = anchor % size
  if (special === 'fish') {
    const target = board.findIndex((candy, index) => index !== anchor && candy?.color === 'red')
    return target < 0 ? [anchor] : [anchor, target]
  }
  return board.flatMap((candy, index) => {
    if (!candy) return []
    const rowDistance = Math.abs(Math.floor(index / size) - row)
    const columnDistance = Math.abs(index % size - column)
    const hit = special === 'horizontal' ? rowDistance === 0 : special === 'vertical' ? columnDistance === 0 : special === 'wrapped' ? rowDistance <= 1 && columnDistance <= 1 : candy.color === color
    return hit || index === anchor ? [index] : []
  })
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: `groups()` keeps the `{ cells, special, intersections }` return shape, and `intersections` contains unique cells in ascending index order.
- Run manual scenario 3 after step 5.
- Expected result: a wrapped special created from a T or L match uses the lowest-index intersection cell.

### 3. Add wave protection and activation deduplication to effect execution

**Files**

- Modify: `src/domain/execute-effects.ts`

**Changes**

- Keep the package 01 `Effect` contract: direct `cells`, optional `adjacent`, optional `suppressActivation`, or the fish variant.
- Add the `initialWave: MatchWave` parameter to `executeEffects()`.
- Copy `initialWave.activatedIds` into a local `activated` set.
- Compute protected cell indices with `protectedIndices(game, wave)` before fish selection and before activation and damage.
- Exclude protected cells from fish candidates and from fish-wrapped conversion eligibility.
- Skip activation when a protected cell contains a special.
- Exclude protected and retained cells from both `cells` and `adjacent` before `applyDamage()`.
- Return `wave` with the updated `activatedIds` set from every return path.
- Preserve package 01 direct/adjacent accounting by passing one `DamageEffect` per queued effect to `applyDamage()`.
- Keep presentation event shapes unchanged for package 03.

**Code shape**

```ts
import type { Game } from './core'
import { applyDamage } from './damage'
import type { DamageEffect } from './effects'
import { type MatchWave, protectedIndices } from './match-wave'
import { nextRandom } from './random'
import { fishCandidates, specialCells } from './special-effects'
import type { Special } from './specials'

export type DamagePresentationEvent = Readonly<{ kind: 'damage'; cells: readonly number[]; removedIds: readonly number[] }> | Readonly<{ kind: 'special'; special: Special; anchor: number; target?: number }>
export type Effect = (DamageEffect & { suppressActivation?: ReadonlySet<number> }) | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number> }

export function executeEffects(initial: Game, initialEffects: readonly Effect[], initialWave: MatchWave) {
  let game = initial
  let wave = initialWave
  const presentation: DamagePresentationEvent[] = []
  const pending = [...initialEffects]
  const activated = new Set(wave.activatedIds)
  const removedIds = new Set<number>()
  let chocolateRemoved = false
  const delayed: { occupantId: number; radius: number }[] = []
  for (let cursor = 0; cursor < pending.length; cursor++) {
    if (cursor >= 4096) return { game: { ...game, status: 'failed' as const }, removedIds, chocolateRemoved, delayed, presentation, wave: { ...wave, activatedIds: activated } }
    const queued = pending[cursor]!
    let effect: DamageEffect & { suppressActivation?: ReadonlySet<number> }
    if ('fish' in queued) {
      const protectedCells = protectedIndices(game, wave)
      const candidates = fishCandidates(game, new Set([...queued.excluded, ...(queued.reservations ?? []), ...protectedCells]))
      if (!candidates.length) continue
      const [random, seed] = nextRandom(game.seed)
      game = { ...game, seed }
      const target = candidates[Math.floor(random * candidates.length)]!
      queued.reservations?.add(target)
      presentation.push({ kind: 'special', special: 'fish', anchor: [...queued.excluded][0] ?? target, target })
      const occupant = game.board[target]
      if (queued.special === 'wrapped' && occupant && !occupant.special && !occupant.licorice && !occupant.armed && !game.overlay[target] && !protectedCells.has(target)) {
        game = { ...game, board: game.board.map((item, index) => index === target ? { id: occupant.id, color: occupant.color, special: 'wrapped' as const } : item) }
        effect = { cells: [target] }
      } else {
        effect = { cells: queued.special && queued.special !== 'fish' ? specialCells(game, target, queued.special) : [target] }
      }
    } else effect = queued
    const retained = new Map<number, NonNullable<Game['board'][number]>>()
    const protectedCells = protectedIndices(game, wave)
    for (const index of new Set(effect.cells)) {
      const occupant = game.board[index]
      if (!occupant?.special || game.overlay[index] || protectedCells.has(index) || activated.has(occupant.id) || effect.suppressActivation?.has(occupant.id)) continue
      const special: Special = occupant.special
      activated.add(occupant.id)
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
    const direct = effect.cells.filter(index => !retained.has(index) && !protectedCells.has(index))
    const adjacent = effect.adjacent?.filter(index => !retained.has(index) && !protectedCells.has(index))
    const damageEffect: DamageEffect = adjacent?.length ? { cells: direct, adjacent } : { cells: direct }
    const result = applyDamage(game, [damageEffect])
    game = { ...result.game, board: result.game.board.map((occupant, index) => retained.get(index) ?? occupant) }
    presentation.push({ kind: 'damage', cells: effect.cells, removedIds: [...result.removedIds] })
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)), presentation, wave: { ...wave, activatedIds: activated } }
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: every `Effect` passes `{ cells, adjacent? }` to `applyDamage()`, and every `executeEffects()` return path includes `wave` with the updated `activatedIds`.
- Run manual scenarios 5 and 6 after all steps.
- Expected result: a protected new special survives the delayed wrapped blast without activation, and an existing special hit twice in one wave emits one activation.

### 4. Add wave state and event identity to resolution scheduling

**Files**

- Modify: `src/domain/resolution.ts`

**Changes**

- Add `wave: WaveState` to `Resolution`.
- Import `activateStoredWave`, `emptyWaveState` and type `WaveState` from `./match-wave`.
- Add `waveId: number` to the `effect` variant of `ResolutionEvent`.
- Add optional `preferredAnchors?: readonly number[]` to the `match` variant of `ResolutionEvent`.
- Change `ResolutionRules.match` to accept optional `preferredAnchors`.
- Create initial wave state in `createResolution()`.
- In the `match` case, pass `payload.preferredAnchors` to `rules.match()`.
- In the `effect` case, call `activateStoredWave()` before `rules.effect()`.

**Code shape**

```ts
import { type Causes, mergeCauses } from './causality'
import type { Game } from './core'
import { advance, emptyQueue, type EventQueue, schedule } from './event-queue'
import type { DamagePresentationEvent } from './execute-effects'
import { type SwapCommand, validateCommand } from './interaction'
import { activateStoredWave, emptyWaveState, type WaveState } from './match-wave'
import { applyTransport, planTransport } from './transport'

export type ResolutionEvent =
  | { kind: 'input'; command: SwapCommand }
  | { kind: 'arrival'; occupantId: number; destination: number }
  | { kind: 'effect'; occupantId: number; radius: number; causes: Causes; waveId: number }
  | { kind: 'match'; preferredAnchors?: readonly number[] }
  | { kind: 'transport' }
  | { kind: 'terminal' }
export type PresentationEvent = Readonly<{ kind: 'swap'; command: SwapCommand; accepted: boolean; board: Game['board'] }> | DamagePresentationEvent
export type Resolution = Readonly<{ game: Game; moving: ReadonlySet<number>; queue: EventQueue<ResolutionEvent>; chocolateCommands: readonly (boolean | null)[]; cellCauses: ReadonlyMap<number, Causes>; activeCauses: Causes; presentation: readonly PresentationEvent[]; wave: WaveState }>
export function createResolution(game: Game): Resolution {
  return { game, moving: new Set(), queue: emptyQueue<ResolutionEvent>(), chocolateCommands: [], cellCauses: new Map(), activeCauses: [], presentation: [], wave: emptyWaveState() }
}
export function enqueueCommand(state: Resolution, command: SwapCommand): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick, 'input', { kind: 'input', command }) }
}
/** Hooks must resolve only the current phase, never a complete turn. */
export type ResolutionRules = {
  accept: (state: Resolution, command: SwapCommand) => Resolution
  effect: (state: Resolution, occupantId: number, radius: number) => Resolution
  match: (state: Resolution, preferredAnchors?: readonly number[]) => Resolution
  spawn: (state: Resolution) => Resolution
  complete: (state: Resolution) => Resolution
  terminal: (state: Resolution) => Resolution
}
export function advanceResolution(initial: Resolution, tick: number, rules: ResolutionRules): Resolution {
  const initialState: Resolution = { ...initial, presentation: [] }
  const result = advance(initialState, initial.queue, tick, (previous, queue, event) => {
    let state: Resolution = { ...previous, queue, activeCauses: [] }
    const payload = event.payload
    switch (payload.kind) {
      case 'input': {
        const accepted = validateCommand(state.game, state.moving, payload.command, 8)
        if (state.game.status === 'playing' && payload.command.first.index !== payload.command.second.index && state.game.board[payload.command.first.index]?.id === payload.command.first.id && state.game.board[payload.command.second.index]?.id === payload.command.second.id) state = { ...state, presentation: [...state.presentation, { kind: 'swap', command: payload.command, accepted, board: state.game.board }] }
        if (accepted) state = rules.accept({ ...state, chocolateCommands: [...state.chocolateCommands, false], activeCauses: [state.chocolateCommands.length] }, payload.command)
        break
      }
      case 'arrival': {
        if (!state.moving.has(payload.occupantId)) break
        const moving = new Set(state.moving)
        moving.delete(payload.occupantId)
        state = { ...state, moving }
        if (state.game.board[payload.destination]?.id === payload.occupantId) state = { ...state, queue: schedule(state.queue, event.tick, 'match', { kind: 'match' }) }
        state = { ...state, queue: schedule(state.queue, event.tick, 'transport', { kind: 'transport' }) }
        break
      }
      case 'effect':
        if (state.game.board.some(occupant => occupant?.id === payload.occupantId)) state = rules.effect(activateStoredWave({ ...state, activeCauses: payload.causes }, payload.waveId), payload.occupantId, payload.radius)
        break
      case 'match': state = rules.match(state, payload.preferredAnchors); break
      case 'transport': {
        const transfers = planTransport(state.game, state.moving)
        const moving = new Set(state.moving)
        let pending = state.queue
        const cellCauses = new Map(state.cellCauses)
        for (const transfer of transfers) {
          moving.add(transfer.occupantId)
          const vacancyCauses = cellCauses.get(transfer.destination) ?? []
          const occupantCauses = cellCauses.get(transfer.source) ?? []
          cellCauses.set(transfer.source, vacancyCauses)
          cellCauses.set(transfer.destination, mergeCauses(occupantCauses, vacancyCauses))
          pending = schedule(pending, event.tick + 1, 'arrival', { kind: 'arrival', occupantId: transfer.occupantId, destination: transfer.destination })
        }
        state = rules.spawn({ ...state, cellCauses, moving, queue: pending, game: { ...state.game, board: applyTransport(state.game.board, transfers) } })
        break
      }
      case 'terminal':
        if (!state.moving.size && !state.queue.pending.length) state = rules.terminal(state)
        break
    }
    if (payload.kind !== 'terminal' && !state.queue.pending.some(item => item.tick === event.tick && item.phase !== 'input' && item.phase !== 'terminal')) state = rules.complete(state)
    if (payload.kind !== 'terminal' && !state.moving.size && !state.queue.pending.length) {
      state = { ...state, queue: schedule(state.queue, event.tick, 'terminal', { kind: 'terminal' }) }
    }
    return { state, queue: state.queue }
  })
  return { ...result.state, queue: result.queue, game: result.exhausted ? { ...result.state.game, status: 'failed' } : result.state.game }
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: `Resolution` requires `wave: WaveState`, `createResolution()` supplies `emptyWaveState()`, `effect` events carry `waveId`, and `match` events carry optional `preferredAnchors`.
- Run manual scenario 5 after all steps.
- Expected result: a delayed wrapped `effect` event resolves under its stored wave ID instead of the latest active wave.

### 5. Resolve matches inside one protected wave

**Files**

- Modify: `src/domain/match-resolution.ts`

**Changes**

- Replace the inline anchor selection with `chooseCreationAnchor()` using `settled`, `state.game.overlay` and a `reserved` anchor set.
- Keep the package 01 `matchDamageEffect(next.game, pattern.cells)` call and pass its result to `executeEffects()`.
- Start one match wave after creation planning. Pass every creation occupant ID in `protectedIds`.
- Execute every pattern with the same growing `wave` object.
- Store the updated wave after each pattern.
- Schedule delayed wrapped effects with `wave.id`.
- Keep creations placed after the pattern loop.
- Keep creation cell causes assigned from the creating pattern cell causes.

**Code shape**

```ts
import { mergeCauses, recordDamage } from './causality'
import type { Candy } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { chooseCreationAnchor, startWave, storeWave } from './match-wave'
import type { Resolution } from './resolution'
import { matchDamageEffect } from './special-effects'
import { groups } from './specials'

export function resolveMatches(state: Resolution, preferredAnchors: readonly number[] = []): Resolution {
  const settled = state.game.board.map(occupant => occupant && !state.moving.has(occupant.id) ? occupant : null)
  const patterns = groups(settled, 8)
  if (!patterns.length) return state
  const creations = new Map<number, Candy>()
  const reserved = new Set<number>()
  let nextId = state.game.nextId
  for (const pattern of patterns) {
    if (!pattern.special) continue
    const anchor = chooseCreationAnchor(pattern, preferredAnchors, settled, state.game.overlay, reserved)
    if (anchor === undefined) continue
    reserved.add(anchor)
    creations.set(anchor, { id: nextId++, color: settled[anchor]!.color, special: pattern.special })
  }
  const started = startWave(state, 'match', new Set([...creations.values()].map(creation => creation.id)))
  let wave = started.wave
  let next = started.state
  for (const pattern of patterns) {
    const causes = mergeCauses(...pattern.cells.map(index => state.cellCauses.get(index) ?? []))
    const damage = executeEffects(next.game, [matchDamageEffect(next.game, pattern.cells)], wave)
    wave = damage.wave
    next = recordDamage(next, damage.game, causes)
    next = storeWave(next, wave)
    next = { ...next, activeCauses: causes, presentation: [...next.presentation, ...damage.presentation], moving: new Set([...next.moving].filter(id => !damage.removedIds.has(id))) }
    for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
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

- Run `pnpm typecheck`.
- Expected result: `resolveMatches()` starts one match wave per call, passes one growing wave to every pattern effect, and schedules delayed wrapped effects with `wave.id`.
- Run manual scenarios 1, 2, 3 and 4 after all steps.
- Expected result: creation anchor priority is destination, then source, then intersection, then lowest row-major eligible cell.

### 6. Start a command wave and preserve swap anchor preferences

**Files**

- Modify: `src/domain/command-resolution.ts`

**Changes**

- Keep combination conversion mapping before `executeEffects()`.
- Add conversion occupant cells to the footprint exclusion set so footprint effects do not damage converted specials before explicit conversion activation effects run.
- Keep `suppressActivation` on footprint effects limited to the two original specials `left.id` and `right.id`.
- Append conversion activation effects `{ cells: [index] }` in board scan order. `planCombination()` builds `conversions` in row-major board order.
- Start a command wave before `executeEffects()` when effects exist.
- Pass the wave to `executeEffects()` and store its returned activated state.
- Schedule the follow-up match event with `preferredAnchors: [second, first]`.
- Schedule delayed plan effects and damage delayed effects with the command wave ID.
- Keep the no-effects path calling `resolveMatches(state, [second, first])` directly.

**Code shape**

```ts
import { recordDamage } from './causality'
import { planCombination } from './combinations'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { type Effect, executeEffects } from './execute-effects'
import type { SwapCommand } from './interaction'
import { startWave, storeWave } from './match-wave'
import { resolveMatches } from './match-resolution'
import type { Resolution } from './resolution'
import { specialCells } from './special-effects'

/** Called only after identity and eligibility validation. */
export function acceptCommand(state: Resolution, command: SwapCommand): Resolution {
  const first = command.first.index, second = command.second.index
  const board = [...state.game.board]
  const left = board[first]!, right = board[second]!
  board[first] = right
  board[second] = left
  let game = { ...state.game, board, moves: state.game.moves - 1 }
  const effects: Effect[] = []
  const delayed: { occupantId: number; radius: number }[] = []
  if (first !== second && left.special && right.special) {
    const plan = planCombination(game, first, second)
    const suppressed = new Set([left.id, right.id])
    const retained = new Set(plan.delayed.map(effect => effect.occupantId))
    const conversions = new Map(plan.conversions.map(conversion => [conversion.occupantId, conversion.special]))
    game = { ...game, board: board.map(occupant => occupant && retained.has(occupant.id) ? { id: occupant.id, color: occupant.color, armed: true as const } : occupant && conversions.has(occupant.id) ? { id: occupant.id, color: occupant.color, special: conversions.get(occupant.id) } : occupant) }
    const retainedCells = new Set(game.board.flatMap((occupant, index) => occupant && (retained.has(occupant.id) || conversions.has(occupant.id)) ? [index] : []))
    for (const cells of plan.footprints) effects.push({ cells: cells.filter(index => !retainedCells.has(index)), suppressActivation: suppressed })
    for (const [index, occupant] of game.board.entries()) if (occupant && conversions.has(occupant.id)) effects.push({ cells: [index] })
    const reservations = new Set<number>()
    for (const special of plan.fish) effects.push({ fish: true, special, excluded: new Set([first, second]), reservations })
    delayed.push(...plan.delayed)
  } else if (left.special || right.special) {
    const anchor = left.special ? second : first
    const special = game.board[anchor]!.special
    const partner = left.special ? right : left
    if (special === 'bomb' && first !== second && !partner.licorice) effects.push({ cells: specialCells(game, anchor, 'bomb', partner.color), suppressActivation: new Set([game.board[anchor]!.id]) })
    else effects.push({ cells: [anchor] })
  }
  const cellCauses = new Map(state.cellCauses)
  cellCauses.set(first, state.activeCauses)
  cellCauses.set(second, state.activeCauses)
  state = { ...state, game, cellCauses }
  if (!effects.length) return resolveMatches(state, [second, first])
  const started = startWave(state, 'command')
  const damage = executeEffects(game, effects, started.wave)
  let next = recordDamage(started.state, damage.game, started.state.activeCauses)
  next = storeWave(next, damage.wave)
  next = { ...next, presentation: [...next.presentation, ...damage.presentation], moving: new Set([...next.moving].filter(id => !damage.removedIds.has(id))), queue: schedule(next.queue, next.queue.tick, 'match', { kind: 'match', preferredAnchors: [second, first] }) }
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of [...delayed, ...damage.delayed]) if (!damage.removedIds.has(effect.occupantId)) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, started.wave.id)
  return next
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: `acceptCommand()` starts a command wave for effect commands, passes the wave to `executeEffects()`, and schedules the follow-up match with `preferredAnchors: [second, first]`.
- Run manual scenario 7 after all steps.
- Expected result: converted partner-color specials activate once each in row-major order, and conversion cells are not removed by footprint effects before conversion activation.

### 7. Carry wave identity through delayed wrapped effects

**Files**

- Modify: `src/domain/delayed-effects.ts`

**Changes**

- Add `waveId: number` as the last parameter of `scheduleWrappedEffect()`.
- Put `waveId` in the queued `effect` event payload.
- In `resolveWrappedEffect()`, read the active wave with `activeWave(state)`. `resolution.ts` has already activated the stored wave for the event.
- Reschedule a moving wrapped occupant with the same wave ID.
- Pass the active wave to `executeEffects()`.
- Store the returned wave with `storeWave()`.
- Schedule follow-up wrapped effects with the same wave ID.

**Code shape**

```ts
import { recordDamage } from './causality'
import { areaCells } from './effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { activeWave, storeWave } from './match-wave'
import type { Resolution } from './resolution'

export function scheduleWrappedEffect(state: Resolution, occupantId: number, radius: number, delayTicks: number, waveId: number): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick + delayTicks, 'effect', { kind: 'effect', occupantId, radius, causes: state.activeCauses, waveId }) }
}

export function resolveWrappedEffect(state: Resolution, occupantId: number, radius: number): Resolution {
  const anchor = state.game.board.findIndex(occupant => occupant?.id === occupantId)
  if (anchor < 0 || !state.game.board[anchor]?.armed) return state
  const wave = activeWave(state)
  if (state.moving.has(occupantId)) return scheduleWrappedEffect(state, occupantId, radius, 1, wave.id)
  const game = { ...state.game, board: state.game.board.map(occupant => occupant?.id === occupantId ? { id: occupant.id, color: occupant.color } : occupant) }
  const executed = executeEffects(game, [{ cells: areaCells(8, anchor, radius).filter(index => state.game.level.topology.playable[index]) }], wave)
  let next = recordDamage(state, executed.game, state.activeCauses)
  next = storeWave(next, executed.wave)
  next = { ...next, presentation: [...next.presentation, { kind: 'special', special: 'wrapped', anchor }, ...executed.presentation], moving: new Set([...next.moving].filter(id => !executed.removedIds.has(id))), queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of executed.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
  return next
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: `scheduleWrappedEffect()` stores `waveId` in the `effect` event, and `resolveWrappedEffect()` executes damage under `activeWave(state)` and preserves the wave ID on follow-up wrapped effects.
- Run manual scenario 5 after all steps.
- Expected result: the delayed wrapped blast uses the originating wave protection set and does not activate the protected new special.

### 8. Clear wave state at terminal evaluation

**Files**

- Modify: `src/domain/gameplay-rules.ts`

**Changes**

- Import `clearWaves` from `./match-wave`.
- Call `clearWaves()` after `completeCommands()` and before terminal status checks.
- Keep `hasLegalCommand()`, `completeCommands()`, deadlock shuffle logic, `gameplayRules` object and all other behavior unchanged.

**Code shape**

```ts
import { acceptCommand } from './command-resolution'
import type { Game } from './core'
import { resolveWrappedEffect } from './delayed-effects'
import { validateCommand } from './interaction'
import { clearWaves } from './match-wave'
import { resolveMatches } from './match-resolution'
import { nextRandom } from './random'
import type { Resolution, ResolutionRules } from './resolution'
import { spawnDispensers } from './spawn'
import { groups } from './specials'

// unchanged: hasLegalCommand() and completeCommands() stay exactly as in src/domain/gameplay-rules.ts

function evaluateTerminal(state: Resolution): Resolution {
  state = completeCommands(state)
  const game = state.game
  state = clearWaves({ ...state, chocolateCommands: [], cellCauses: new Map(), activeCauses: [] })
  if (game.status !== 'playing') return state
  if (game.remaining === 0 && !game.jelly.some(Boolean) && !game.frosting.some(Boolean)) return { ...state, game: { ...game, status: 'won' } }
  if (game.moves <= 0) return { ...state, game: { ...game, status: 'lost' } }
  if (hasLegalCommand(game)) return state
  const eligible = game.board.flatMap((occupant, index) => occupant && !occupant.armed && !occupant.special && !occupant.licorice && !game.overlay[index] ? [index] : [])
  let seed = game.seed
  for (let attempt = 0; attempt < 100; attempt++) {
    const board = [...game.board]
    for (let position = eligible.length - 1; position > 0; position--) {
      const [value, nextSeed] = nextRandom(seed)
      seed = nextSeed
      const first = eligible[position]!, second = eligible[Math.floor(value * (position + 1))]!
      const occupant = board[first] ?? null
      board[first] = board[second] ?? null
      board[second] = occupant
    }
    const candidate = { ...game, board, seed }
    if (!groups(board, 8).length && hasLegalCommand(candidate)) return { ...state, game: candidate }
  }
  return { ...state, game: { ...game, seed, status: 'failed' } }
}

export const gameplayRules: ResolutionRules = {
  accept: acceptCommand,
  effect: resolveWrappedEffect,
  match: resolveMatches,
  spawn: spawnDispensers,
  complete: completeCommands,
  terminal: evaluateTerminal,
}
```

**Validation**

- Run `pnpm typecheck`.
- Expected result: `gameplayRules.match` remains assignable to `ResolutionRules.match` with optional `preferredAnchors`, and `evaluateTerminal()` clears wave state after `completeCommands()`.
- Run manual scenario 9 after all steps.
- Expected result: winning or losing clears waves without a runtime error, and a replay starts with fresh wave state.

## Invariants

- Every `Resolution` has a `wave` value. `createResolution()` sets `wave` to `emptyWaveState()`.
- Wave IDs increase monotonically within an attempt and are never reused.
- `startWave()` keeps every stored wave that a pending `effect` event references. A pending wrapped event always finds its `waveId`.
- `executeEffects()` never mutates `MatchWave` sets. It returns a new wave with a new `activatedIds` set.
- A protected occupant ID is skipped for activation, direct damage, adjacent damage and fish target selection. Protection follows the occupant ID through transport.
- An occupant ID added to `activatedIds` is never activated again in the same wave.
- Activation adds `occupant.id` to `activated` before pushing any follow-up effect.
- Creation anchors follow destination, source, intersection, then row-major cell order. Eligibility excludes existing specials, armed occupants, licorice, overlay cells and reserved cells.
- Anchor selection, creation ID assignment, wave ID assignment and activation order are deterministic for the same state and input. Wave code consumes no randomness.
- Package 01 owns direct/adjacent classification through `matchDamageEffect()`, `DamageEffect` and `applyDamage()`. Wave code filters cells only.
- Presentation event shapes do not change. Package 03 keeps ownership of presentation delivery and animation.
- `evaluateTerminal()` clears waves so completed attempts do not retain wave state.

## Edge cases and failure behavior

- **No eligible anchor:** If every pattern cell has an existing special, overlay, armed state, licorice or reservation, that pattern creates no special. The wave still clears matched cells and schedules transport.
- **Preferred anchor not in pattern:** A destination or source cell that is not part of the current pattern is skipped. Selection continues to the next preferred cell, then intersections, then row-major cells.
- **Preferred anchor ineligible:** An overlay or existing special at the destination skips the destination. Selection continues to the source, intersections, then row-major cells.
- **Multiple patterns in one wave:** Overlapping runs are merged by `groups()`. Disjoint groups share one wave and one `activatedIds` set. `reserved` prevents two groups from selecting the same creation anchor.
- **Protected special in a later blast:** A delayed wrapped blast from the same wave filters the protected special cell from direct and adjacent damage and skips its activation. The protected special remains on the board.
- **Protected special after gravity:** Transport moves occupants. Protection uses occupant ID, so the special remains protected at its new cell for the same wave.
- **Special under overlay:** Activation skips a cell while `overlay[index]` is positive. An earlier effect in the same wave can remove the overlay. A later effect in the same wave can then activate the special once.
- **Existing special hit by multiple effects:** The first activation records the occupant ID in `activatedIds` and removes or arms the occupant. Later effects in the same wave skip the ID.
- **Wrapped special in a match wave:** The wrapped activation retains an armed occupant and schedules the delayed second blast with the match wave ID. The delayed blast protects creations from that match wave.
- **Moving wrapped occupant:** `resolveWrappedEffect()` reschedules with the same wave ID when `state.moving.has(occupantId)` is true.
- **Concurrent command during a delayed effect:** The command starts a command wave. The pending effect event later activates its stored wave by `waveId`. Each wave keeps its own protection and activation sets.
- **Cascade match after gravity:** Arrival schedules `{ kind: 'match' }` without preferred anchors. `resolveMatches()` starts a new match wave. Intersections then row-major cells choose anchors.
- **Combination conversion cell in a footprint:** The conversion cell is excluded from footprint effects until its explicit conversion effect runs. Conversion effects run in board scan order, which is row-major.
- **Fish with no eligible target:** `executeEffects()` skips the fish effect. The attempt consumes no randomness for that skipped effect.
- **Unknown wave ID:** `activateStoredWave()` throws `Error('Unknown match wave: ' + waveId)`. The `startWave()` pruning invariant makes this unreachable during normal resolution.
- **Effect budget exhaustion:** `executeEffects()` at cursor 4096 returns `game.status = 'failed'` with the current wave containing recorded activations.
- **No active wave:** `activeWave()` throws `Error('No active match wave')`. Delayed wrapped effects must enter through an `effect` event that activates their stored wave first.

## Verification

Run these repository commands after applying package 01 and this plan:

1. `pnpm typecheck`
   - Expected result: exit code 0 with strict TypeScript and `noUncheckedIndexedAccess`.
2. `pnpm lint`
   - Expected result: exit code 0 with zero warnings.
3. `pnpm build`
   - Expected result: exit code 0 and a successful Vite production build.

Do not add automated tests. Use existing gameplay, editor playtest and headless simulation for manual verification.

Manual scenarios:

1. **Destination anchor:** Start a level with a four-candy line match and swipe so the destination cell becomes part of the line. Expected result: the stripe special appears at the destination cell when that cell is eligible.
2. **Source fallback:** Repeat scenario 1 with an overlay or existing special at the destination cell. Expected result: the special appears at the source cell when eligible, otherwise at the intersection or lowest row-major eligible cell.
3. **Intersection fallback:** Trigger a T or L match from a cascade or a swap where neither destination nor source is eligible. Expected result: the wrapped special appears at the lowest-index intersection cell.
4. **Row-major fallback:** Trigger a four-match on a settled cascade with no eligible intersection. Expected result: the special appears at the lowest-index eligible cell in the match pattern.
5. **Creation protection in the current wave:** Create an existing wrapped special activation and a new special in the same match wave such that the delayed wrapped blast covers the new special after gravity. Expected result: the new special survives the delayed blast and does not activate during that wave. The next wave can hit it normally.
6. **Activation deduplication:** Arrange two simultaneous match groups or overlapping blasts in one wave that both cover one existing special. Expected result: the special activates once, emits one activation, and its effect applies once.
7. **Command conversion ordering:** Swap a bomb with a stripe special. Expected result: converted partner-color stripes activate in row-major cell order, each at most once. Converted cells are not damaged by combination footprints before their conversion activation effects run.
8. **Cascade boundary:** Complete a move that creates a special and then cascades into a new match after gravity. Expected result: the new match is a new wave and can activate or damage the earlier special according to normal rules.
9. **Terminal cleanup:** Win or lose a level after special creation and wrapped delays. Expected result: no runtime error and no stale wave state affects a replay.

## Acceptance criteria

- `src/domain/match-wave.ts` exists with the wave state, lifecycle helpers, protection lookup and `chooseCreationAnchor()` implementation described above.
- `resolveMatches()` starts one match wave per resolve call, records every creation occupant ID in `protectedIds`, shares one wave across all pattern effects and passes the wave ID to scheduled wrapped effects.
- `acceptCommand()` starts a command wave for effect-producing commands, preserves destination/source preferences in the scheduled match event and passes the command wave ID to delayed effects.
- `executeEffects()` skips protected cells for activation, direct damage, adjacent damage and fish target selection, and returns a wave whose `activatedIds` includes all activations from the call.
- `resolveWrappedEffect()` executes under the wave identified by its queued effect event and preserves that wave ID on follow-up wrapped effects.
- `evaluateTerminal()` clears wave state without changing shuffle, win or loss behavior.
- `groups()` returns sorted unique `intersections` and keeps the existing `cells` and `special` fields.
- Package 01 direct/adjacent fields remain `cells` and `adjacent` on `Effect` and `DamageEffect`. Package 02 does not change `applyDamage()`, `effectTargets()`, `matchDamageEffect()` or `footprint()`.
- `pnpm typecheck`, `pnpm lint` and `pnpm build` succeed after package 01 and this plan are applied together.
- The manual scenarios above show deterministic anchors, protection of newly created specials, at-most-once activation per wave and new-wave behavior after gravity.

## Known limits and parity evidence

- `docs/research/mechanical-evidence.md` marks M03, M04, S02, S03, S05, C01, C02 and C03 as blocked. This plan chooses provisional project decisions from `docs/specification/rule-ledger.md` and prior art.
- No controlled King observation confirms creation anchor priority, protection of newly created specials inside a blast path, deduplication across simultaneous blasts or wrapped second-blast timing.
- Combination conversion order and fish wrapped fallback are project decisions. Their activation order in this plan is provisional project behavior, not observed King behavior.
- A match wave boundary is a project decision. Cascades after gravity are separate match waves. A delayed wrapped effect belongs to the wave that scheduled it.
- The 2026-12-25 maintainer authorization permits implementation without controlled observations. These evidence gaps do not block implementation of this plan.
