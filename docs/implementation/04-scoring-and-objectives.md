# Implementation Plan: Scoring, Stars and Objectives

## Goal

Add deterministic score attribution, typed objective state, level star thresholds, single terminal attempt accounting and `AttemptResult` to the existing domain engine. Show score, objective progress and earned stars in `GameScreen` and report score and stars from the simulator. Preserve the existing XState lifecycle, scheduler, presentation separation and seeded randomness. Package 06 consumes `AttemptResult` for persistent progress and rewards. Package 05 consumes objective shortfall and score for calibration reporting.

## Current state (repository-confirmed facts with exact paths and symbols)

### Repository baseline

- `src/domain/core.ts` defines `Board`, `Candy`, `Game`, `createGame()` and `move()`. `Game` has no score and no attempt result in current `main`. `Game.status` is `'playing' | 'won' | 'lost' | 'failed'`. The target colour objective uses `Game.remaining`, initialized from `level.targetCount`. Jelly and frosting use per-cell layer arrays `Game.jelly` and `Game.frosting`.
- `src/levels/schema.ts` defines `ColorSchema`, `LevelSchema` and `levels`. `LevelSchema` is strict and validates `moves`, `targetColor`, `targetCount`, `licorice`, `chocolate`, `frosting`, `overlay`, `jelly`, `weights` and `seed`. It has no `starThresholds` field. `levels` generates ten levels with `moves: 30 - index` and `targetCount: 20 + index * 3`. The level objective rule requires `targetCount`, jelly or frosting to be present.
- `src/domain/interaction.ts` defines `validateCommand()`. It rejects commands when `game.status !== 'playing'`, when `game.moves <= 0`, or when target colour, jelly and frosting are all complete through an inline predicate.
- `src/domain/drain-resolution.ts` defines `drainResolution()`. It advances the same scheduler. On exhaustion it sets status `'failed'` directly.
- `src/domain/causality.ts` defines `Causes`, `mergeCauses()` and `recordDamage()`. `recordDamage()` tracks opened cells, removed chocolate and chocolate command completion. It preserves all `Game` fields through object spread.
- `src/campaign/Overworld.tsx` passes `onWin` to `GameScreen`. The callback currently calls `completeLevel(progress, id)`.
- `src/simulation/simulator.ts` defines `chooseMove()` and `simulate()`. `simulate()` returns `{ runs, wins, winRate, meanMoves, meanShortfall }`. It accumulates `game.remaining` as shortfall.
- `src/campaign/progress.ts` owns persistent progress version 1 and `completeLevel()`. Package 06 owns persistent progress migration, rewards and booster inventory. Package 04 does not change persistence.
- `package.json` defines `pnpm typecheck` as `tsc --noEmit`, `pnpm lint` as `eslint . --max-warnings 0` and `pnpm build` as `pnpm typecheck && vite build`.

### Cumulative contracts from packages 01, 02 and 03

Apply packages 01, 02 and 03 before package 04. Package 04 must preserve every contract below and must use the cumulative code shapes in this plan. Do not replace a cumulative file with a baseline version from current `main`.

Package 01 (`docs/implementation/01-mechanical-correctness.md`):

- `src/domain/effects.ts` exports `DamageEffect = Readonly<{ cells: readonly number[]; adjacent?: readonly number[] }>` and `effectTargets()`.
- `src/domain/damage.ts` `applyDamage(game, effects)` accepts `readonly DamageEffect[]`, applies direct hits in `cells` before adjacent hits in `adjacent`, and the cell list and layer rules are owned by package 01. `applyDamage()` returns `removedIds`, `chocolateRemoved` and the updated `Game` layers. Scoring reads the actual `before` and `after` state deltas and `removedIds`.
- `src/domain/special-effects.ts` exports `matchDamageEffect(game, matched)`.
- `src/domain/execute-effects.ts` defines `Effect = (DamageEffect & { suppressActivation?: ReadonlySet<number> }) | { fish: true; special?: Special; excluded: ReadonlySet<number>; reservations?: Set<number> }`. `DamagePresentationEvent` keeps its `{ kind: 'damage', cells, removedIds }` and `{ kind: 'special', special, anchor, target? }` shapes. The damage event `cells` value is the union of original `effect.cells` and `effect.adjacent`.
- `src/domain/match-resolution.ts` `resolveMatches()` calls `executeEffects()` with `matchDamageEffect(next.game, pattern.cells)`.

Package 02 (`docs/implementation/02-match-wave-protection.md`):

- `src/domain/match-wave.ts` exports `WaveOrigin`, `MatchWave`, `WaveState`, `emptyWaveState()`, `startWave()`, `activeWave()`, `storeWave()`, `activateStoredWave()`, `clearWaves()`, `protectedIndices()` and `chooseCreationAnchor()`.
- `src/domain/specials.ts` `groups()` returns sorted unique `intersections` and exports `MatchGroup`. `src/domain/delayed-effects.ts` `scheduleWrappedEffect(state, occupantId, radius, delayTicks, waveId)` and `resolveWrappedEffect()` use the stored wave and preserve `waveId` on follow-up wrapped effects.
- `src/domain/resolution.ts` `Resolution` has `wave: WaveState`. `ResolutionEvent` has `{ kind: 'effect'; occupantId; radius; causes; waveId }` and `{ kind: 'match'; preferredAnchors?: readonly number[] }`. `ResolutionRules.match` accepts optional `preferredAnchors`. `advanceResolution()` activates the stored wave before `rules.effect()` and passes `preferredAnchors` to `rules.match()`.
- `src/domain/execute-effects.ts` `executeEffects(initial, initialEffects, initialWave)` accepts the active `MatchWave`, returns an updated `wave` with new `activatedIds`, excludes protected cells from activation, direct damage, adjacent damage, fish candidates and fish-wrapped conversion, and accepts an `Effect` array with the package 01 direct/adjacent shape.
- `src/domain/match-resolution.ts` starts one match wave per resolve call with every creation occupant ID in `protectedIds`, uses `chooseCreationAnchor()`, shares one growing wave across all pattern calls, stores the updated wave, and passes `wave.id` to `scheduleWrappedEffect()`.
- `src/domain/command-resolution.ts` starts a command wave for effect-producing commands, excludes conversion cells from combination footprints, schedules the follow-up match event with `preferredAnchors: [second, first]`, and passes the command wave ID to delayed effects.
- `src/domain/gameplay-rules.ts` `evaluateTerminal()` calls `clearWaves()` after `completeCommands()` before terminal status checks.

Package 03 (`docs/implementation/03-presentation-and-input.md`):

- `src/domain/presentation.ts` exports `PresentationPayload`, `PresentationEvent`, `PresentationSwapEvent`, `PresentationEffectEvent`, `PresentationLog`, `emptyPresentationLog()` and `appendPresentation()`.
- `src/domain/resolution.ts` `Resolution.presentation` is `PresentationLog` and `emitPresentation(state, ...payloads)` appends sequenced payloads with the current logical tick. `advanceResolution()` never clears `Resolution.presentation`. The swap payload has `kind`, `command`, `accepted`, `sequence` and `tick` and no board snapshot.
- `src/domain/match-resolution.ts`, `src/domain/command-resolution.ts` and `src/domain/delayed-effects.ts` append all presentation payloads through `emitPresentation()` in emission order.
- `src/presentation/driver.ts` exports `PresentationDriver`, `PresentationHost`, `PresentationSnapshot`, `PresentationUpdate`, `AnimationHandle`, `setActivePresentationDriver()`, `getActivePresentationDriver()`, `suspendActivePresentation()` and `resumeActivePresentation()`.
- `src/PixiBoard.tsx` consumes `PresentationLog`, `attempt` and `onTerminalPresented` and registers the active driver. `src/machine/game-machine.ts` validates selection with `selectable()` against authoritative resolution state and clears stale selections on `TICK`.
- `src/GameScreen.tsx` passes `presentation={resolution.presentation}`, `attempt={generation}` and `onTerminalPresented` to `PixiBoard`, gates the victory overlay and final status text on `terminalPresented`, shows `Resolving...` while a terminal status waits for presentation, treats `game.status === 'failed'` as immediately presented, and fires `onWin` from authoritative `game.status === 'won'` independent of animation timing. Package 03 passes `level.id` to `onWin`. Package 04 changes the `onWin` prop to `(result: AttemptResult) => void` and passes `attemptResult(game)` once per generation from the same authoritative effect.
- Package 03 leaves `src/domain/execute-effects.ts` output shapes unchanged and requires `DamagePresentationEvent` to stay stable for `PresentationPayload`.

## Target design

### Score model

Score is an authoritative nonnegative integer stored in `Game.score` and initialized to `0`. Score changes only during logical domain transitions. Rendering and animation never change score. The score model has these components. All numeric values are provisional project tuning, not verified King values.

| Event | Points | Timing |
| --- | --- | --- |
| Normal candy or licorice occupant removed | 20 per occupant | When damage removes the occupant |
| Special or armed occupied candy removed | 60 per occupant | When damage removes the occupant |
| Jelly layer removed | 40 per layer | When the layer count decreases |
| Frosting layer removed | 60 per layer | When the layer count decreases |
| Overlay layer removed | 30 per layer | When the layer count decreases |
| Chocolate cell removed | 50 per cell | When the cell changes from present to absent |
| Special activation, stripe | 30 | Once per activation |
| Special activation, wrapped | 50 | Once per activation |
| Special activation, bomb | 80 | Once per activation |
| Special activation, fish | 30 | Once per activation before the fish selects a target |
| Special creation, stripe | 40 | When the special is placed |
| Special creation, wrapped | 60 | When the special is placed |
| Special creation, bomb | 80 | When the special is placed |
| Special creation, fish | 40 | When the special is placed |

`scoreDamage(before, after, removedIds)` computes points from actual state deltas between two `Game` values. This keeps scoring correct with package 01 direct and adjacent damage classification. Layer points count only layers that actually decreased. A removed occupant is scored once because removal changes the board.

Special activation points are awarded once per wave activation. Automatic activations award points in `executeEffects()` after package 02's protected-cell check and at the point the occupant ID is added to `activated`. Combination specials and bomb tap or swipe triggers with a non-licorice partner award activation points in `acceptCommand()` because their automatic activation is suppressed. Fish-wrapped conversions award creation points in `executeEffects()` before the converted wrapped activates under normal activation rules. Converted partner-colour candies and match-created specials award creation points when they are placed.

### Objective model

`ObjectiveState` summarizes the supported objectives from authoritative `Game` state.

```ts
export type ObjectiveState = Readonly<{
  targetColor: Color
  targetRemaining: number
  jellyRemaining: number
  frostingRemaining: number
}>
```

`objectiveState(game)` derives the state from `game.level.targetColor`, `game.remaining`, the sum of `game.jelly` layers and the sum of `game.frosting` layers. `objectivesComplete(objectives)` is true when all three remaining counts are zero. `objectiveShortfall(objectives)` is the sum of all three remaining counts. `evaluateTerminal()` and `validateCommand()` use these functions instead of duplicating the objective predicate.

### Star thresholds and stars

`LevelSchema` adds `starThresholds`, a strictly increasing pair of positive integers. The first value is the score target for 2 stars. The second value is the score target for 3 stars. A won attempt always awards at least 1 star. A lost or failed attempt awards 0 stars.

```ts
export type StarThresholds = readonly [number, number]
```

The schema default is `[1500, 2500]`. The generated ten levels set `starThresholds: [targetCount * 40 + 300, targetCount * 65 + 500]`. For the existing levels this produces these pairs. Level 1 with `targetCount` 20 uses `[1100, 1800]`. Level 10 with `targetCount` 47 uses `[2180, 3555]`. The formula preserves the existing level ids, moves, target colours, target counts, weights and seeds.

### Terminal accounting and AttemptResult

`AttemptResult` is the package 06 handoff contract.

```ts
export type StarCount = 0 | 1 | 2 | 3
export type AttemptResult = Readonly<{
  levelId: string
  score: number
  stars: StarCount
  movesRemaining: number
}>
```

`finalizeAttempt(game, status)` performs terminal accounting. It returns the input game unchanged when `game.status` is not `'playing'`. Otherwise it sets `status` and stores the computed `AttemptResult` in `Game.result`. The terminal phase calls `finalizeAttempt(game, 'won')` before `finalizeAttempt(game, 'lost')`, so a final cascade that completes objectives on the last move wins. The existing scheduler already calls the terminal rule only when no occupant is moving and no queued event is pending. `evaluateTerminal()` keeps the package 02 `clearWaves()` call before status checks. All explicit failure paths call `finalizeAttempt(game, 'failed')`. `attemptResult(game)` returns `game.result` when present and otherwise computes the same shape from the current game, with `stars` equal to `0` for any non-winning status.

Package 03's terminal presentation barrier remains separate from domain terminal accounting. Domain status changes immediately when `finalizeAttempt()` runs. `GameScreen` still gates the victory overlay and final status text on `PixiBoard`'s `onTerminalPresented` callback and shows `Resolving...` until presentation settles. `GameScreen` still reports `AttemptResult` to `onWin` once per attempt generation from authoritative `game.status === 'won'`, independent of animation timing. Presentation does not change score, stars or `Game.result`.

### Decisions and unresolved questions

Provisional project decisions:

- Points in the score table are provisional product tuning. The project adopts them as the single scoring contract for gameplay, simulation and display.
- `starThresholds` is a two-value increasing tuple. Winning grants 1 star, the first threshold grants 2 stars, the second threshold grants 3 stars. Non-wins grant 0 stars.
- The generated level threshold formula is `[targetCount * 40 + 300, targetCount * 65 + 500]`. Imported levels without `starThresholds` receive `[1500, 2500]`.
- The supported objectives are target-colour count, jelly layers and frosting layers. `ObjectiveState` exposes total remaining layers for jelly and frosting.
- Score increases only through state-changing damage, special creation and special activation. Invalid commands and rejected input change no score.
- Terminal accounting runs once per attempt on the first transition out of `'playing'`. A winning terminal check runs before the loss check.
- `AttemptResult` contains exactly `levelId`, `score`, `stars` and `movesRemaining`. Package 06 must treat `stars > 0` as a won attempt because lost and failed attempts return `stars: 0`.
- GameScreen reports a won result to `onWin` once per `generation`. A restart increments `generation`, so a restarted attempt can report a new result. Result reporting reads authoritative domain state and does not wait for terminal presentation.
- Package 01 owns direct and adjacent damage. `scoreDamage()` reads before-and-after state deltas and `removedIds`, so package 01 direct/adjacent changes flow into score without duplicating damage rules.
- Package 02 owns match-wave protection and activation deduplication. Package 04 awards activation points only at the point package 02 adds an occupant ID to the wave activation set. Package 04 awards creation points only for creations that are placed. Protected cells and suppressed activations award no points.
- Package 03 owns `PresentationLog`, `emitPresentation()` and `PresentationDriver`. Package 04 keeps every package 03 presentation contract. Score and `AttemptResult` live in `Game`, not in presentation events.

Historical and parity evidence status:

- Rule ledger `C03` records the terminal barrier as a project decision. The selected behavior is to stop accepting moves at zero budget or satisfied objectives, resolve pending work, then evaluate win before loss. Package 03 keeps presentation separate from logical terminal status and gates the overlay on pending presentation. Controlled King observations remain deferred under the 2026-12-25 maintainer authorization.
- No controlled observation establishes exact King point values, star thresholds or special-score attribution. This plan does not claim parity for those values. The provisional values are non-blocking because the maintainer authorization permits project decisions while observations are deferred.
- No unresolved question blocks implementation.

## File map

| Action | Path | Symbols | Purpose |
| --- | --- | --- | --- |
| Create | `src/domain/scoring.ts` | `scorePoints`, `awardScore`, `scoreDamage`, `ObjectiveState`, `objectiveState`, `objectivesComplete`, `objectiveShortfall`, `starsForWin`, `finalizeAttempt`, `AttemptResult`, `attemptResult` | Own score attribution, objective summary, stars and terminal result accounting |
| Modify | `src/levels/schema.ts` | `StarThresholdsSchema`, `StarThresholds`, `LevelSchema`, `levels` | Add validated star thresholds with strict defaults and generated-level values |
| Modify | `src/domain/core.ts` | `Game`, `createGame` | Add `score` and `result`, initialize them and finalize creation failure |
| Modify | `src/domain/execute-effects.ts` | `Effect`, `executeEffects` | Layer scoring, activation and fish-wrapped creation points on package 01/02 code, finalize budget failure and return the updated wave |
| Modify | `src/domain/match-resolution.ts` | `resolveMatches` | Add creation points and preserve package 01/02/03 wave, anchor, damage and presentation code |
| Modify | `src/domain/command-resolution.ts` | `acceptCommand` | Add combination conversion creation and suppressed trigger activation points while preserving package 02/03 wave and presentation code |
| Modify | `src/domain/gameplay-rules.ts` | `evaluateTerminal` | Use `ObjectiveState`, finalize win-before-loss and shuffle failure while preserving package 02 `clearWaves()` |
| Modify | `src/domain/interaction.ts` | `validateCommand` | Use shared objective completion predicate |
| Modify | `src/domain/resolution.ts` | `Resolution`, `createResolution`, `emitPresentation`, `advanceResolution` | Finalize scheduler exhaustion failure while preserving package 02 wave state and package 03 `PresentationLog` |
| Modify | `src/domain/drain-resolution.ts` | `drainResolution` | Finalize headless exhaustion failure |
| Modify | `src/GameScreen.tsx` | `GameScreen` | Show score, objective state and stars, report `AttemptResult` once, and preserve package 03 presentation log and terminal gate |
| Modify | `src/campaign/Overworld.tsx` | `Overworld` | Accept `AttemptResult` and keep existing progress behavior |
| Modify | `src/simulation/simulator.ts` | `simulate` | Report mean score, mean stars and objective shortfall |

Preserve-only files from packages 01, 02 and 03 that package 04 must not modify or revert:

| Owner | Path | Preserved contract |
| --- | --- | --- |
| Package 01 | `src/domain/effects.ts` | `DamageEffect`, `effectTargets()` |
| Package 01 | `src/domain/damage.ts` | Direct and adjacent `applyDamage()` accounting, `removedIds`, layer arrays |
| Package 01 | `src/domain/special-effects.ts` | `matchDamageEffect()` |
| Package 02 | `src/domain/match-wave.ts` | Wave state, protection, activation ledger and `chooseCreationAnchor()` |
| Package 02 | `src/domain/specials.ts` | `MatchGroup` and sorted unique `intersections` |
| Package 02 | `src/domain/delayed-effects.ts` | `waveId` scheduling, `activeWave()`, `storeWave()`, `emitPresentation()` |
| Package 03 | `src/domain/presentation.ts` | `PresentationLog`, `emptyPresentationLog()`, `appendPresentation()` |
| Package 03 | `src/presentation/driver.ts` | `PresentationDriver`, `suspend()`/`resume()` and active driver registry |
| Package 03 | `src/PixiBoard.tsx` | `PresentationLog` acceptance, authoritative `referenceAt()`, `onTerminalPresented` |
| Package 03 | `src/machine/game-machine.ts` | `selectable()`, stale selection clearing and authoritative press/swap checks |

`src/campaign/progress.ts` remains owned by package 06 and needs no scoring edits.

## Dependencies

- Apply packages 01, 02 and 03 before package 04 in this order: `docs/implementation/01-mechanical-correctness.md`, `docs/implementation/02-match-wave-protection.md`, `docs/implementation/03-presentation-and-input.md`. Package 04 depends on `DamageEffect`, `effectTargets()`, `matchDamageEffect()` and package 01 `applyDamage()` from package 01.
- Package 02 dependencies: `src/domain/match-wave.ts`, `Resolution.wave`, `ResolutionEvent` `waveId` and `preferredAnchors`, `executeEffects(initial, initialEffects, initialWave)` returning `wave`, `chooseCreationAnchor()`, `protectedIds`, `scheduleWrappedEffect(..., waveId)`, `activeWave()`, `storeWave()` and `evaluateTerminal()` `clearWaves()`.
- Package 03 dependencies: `src/domain/presentation.ts`, `Resolution.presentation` as `PresentationLog`, `emitPresentation()`, `PresentationDriver`, `PixiBoard` props `presentation`/`attempt`/`onTerminalPresented`, `game-machine.ts` `selectable()` and `GameScreen` terminal presentation gating.
- Current source dependencies used by package 04 scoring: `src/domain/core.ts`, `src/domain/damage.ts`, `src/domain/execute-effects.ts`, `src/domain/match-resolution.ts`, `src/domain/command-resolution.ts`, `src/domain/gameplay-rules.ts`, `src/domain/interaction.ts`, `src/domain/resolution.ts`, `src/domain/drain-resolution.ts`, `src/domain/event-queue.ts`, `src/domain/causality.ts`, `src/domain/delayed-effects.ts`, `src/domain/match-wave.ts`, `src/domain/presentation.ts`, `src/domain/specials.ts`, `src/domain/special-effects.ts`, `src/levels/schema.ts`, `src/GameScreen.tsx`, `src/campaign/Overworld.tsx` and `src/simulation/simulator.ts`.
- Package 01 owns direct-versus-adjacent damage classification in `src/domain/damage.ts`, `src/domain/effects.ts`, `src/domain/execute-effects.ts`, `src/domain/match-resolution.ts`, `src/domain/special-effects.ts` and `src/domain/causality.ts`. This plan depends on package 01's resulting `applyDamage()` state deltas and `removedIds`. `scoreDamage()` runs after package 01 `applyDamage()` and reads before-and-after state comparison, so classification changes need no additional scoring logic.
- Package 02 owns match-wave protection and activation deduplication. This plan depends on package 02's activation ledger and protected cell filtering. Award activation points exactly after the protected check where an occupant is newly added to `activated`. Award creation points exactly where a special is placed. Protected occupants and suppressed activations award no points.
- Package 03 owns presentation events and `src/presentation/driver.ts`. Package 04 does not add presentation events. `executeEffects()` still returns raw `DamagePresentationEvent` payloads and callers still pass them to `emitPresentation()`. Score and objective state are read from `Game`.
- Package 05 owns the editor, simulation reports and the `shuffles` counter. Package 04 adds `meanScore`, `meanStars` and objective-based `meanShortfall` to `simulate()`. Package 05 may add `meanShuffles` and other calibration fields after this work.
- Package 06 owns persistent progress, rewards and booster inventory. Package 04 exports `AttemptResult` and passes it to `GameScreen.onWin`. Package 04 only adapts `Overworld` to read `result.levelId` and preserves current progress version 1 behavior.
- Package 07 owns artwork and audio. Package 08 owns PWA lifecycle. Neither package changes the scoring contract.

## Implementation steps

### 1. Create score, objective, star and result domain module

**Files**

- Create: `src/domain/scoring.ts`

**Changes**

- Add `StarCount`, `ObjectiveState`, `AttemptResult`, `scorePoints`, `awardScore()`, `scoreDamage()`, `starsForWin()`, `objectiveState()`, `objectivesComplete()`, `objectiveShortfall()`, `finalizeAttempt()` and `attemptResult()`.
- Keep scoring pure with respect to input `Game` values. Reject negative or non-integer score increments and score totals outside the safe integer range.

**Code shape**

```ts
import type { StarThresholds } from '../levels/schema'
import type { Color,Game } from './core'
import type { Special } from './specials'

export type StarCount = 0 | 1 | 2 | 3

export type ObjectiveState = Readonly<{
  targetColor: Color
  targetRemaining: number
  jellyRemaining: number
  frostingRemaining: number
}>

export type AttemptResult = Readonly<{
  levelId: string
  score: number
  stars: StarCount
  movesRemaining: number
}>

export const scorePoints = {
  candyRemoval: 20,
  specialRemoval: 60,
  jellyLayer: 40,
  frostingLayer: 60,
  overlayLayer: 30,
  chocolate: 50,
  specialActivation: {
    horizontal: 30,
    vertical: 30,
    wrapped: 50,
    bomb: 80,
    fish: 30,
  },
  specialCreation: {
    horizontal: 40,
    vertical: 40,
    wrapped: 60,
    bomb: 80,
    fish: 40,
  },
} as const satisfies {
  candyRemoval: number
  specialRemoval: number
  jellyLayer: number
  frostingLayer: number
  overlayLayer: number
  chocolate: number
  specialActivation: Record<Special, number>
  specialCreation: Record<Special, number>
}

export function awardScore(game: Game, points: number): Game {
  if (game.status !== 'playing') return game
  if (!Number.isSafeInteger(points) || points < 0) throw new RangeError('Invalid score increment: ' + points)
  const score = game.score + points
  if (!Number.isSafeInteger(score)) throw new RangeError('Score exceeds safe integer range')
  return { ...game, score }
}

function layerLoss(before: readonly number[], after: readonly number[]): number {
  return before.reduce((total, layers, index) => total + Math.max(0, layers - (after[index] ?? 0)), 0)
}

export function scoreDamage(before: Game, after: Game, removedIds: ReadonlySet<number>): Game {
  let points = 0
  for (const occupant of before.board) {
    if (!occupant || !removedIds.has(occupant.id)) continue
    points += occupant.special || occupant.armed ? scorePoints.specialRemoval : scorePoints.candyRemoval
  }
  points += layerLoss(before.jelly, after.jelly) * scorePoints.jellyLayer
  points += layerLoss(before.frosting, after.frosting) * scorePoints.frostingLayer
  points += layerLoss(before.overlay, after.overlay) * scorePoints.overlayLayer
  for (let index = 0; index < before.chocolate.length; index++) {
    if (before.chocolate[index] && !after.chocolate[index]) points += scorePoints.chocolate
  }
  return awardScore(after, points)
}

export function starsForWin(score: number, thresholds: StarThresholds): 1 | 2 | 3 {
  const normalized = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0
  if (normalized >= thresholds[1]) return 3
  if (normalized >= thresholds[0]) return 2
  return 1
}

export function objectiveState(game: Game): ObjectiveState {
  return {
    targetColor: game.level.targetColor,
    targetRemaining: Math.max(0, game.remaining),
    jellyRemaining: game.jelly.reduce((total, layers) => total + layers, 0),
    frostingRemaining: game.frosting.reduce((total, layers) => total + layers, 0),
  }
}

export function objectivesComplete(objectives: ObjectiveState): boolean {
  return objectives.targetRemaining === 0 && objectives.jellyRemaining === 0 && objectives.frostingRemaining === 0
}

export function objectiveShortfall(objectives: ObjectiveState): number {
  return objectives.targetRemaining + objectives.jellyRemaining + objectives.frostingRemaining
}

export function finalizeAttempt(game: Game, status: Exclude<Game['status'], 'playing'>): Game {
  if (game.status !== 'playing') return game
  const result: AttemptResult = {
    levelId: game.level.id,
    score: game.score,
    stars: status === 'won' ? starsForWin(game.score, game.level.starThresholds) : 0,
    movesRemaining: game.moves,
  }
  return { ...game, status, result }
}

export function attemptResult(game: Game): AttemptResult {
  if (game.result) return game.result
  return {
    levelId: game.level.id,
    score: game.score,
    stars: game.status === 'won' ? starsForWin(game.score, game.level.starThresholds) : 0,
    movesRemaining: game.moves,
  }
}
```

**Validation**

- Run `rg -n "export (type|const|function) (StarCount|ObjectiveState|AttemptResult|scorePoints|awardScore|scoreDamage|starsForWin|objectiveState|objectivesComplete|objectiveShortfall|finalizeAttempt|attemptResult)" src/domain/scoring.ts`. Expected result: every listed symbol has one match.
- Run `pnpm typecheck` after steps 1, 2 and 3 are applied. Expected result: exit code 0 with no type errors.

### 2. Add validated star thresholds to the level schema

**Files**

- Modify: `src/levels/schema.ts`

**Changes**

- Add `StarThresholdsSchema` and `StarThresholds`.
- Add `starThresholds` to the strict `LevelSchema` with default `[1500, 2500]`.
- Reject non-increasing thresholds with the schema refinement.
- Update the ten generated levels to include the target-count threshold formula.
- Preserve every existing level field and objective rule.

**Code shape**

```ts
import { z } from 'zod'

import { rectangularTopology,TopologySchema } from '../domain/topology'
export const ColorSchema = z.enum(['red', 'blue', 'green', 'yellow', 'purple', 'orange'])
export const StarThresholdsSchema = z.tuple([
  z.number().int().positive(),
  z.number().int().positive(),
]).refine(thresholds => thresholds[0] < thresholds[1], { message: 'Star thresholds must increase' })
export type StarThresholds = readonly [number, number]
export const LevelSchema = z.object({
  id: z.string().min(1),
  version: z.literal(1),
  topology: TopologySchema.default(rectangularTopology),
  title: z.string().min(1),
  moves: z.number().int().positive().max(100),
  targetColor: ColorSchema,
  targetCount: z.number().int().nonnegative().max(500),
  starThresholds: StarThresholdsSchema.default([1500, 2500]),
  licorice: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  chocolate: z.array(z.boolean()).length(64).default(() => Array<boolean>(64).fill(false)),
  frosting: z.array(z.number().int().min(0).max(5)).length(64).default(() => Array<number>(64).fill(0)),
  overlay: z.array(z.number().int().min(0).max(2)).length(64).default(() => Array<number>(64).fill(0)),
  jelly: z.array(z.number().int().min(0).max(2)).length(64).default(() => Array<number>(64).fill(0)),
  weights: z.tuple([z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive(), z.number().positive()]),
  seed: z.number().int().min(0).max(4294967295),
}).strict().superRefine((level, context) => {
  if (level.chocolate.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.overlay[index]))) context.addIssue({ code: 'custom', message: 'Chocolate requires unobstructed playable terrain' })
  if (level.licorice.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.chocolate[index] || level.overlay[index]))) context.addIssue({ code: 'custom', message: 'Licorice requires unobstructed playable terrain' })
  if (!level.targetCount && !level.jelly.some(Boolean) && !level.frosting.some(Boolean)) context.addIssue({ code: 'custom', message: 'Level requires an objective' })
  if ([level.jelly, level.frosting, level.overlay].some(layer => layer.some((layers, index) => layers > 0 && !level.topology.playable[index]))) context.addIssue({ code: 'custom', message: 'Jelly requires playable terrain' })
})
export type Level = z.infer<typeof LevelSchema>
export const levels: readonly Level[] = Array.from({ length: 10 }, (_, index) => {
  const targetCount = 20 + index * 3
  return LevelSchema.parse({
    id: 'level-' + (index + 1), version: 1, title: 'Level ' + (index + 1),
    moves: 30 - index, targetColor: ColorSchema.options[index % 6], targetCount,
    starThresholds: [targetCount * 40 + 300, targetCount * 65 + 500],
    weights: [1, 1, 1, 1, 1, 1], seed: index + 1,
  })
})
```

**Validation**

- Run `rg -n "StarThresholdsSchema|starThresholds" src/levels/schema.ts`. Expected result: matches for the schema definition, the `LevelSchema` default and the generated-level field.
- In `LevelEditor`, parse a level JSON without `starThresholds` and a level JSON with `starThresholds: [2500, 1500]` after steps 1, 2 and 3 compile. Expected result: the first parses with `[1500, 2500]` and the second reports a schema error.

### 3. Add score and result fields to Game

**Files**

- Modify: `src/domain/core.ts`

**Changes**

- Add `score: number` and `result: AttemptResult | null` to `Game`.
- Initialize both fields in `createGame()` with `score: 0` and `result: null`.
- Replace the creation failure return with `finalizeAttempt(game, 'failed')`.
- Preserve board setup, dispenser filling, licorice placement and legality checks.

**Code shape**

```ts
import { type Level,levels } from '../levels/schema'
import { drainResolution } from './drain-resolution'
import { gameplayRules, hasLegalCommand } from './gameplay-rules'
import { createResolution, enqueueCommand } from './resolution'
import { finalizeAttempt, type AttemptResult } from './scoring'
import { spawnDispensers } from './spawn'
import { groups, type Special } from './specials'
import { applyTransport, planTransport } from './transport'
export const size = 8
export const colors = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'] as const
export type Color = typeof colors[number]
export type Candy = { id: number; color: Color } & (
  | { special?: Special; licorice?: undefined; armed?: undefined }
  | { special?: undefined; licorice: true; armed?: undefined }
  | { special?: undefined; licorice?: undefined; armed: true }
)
export type Board = readonly (Candy | null)[]
export type Game = { board: Board; level: Level; jelly: readonly number[]; frosting: readonly number[]; chocolate: readonly boolean[]; overlay: readonly number[]; seed: number; nextId: number; moves: number; remaining: number; score: number; result: AttemptResult | null; status: 'playing' | 'won' | 'lost' | 'failed' }
export type MoveResult = { game: Game; frames: Board[] }
export function matches(board: Board): Set<number> { return new Set(groups(board, size).flatMap(group => group.cells)) }
export function createGame(seed: number, level: Level = levels[0]!): Game {
  let game: Game = { board: Array<Candy | null>(64).fill(null), level, jelly: [...level.jelly], frosting: [...level.frosting], chocolate: [...level.chocolate], overlay: [...level.overlay], seed: seed >>> 0, nextId: 1, moves: level.moves, remaining: level.targetCount, score: 0, result: null, status: 'playing' }
  for (let attempt = 0; attempt < 100; attempt++) {
    game = { ...game, board: Array<Candy | null>(64).fill(null) }
    for (let pass = 0; pass < 4096; pass++) {
      const transfers = planTransport(game, new Set())
      const spawned = spawnDispensers(createResolution({ ...game, board: applyTransport(game.board, transfers) })).game
      const changed = transfers.length > 0 || spawned.nextId !== game.nextId
      game = spawned
      if (!changed) break
    }
    game = { ...game, board: game.board.map((candy, index) => candy && level.licorice[index] ? { id: candy.id, color: candy.color, licorice: true } : candy) }
    if (!matches(game.board).size && hasLegalCommand(game) && level.licorice.every((required, index) => !required || game.board[index]?.licorice)) return game
  }
  return finalizeAttempt(game, 'failed')
}
export function move(game: Game, first: number, second: number): MoveResult {
  const left = game.board[first], right = game.board[second]
  if (!left || !right) return { game, frames: [] }
  const result = drainResolution(enqueueCommand(createResolution(game), { first: { index: first, id: left.id }, second: { index: second, id: right.id } }), gameplayRules)
  return { game: result.game, frames: result.game === game ? [] : [result.game.board] }
}
```

**Validation**

- Run `pnpm typecheck` after steps 1, 2 and 3 are applied. Expected result: exit code 0 with no type errors.
- Run `rg -n "score: 0, result: null" src/domain/core.ts`. Expected result: one match in the `createGame()` initial game object.

### 4. Award score during effect execution

**Files**

- Modify: `src/domain/execute-effects.ts`

**Changes**

- This is a cumulative replacement over packages 01, 02 and 03. Preserve package 01 `DamageEffect` direct/adjacent execution and package 02 wave protection, activation deduplication and wave return.
- Award activation points after `activated.add(occupant.id)` and after the protected-cell check, so each wave activation awards points once and protected occupants award none.
- Award fish-wrapped creation points at the conversion point, using the package 02 protected-cell eligibility check.
- Keep package 01 `damageEffect` construction, retained-cell filtering from both `cells` and `adjacent`, and protected-cell filtering from both channels.
- Call `scoreDamage(game, result.game, result.removedIds)` after `applyDamage()` and before merging retained wrapped occupants. Package 01 direct and adjacent damage deltas feed score automatically.
- Keep the presentation `damage` event `cells` value as the union of original direct and adjacent cells from package 01.
- Finalize budget exhaustion through `finalizeAttempt(game, 'failed')` and return `wave` with recorded activations.
- Preserve fish targeting, wrapped retention, delayed effects, presentation event shapes and the 4096 effect budget.

**Code shape**

```ts
import type { Game } from './core'
import { applyDamage } from './damage'
import type { DamageEffect } from './effects'
import { type MatchWave, protectedIndices } from './match-wave'
import { nextRandom } from './random'
import { awardScore, finalizeAttempt, scoreDamage, scorePoints } from './scoring'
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
    if (cursor >= 4096) return { game: finalizeAttempt(game, 'failed'), removedIds, chocolateRemoved, delayed, presentation, wave: { ...wave, activatedIds: activated } }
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
        game = awardScore({ ...game, board: game.board.map((item, index) => index === target ? { id: occupant.id, color: occupant.color, special: 'wrapped' as const } : item) }, scorePoints.specialCreation.wrapped)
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
      game = awardScore(game, scorePoints.specialActivation[special])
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
    const scored = scoreDamage(game, result.game, result.removedIds)
    game = { ...scored, board: scored.board.map((occupant, index) => retained.get(index) ?? occupant) }
    presentation.push({ kind: 'damage', cells: [...new Set([...effect.cells, ...(effect.adjacent ?? [])])], removedIds: [...result.removedIds] })
    for (const id of result.removedIds) removedIds.add(id)
    chocolateRemoved ||= result.chocolateRemoved
  }
  return { game, removedIds, chocolateRemoved, delayed: delayed.filter(effect => !removedIds.has(effect.occupantId)), presentation, wave: { ...wave, activatedIds: activated } }
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0. Verify `executeEffects()` still accepts `initialWave: MatchWave` and returns `wave` on both the normal and budget-exhaustion paths.
- Run `rg -n "scoreDamage\\(game, result.game, result.removedIds\\)" src/domain/execute-effects.ts`. Expected result: one match after `applyDamage()` and before merging retained wrapped occupants.
- Manual scenario: match three normal candies on a level with no blockers. Expected result: `Game.score` increases by 60 and every removed occupant ID is counted once.

### 5. Award special creation points in match resolution

**Files**

- Modify: `src/domain/match-resolution.ts`

**Changes**

- This is a cumulative replacement over packages 01, 02 and 03. Preserve package 01 `matchDamageEffect()`, package 02 `chooseCreationAnchor()`, match wave start and store, protected creation IDs, `preferredAnchors`, delayed `wave.id`, and package 03 `emitPresentation()`.
- Count creation points only for creations that remain placed at their anchor after board assembly.
- Add the creation points to `next.game` through `awardScore()` while preserving the wave and cumulative presentation log.
- Preserve pattern processing, protection flags, cell causes, transport scheduling and `nextId` updates.

**Code shape**

```ts
import { mergeCauses, recordDamage } from './causality'
import type { Candy } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { chooseCreationAnchor, startWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution } from './resolution'
import { awardScore, scorePoints } from './scoring'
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
    const recorded = recordDamage(next, damage.game, causes)
    const moving = new Set([...next.moving].filter(id => !damage.removedIds.has(id)))
    next = emitPresentation({ ...recorded, activeCauses: causes, moving }, ...damage.presentation)
    next = storeWave(next, wave)
    for (const effect of damage.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
  }
  const board = next.game.board.map((occupant, index) => occupant ?? creations.get(index) ?? null)
  const cellCauses = new Map(next.cellCauses)
  let createdPoints = 0
  for (const [index, creation] of creations) {
    if (board[index]?.id !== creation.id) continue
    const pattern = patterns.find(candidate => candidate.cells.includes(index))!
    cellCauses.set(index, mergeCauses(...pattern.cells.map(cell => state.cellCauses.get(cell) ?? [])))
    if (creation.special) createdPoints += scorePoints.specialCreation[creation.special]
  }
  return { ...next, cellCauses, game: awardScore({ ...next.game, board, nextId }, createdPoints), queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "createdPoints|chooseCreationAnchor|emitPresentation|scheduleWrappedEffect\\(" src/domain/match-resolution.ts`. Expected result: matches show creation scoring alongside preserved package 01, 02 and 03 calls.
- Manual scenario: create a four-candy match. Expected result: the special appears at the preferred anchor, the creation bonus is added once, and the `PresentationLog` contains sequenced damage and special payloads.

### 6. Award combination and suppressed trigger activation points

**Files**

- Modify: `src/domain/command-resolution.ts`

**Changes**

- This is a cumulative replacement over packages 01, 02 and 03. Preserve package 01 `Effect` cell shape, package 02 command wave, conversion cell exclusion from footprints, `preferredAnchors: [second, first]` on the scheduled match event, delayed `waveId`, and package 03 `emitPresentation()`.
- When two specials combine, award creation points for every converted partner-colour occupant and activation points for both combination specials.
- When a bomb special activates through tap or through swipe with a non-licorice partner, award bomb activation points before pushing the suppressed footprint.
- Keep all other activation paths in `executeEffects()` so activation points are awarded exactly once per wave activation.
- Preserve move decrement, validation assumptions, cell causes, wave store and delayed scheduling.

**Code shape**

```ts
import { recordDamage } from './causality'
import { planCombination } from './combinations'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { type Effect, executeEffects } from './execute-effects'
import type { SwapCommand } from './interaction'
import { resolveMatches } from './match-resolution'
import { startWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution } from './resolution'
import { awardScore, scorePoints } from './scoring'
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
    const converted = { ...game, board: board.map(occupant => occupant && retained.has(occupant.id) ? { id: occupant.id, color: occupant.color, armed: true as const } : occupant && conversions.has(occupant.id) ? { id: occupant.id, color: occupant.color, special: conversions.get(occupant.id) } : occupant) }
    const conversionPoints = plan.conversions.reduce((total, conversion) => total + scorePoints.specialCreation[conversion.special], 0)
    game = awardScore(converted, conversionPoints + scorePoints.specialActivation[left.special] + scorePoints.specialActivation[right.special])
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
    if (special === 'bomb' && first !== second && !partner.licorice) {
      game = awardScore(game, scorePoints.specialActivation.bomb)
      effects.push({ cells: specialCells(game, anchor, 'bomb', partner.color), suppressActivation: new Set([game.board[anchor]!.id]) })
    } else effects.push({ cells: [anchor] })
  }
  const cellCauses = new Map(state.cellCauses)
  cellCauses.set(first, state.activeCauses)
  cellCauses.set(second, state.activeCauses)
  state = { ...state, game, cellCauses }
  if (!effects.length) return resolveMatches(state, [second, first])
  const started = startWave(state, 'command')
  const damage = executeEffects(game, effects, started.wave)
  const recorded = recordDamage(started.state, damage.game, started.state.activeCauses)
  const stored = storeWave(recorded, damage.wave)
  const moving = new Set([...stored.moving].filter(id => !damage.removedIds.has(id)))
  let next: Resolution = { ...emitPresentation({ ...stored, moving }, ...damage.presentation), queue: schedule(stored.queue, stored.queue.tick, 'match', { kind: 'match', preferredAnchors: [second, first] }) }
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of [...delayed, ...damage.delayed]) if (!damage.removedIds.has(effect.occupantId)) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, started.wave.id)
  return next
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "startWave|storeWave|preferredAnchors|emitPresentation|conversionPoints|specialActivation" src/domain/command-resolution.ts`. Expected result: matches show scoring additions alongside preserved package 02 wave scheduling and package 03 presentation emission.
- Manual scenario: swap a bomb with a stripe special. Expected result: both trigger activation points are awarded once, converted candies award creation points, and converted specials activate in row-major order without duplicate points.

### 7. Use objective state and finalize terminal outcomes

**Files**

- Modify: `src/domain/gameplay-rules.ts`

**Changes**

- This is a cumulative replacement over package 02. Preserve `clearWaves()` in `evaluateTerminal()` after `completeCommands()` and before status checks.
- Replace the inline win predicate in `evaluateTerminal()` with `objectivesComplete(objectiveState(game))`.
- Finalize a win with `finalizeAttempt(game, 'won')` before checking moves.
- Finalize a loss with `finalizeAttempt(game, 'lost')` when `game.moves <= 0` and objectives are incomplete.
- Finalize shuffle exhaustion with `finalizeAttempt({ ...game, seed }, 'failed')`.
- Preserve `completeCommands()`, deadlock shuffle behavior, move acceptance and terminal ordering.

**Code shape**

```ts
import { acceptCommand } from './command-resolution'
import type { Game } from './core'
import { resolveWrappedEffect } from './delayed-effects'
import { validateCommand } from './interaction'
import { resolveMatches } from './match-resolution'
import { clearWaves } from './match-wave'
import { nextRandom } from './random'
import type { Resolution, ResolutionRules } from './resolution'
import { finalizeAttempt, objectiveState, objectivesComplete } from './scoring'
import { spawnDispensers } from './spawn'
import { groups } from './specials'

export function hasLegalCommand(game: Game): boolean {
  const moving = new Set<number>()
  return game.board.some((occupant, index) => {
    if (!occupant) return false
    const first = { index, id: occupant.id }
    return [index, index + 1, index + 8].some(target => {
      const other = game.board[target]
      return !!other && validateCommand(game, moving, { first, second: { index: target, id: other.id } }, 8)
    })
  })
}

function completeCommands(state: Resolution): Resolution {
  let game = state.game
  const pendingCauses = new Set<number>()
  for (const event of state.queue.pending) {
    const payload = event.payload
    if (payload.kind === 'effect') for (const cause of payload.causes) pendingCauses.add(cause)
    if (payload.kind === 'arrival' && state.moving.has(payload.occupantId)) for (const cause of state.cellCauses.get(payload.destination) ?? []) pendingCauses.add(cause)
  }
  // Vacancies may still be filled by a moving upstream occupant.
  for (const [index, causes] of state.cellCauses) {
    if (!game.board[index] && !game.chocolate[index] && !game.frosting[index] && state.moving.size) for (const cause of causes) pendingCauses.add(cause)
  }
  const completed = new Set<number>()
  for (const [commandId, removed] of state.chocolateCommands.entries()) {
    if (removed === null || pendingCauses.has(commandId)) continue
    completed.add(commandId)
    if (removed) continue
    const candidates = game.board.flatMap((candy, index) => candy && !state.moving.has(candy.id) && !candy.armed && !candy.special && !candy.licorice && !game.overlay[index] && [index - 1, index + 1, index - 8, index + 8].some(neighbor => neighbor >= 0 && neighbor < 64 && Math.abs(neighbor % 8 - index % 8) + Math.abs(Math.floor(neighbor / 8) - Math.floor(index / 8)) === 1 && game.chocolate[neighbor]) ? [index] : [])
    if (!candidates.length) continue
    const [value, seed] = nextRandom(game.seed)
    const target = candidates[Math.floor(value * candidates.length)]!
    game = { ...game, seed, chocolate: game.chocolate.map((present, index) => present || index === target), board: game.board.map((candy, index) => index === target ? null : candy) }
  }
  return { ...state, game, chocolateCommands: state.chocolateCommands.map((removed, index) => completed.has(index) ? null : removed), cellCauses: new Map([...state.cellCauses].map(([index, causes]) => [index, causes.filter(cause => !completed.has(cause))])), activeCauses: [] }
}

function evaluateTerminal(state: Resolution): Resolution {
  state = completeCommands(state)
  const game = state.game
  state = clearWaves({ ...state, chocolateCommands: [], cellCauses: new Map(), activeCauses: [] })
  if (game.status !== 'playing') return state
  if (objectivesComplete(objectiveState(game))) return { ...state, game: finalizeAttempt(game, 'won') }
  if (game.moves <= 0) return { ...state, game: finalizeAttempt(game, 'lost') }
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
  return { ...state, game: finalizeAttempt({ ...game, seed }, 'failed') }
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

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "clearWaves|finalizeAttempt|objectivesComplete\\(objectiveState" src/domain/gameplay-rules.ts`. Expected result: matches for package 02 wave cleanup, objective completion and terminal finalization.
- Manual scenario: finish objectives on the last move with a cascade. Expected result: status becomes `'won'`, waves are cleared, and `Game.result` contains 1 to 3 stars.

### 8. Use shared objective completion in command validation

**Files**

- Modify: `src/domain/interaction.ts`

**Changes**

- Replace the inline target colour, jelly and frosting completion check in `validateCommand()` with `objectivesComplete(objectiveState(game))`.
- Preserve all cell, occupant identity, overlay, armed, moving, adjacency and match checks.

**Code shape**

```ts
import type { Game } from './core'
import { objectiveState, objectivesComplete } from './scoring'
import { groups } from './specials'

export type OccupantReference = Readonly<{ index: number; id: number }>
export type SwapCommand = Readonly<{ first: OccupantReference; second: OccupantReference }>

/** Validate against current logical occupancy, never against a rendered snapshot. */
export function validateCommand(game: Game, movingIds: ReadonlySet<number>, command: SwapCommand, size: number): boolean {
  if (game.status !== 'playing' || game.moves <= 0 || objectivesComplete(objectiveState(game))) return false
  const { first, second } = command
  for (const reference of [first, second]) {
    if (!Number.isInteger(reference.index) || reference.index < 0 || reference.index >= game.board.length || game.overlay[reference.index] || game.board[reference.index]?.armed || movingIds.has(reference.id) || game.board[reference.index]?.id !== reference.id) return false
  }
  const left = game.board[first.index]!
  const right = game.board[second.index]!
  if (first.index === second.index) return !!left.special
  if (Math.abs(first.index % size - second.index % size) + Math.abs(Math.floor(first.index / size) - Math.floor(second.index / size)) !== 1) return false
  if (left.special || right.special) return true
  const candidate = game.board.map(occupant => occupant && !movingIds.has(occupant.id) ? occupant : null)
  candidate[first.index] = right
  candidate[second.index] = left
  return groups(candidate, size).some(group => group.cells.includes(first.index) || group.cells.includes(second.index))
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "objectivesComplete\\(objectiveState\\(game\\)\\)" src/domain/interaction.ts`. Expected result: one match in the `validateCommand()` early return.
- Manual scenario: reach zero moves with jelly remaining on a level. Expected result: further swap input is rejected and the attempt can reach the loss check.

### 9. Finalize scheduler and headless exhaustion failures

**Files**

- Modify: `src/domain/resolution.ts`
- Modify: `src/domain/drain-resolution.ts`

**Changes**

- This is a cumulative replacement over packages 02 and 03. Preserve package 02 wave state, `waveId` effect events, `preferredAnchors` match events, `activateStoredWave()` and `ResolutionRules.match` signature. Preserve package 03 `PresentationLog`, `emitPresentation()` and the package 03 `advanceResolution()` behavior that never clears the presentation log.
- In `advanceResolution()`, replace the direct exhausted failure assignment with `finalizeAttempt(result.state.game, 'failed')`.
- In `drainResolution()`, replace the direct exhaustion failure assignment with `finalizeAttempt(state.game, 'failed')`.
- Preserve scheduler phases, budget limits, terminal scheduling and all other transition behavior.

**Code shape**

`src/domain/resolution.ts` complete cumulative file:

```ts
import { type Causes, mergeCauses } from './causality'
import type { Game } from './core'
import { advance, emptyQueue, type EventQueue, schedule } from './event-queue'
import { type SwapCommand, validateCommand } from './interaction'
import { activateStoredWave, emptyWaveState, type WaveState } from './match-wave'
import { appendPresentation, emptyPresentationLog, type PresentationLog, type PresentationPayload } from './presentation'
import { finalizeAttempt } from './scoring'
import { applyTransport, planTransport } from './transport'

export type ResolutionEvent =
  | { kind: 'input'; command: SwapCommand }
  | { kind: 'arrival'; occupantId: number; destination: number }
  | { kind: 'effect'; occupantId: number; radius: number; causes: Causes; waveId: number }
  | { kind: 'match'; preferredAnchors?: readonly number[] }
  | { kind: 'transport' }
  | { kind: 'terminal' }
export type Resolution = Readonly<{ game: Game; moving: ReadonlySet<number>; queue: EventQueue<ResolutionEvent>; chocolateCommands: readonly (boolean | null)[]; cellCauses: ReadonlyMap<number, Causes>; activeCauses: Causes; presentation: PresentationLog; wave: WaveState }>
export function createResolution(game: Game): Resolution {
  return { game, moving: new Set(), queue: emptyQueue<ResolutionEvent>(), chocolateCommands: [], cellCauses: new Map(), activeCauses: [], presentation: emptyPresentationLog(), wave: emptyWaveState() }
}
export function enqueueCommand(state: Resolution, command: SwapCommand): Resolution {
  return { ...state, queue: schedule(state.queue, state.queue.tick, 'input', { kind: 'input', command }) }
}
export function emitPresentation(state: Resolution, ...payloads: readonly PresentationPayload[]): Resolution {
  if (!payloads.length) return state
  return { ...state, presentation: appendPresentation(state.presentation, state.queue.tick, payloads) }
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
  const result = advance(initial, initial.queue, tick, (previous, queue, event) => {
    let state: Resolution = { ...previous, queue, activeCauses: [] }
    const payload = event.payload
    switch (payload.kind) {
      case 'input': {
        const accepted = validateCommand(state.game, state.moving, payload.command, 8)
        if (state.game.status === 'playing' && payload.command.first.index !== payload.command.second.index && state.game.board[payload.command.first.index]?.id === payload.command.first.id && state.game.board[payload.command.second.index]?.id === payload.command.second.id) state = emitPresentation(state, { kind: 'swap', command: payload.command, accepted })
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
  return { ...result.state, queue: result.queue, game: result.exhausted ? finalizeAttempt(result.state.game, 'failed') : result.state.game }
}
```

`src/domain/drain-resolution.ts` complete file:

```ts
import { advanceResolution, type Resolution, type ResolutionRules } from './resolution'
import { finalizeAttempt } from './scoring'

/** Headless consumers advance the same logical scheduler as the interactive game. */
export function drainResolution(initial: Resolution, rules: ResolutionRules, maximumTicks = 4096): Resolution {
  if (!Number.isSafeInteger(maximumTicks) || maximumTicks < 1) throw new Error('Invalid resolution tick budget')
  let state = initial
  const deadline = initial.queue.tick + maximumTicks
  if (!Number.isSafeInteger(deadline)) throw new Error('Invalid resolution deadline')
  while (state.game.status === 'playing') {
    const nextEvent = state.queue.pending[0]
    if (!nextEvent && !state.moving.size) return state
    if (!nextEvent || nextEvent.tick > deadline) break
    state = advanceResolution(state, nextEvent.tick, rules)
  }
  if (state.game.status !== 'playing') return state
  return { ...state, game: finalizeAttempt(state.game, 'failed') }
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "finalizeAttempt" src/domain/resolution.ts src/domain/drain-resolution.ts`. Expected result: one exhausted-failure finalization match in each file.
- Run `rg -n "PresentationLog|emitPresentation|activateStoredWave|preferredAnchors|waveId" src/domain/resolution.ts`. Expected result: package 02 wave contracts and package 03 presentation contracts remain present.

### 10. Update HUD, victory display and win result delivery

**Files**

- Modify: `src/GameScreen.tsx`
- Modify: `src/campaign/Overworld.tsx`

**Changes**

- This is a cumulative replacement over package 03. Preserve `presentation={resolution.presentation}` as a `PresentationLog`, `attempt={generation}`, `onTerminalPresented`, the `presented` state, the `terminalPresented` gate for the victory overlay and status text, `Resolving...` before terminal presentation, and immediate failure presentation for `game.status === 'failed'`.
- Change `GameScreen` prop `onWin` to `(result: AttemptResult) => void`.
- Read `objectiveState(game)` for HUD target-colour, jelly and frosting remaining values.
- Read `attemptResult(game)` for stars, score and moves remaining.
- Show score and stars in the HUD. Show stars, score, thresholds and moves remaining in the victory section inside the package 03 `terminalPresented` gate.
- Report `attemptResult(game)` to `onWin` once per `generation` with a `useRef` guard from authoritative `game.status === 'won'`, independent of terminal presentation timing.
- Keep the 100 ms tick timer, its `!document.hidden` guard, `key={generation}`, restart behavior, Next level behavior and status text.
- In `Overworld`, read `result.levelId` for the existing `completeLevel()` call. Package 06 replaces `completeLevel()` behavior with versioned progress and rewards.

**Code shape**

`src/GameScreen.tsx` complete cumulative file:

```tsx
import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import type { Game } from './domain/core'
import { attemptResult, objectiveState, type AttemptResult } from './domain/scoring'
import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

export function GameScreen({ level, onWin, onExit, onNext }: { level: Level; onWin: (result: AttemptResult) => void; onExit: () => void; onNext?: () => void }) {
  const [snapshot, send] = useMachine(gameMachine, { input: level })
  const { resolution, selected, generation } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const objectives = objectiveState(game)
  const result = attemptResult(game)
  const reported = useRef<number | null>(null)
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)
  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, PRESENTATION_TIMING.domainTickMilliseconds)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])
  useEffect(() => {
    if (game.status !== 'won' || reported.current === generation) return
    reported.current = generation
    onWin(attemptResult(game))
  }, [game, generation, onWin])
  const status = game.status === 'playing'
    ? 'Select adjacent settled candies to swap.'
    : !terminalPresented
      ? 'Resolving...'
      : game.status === 'won'
        ? 'Level complete'
        : game.status === 'lost'
          ? 'Out of moves'
          : 'Resolution failed. Restart to retry.'
  return <main className="game">
    <h1>{level.title}</h1><button onClick={onExit}>Campaign</button>
    <div className="hud"><span>Score: {game.score}</span><span>Moves: {game.moves}</span><span>{objectives.targetColor} candies left: {objectives.targetRemaining}</span><span>Jelly: {objectives.jellyRemaining}</span><span>Frosting: {objectives.frostingRemaining}</span><span>Stars: {result.stars} / 3</span></div>
    <div className="board-shell">
      <PixiBoard presentation={resolution.presentation} attempt={generation} game={game} moving={moving} selected={game.status === 'playing' ? selected : null} onSwap={command => send({ type: 'SWAP', command })} onPress={reference => send({ type: 'PRESS', reference })} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status"><h2>Level complete!</h2><p>All objectives completed</p><p>Stars: {result.stars} of 3</p><p>Score: {result.score}</p><p>2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p><strong>{result.movesRemaining} moves remaining</strong>{onNext && <button className="next-level" onClick={onNext}>Next level</button>}<div><button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Replay</button> <button onClick={onExit}>Campaign</button></div></section>}
    </div>
    <p role="status">{status}</p>
    <button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Restart</button><p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
```

`src/campaign/Overworld.tsx` complete file:

```tsx
import { useCallback, useState } from 'react'

import type { AttemptResult } from '../domain/scoring'
import { GameScreen } from '../GameScreen'
import { type Level,levels } from '../levels/schema'
import { completeLevel, loadProgress, saveProgress } from './progress'
export function Overworld() {
  const [progress, setProgress] = useState(loadProgress)
  const [selected, setSelected] = useState<Level | null>(null)
  const [storageFailed, setStorageFailed] = useState(false)
  const onWin = useCallback((result: AttemptResult) => {
    const next = completeLevel(progress, result.levelId)
    if (next === progress) return
    setProgress(next)
    setStorageFailed(!saveProgress(next))
  }, [progress])
  const nextLevel = selected ? levels[levels.findIndex(level => level.id === selected.id) + 1] : undefined
  if (selected) return <GameScreen key={selected.id} level={selected} onWin={onWin} onExit={() => setSelected(null)} onNext={nextLevel ? () => setSelected(nextLevel) : undefined} />
  return <main className="game">
    <h1>Candy Match</h1>
    <p>Reward points: {progress.rewardPoints}</p>
    {storageFailed && <p role="alert">Progress could not be saved.</p>}
    {levels.map((level, index) => <p key={level.id}><button disabled={index > 0 && !progress.completed.includes(levels[index - 1]?.id ?? '')} onClick={() => setSelected(level)}>{level.title}{progress.completed.includes(level.id) ? ' — Completed' : ''}</button></p>)}
    <a href="?evidence">Mechanical evidence workbench</a>
  </main>
}
```

`src/editor/LevelEditor.tsx` needs no change because its `onWin={() => {}}` and `onWin={() => setPreview(null)}` callbacks accept any arguments.

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "PresentationLog|attempt=\\{generation\\}|onTerminalPresented|terminalPresented|Resolving" src/GameScreen.tsx`. Expected result: package 03 log, terminal gate and `Resolving...` state remain present.
- Manual scenario in `pnpm dev`: make the final winning move with a cascade. Expected result: the board rejects input at terminal status, the victory overlay waits behind `Resolving...` until terminal presentation, the overlay shows score, stars, thresholds and moves remaining, and `onWin` receives one `AttemptResult` for that generation.

### 11. Update simulator output

**Files**

- Modify: `src/simulation/simulator.ts`

**Changes**

- Import `attemptResult`, `objectiveShortfall` and `objectiveState` from `../domain/scoring`.
- Accumulate score, stars and objective shortfall per run.
- Return `meanScore`, `meanStars` and objective-based `meanShortfall` with existing fields.
- Preserve `chooseMove()`, run count clamping, seed sequence and loop termination.
- Package 05 owns the shuffle counter and calibration report. Package 05 may extend this return object with `meanShuffles` after this work.

**Code shape**

```ts
import { createGame, type Game,matches, move, size } from '../domain/core'
import { validateCommand } from '../domain/interaction'
import { attemptResult, objectiveShortfall, objectiveState } from '../domain/scoring'
import type { Level } from '../levels/schema'
function chooseMove(game: Game): [number, number] | undefined {
  let best: [number, number] | undefined
  let bestScore = -1
  for (const [first, candy] of game.board.entries()) {
    if (!candy) continue
    for (const second of [first, first + 1, first + size]) {
      const partner = game.board[second]
      if (!partner || !validateCommand(game, new Set(), { first: { index: first, id: candy.id }, second: { index: second, id: partner.id } }, size)) continue
      const board = [...game.board]; board[first] = partner; board[second] = candy
      const cleared = matches(board)
      const score = cleared.size + [...cleared].filter(index => board[index]?.color === game.level.targetColor).length * 3 + (candy.special || partner.special ? 10 : 0)
      if (score > bestScore) { bestScore = score; best = [first, second] }
    }
  }
  return best
}
export function simulate(level: Level, runs: number) {
  const count = Math.min(100, Math.max(1, Math.floor(runs)))
  let wins = 0, movesUsed = 0, shortfall = 0, score = 0, stars = 0
  for (let run = 0; run < count; run++) {
    let game = createGame((level.seed + run) >>> 0, level)
    for (let turn = 0; turn < level.moves && game.status === 'playing'; turn++) {
      const command = chooseMove(game)
      if (!command) break
      game = move(game, ...command).game
    }
    const result = attemptResult(game)
    if (game.status === 'won') wins++
    movesUsed += level.moves - game.moves
    shortfall += objectiveShortfall(objectiveState(game))
    score += result.score
    stars += result.stars
  }
  return { runs: count, wins, winRate: wins / count, meanMoves: movesUsed / count, meanScore: score / count, meanStars: stars / count, meanShortfall: shortfall / count }
}
```

**Validation**

- Run `pnpm typecheck`. Expected result: exit code 0.
- Run `rg -n "attemptResult|objectiveShortfall|objectiveState|meanScore|meanStars" src/simulation/simulator.ts`. Expected result: matches for score, stars and objective shortfall accumulation and output fields.
- Manual scenario: open `?editor`, click Simulate 10 seeds. Expected result: the JSON result includes `meanScore`, `meanStars`, `meanShortfall` and existing fields, with `meanStars` 0 when no run wins and between 1 and 3 when every run wins.

## Invariants

- Score is a nonnegative safe integer in `Game.score`. It never decreases during an attempt.
- Score changes only inside domain transitions while `Game.status` is `'playing'`. Presentation callbacks, GSAP timelines, React renders and input selection never change score. `awardScore()` returns the input game unchanged after any terminal status.
- Every removed occupant contributes exactly once to score. A removal that is suppressed by an overlay layer contributes only layer points.
- Layer points equal the actual decrease in jelly, frosting or overlay layers. Package 01 classification changes alter only the actual decrease.
- Every special activation contributes activation points once per activation ledger entry. Suppressed automatic activation never awards a second activation bonus.
- Every placed special contributes creation points once. A creation that loses its anchor to an existing occupant contributes no points.
- `ObjectiveState` uses `level.targetColor`, `game.remaining`, total jelly layers and total frosting layers. All victory and move-acceptance checks use the same objective predicate.
- `starThresholds` is always a strictly increasing pair of positive integers after level validation.
- A won attempt has `stars` in `{1, 2, 3}`. A lost or failed attempt has `stars` equal to `0`.
- `Game.result` is set at most once. `finalizeAttempt()` returns the existing game for any status other than `'playing'`.
- Terminal evaluation runs only when no occupant is moving and no queued event is pending. Win evaluation runs before loss evaluation.
- Invalid commands do not change score, moves, objectives or randomness.
- `AttemptResult` contains exactly `levelId`, `score`, `stars` and `movesRemaining`.
- `LevelSchema` remains strict and accepts existing level JSON without `starThresholds` by applying the default.
- Package 01 direct and adjacent damage semantics remain unchanged. `scoreDamage()` records only the actual layer deltas and removed occupant IDs produced by package 01 `applyDamage()`.
- Package 02 wave state remains present on every `Resolution`. Protected occupants receive no activation points, removal points or layer points during their protected wave. Each activation awards points at most once per wave.
- Package 02 `evaluateTerminal()` clears waves before terminal status checks. `finalizeAttempt()` sets `Game.result` after wave cleanup and preserves all package 02 wave cleanup behavior.
- Package 03 `Resolution.presentation` remains a contiguous per-attempt `PresentationLog`. `advanceResolution()` never clears it. `GameScreen` passes the log, attempt generation and terminal callback to `PixiBoard` unchanged from package 03.
- Package 03 terminal presentation gating remains independent of domain scoring. `onWin(AttemptResult)` fires once per generation from authoritative `game.status === 'won'` and does not wait for `terminalPresented`.

## Edge cases and failure behavior

- An overlay absorbs a hit and no occupant is removed. The overlay layer loses one layer, and score increases by 30. No removal points are awarded.
- A blast removes an occupant with multiple layers under it. Layer points count each layer that actually decreases during that damage call.
- A wrapped special activates and is retained as armed. The first stage awards activation points and no removal points. The delayed second blast awards damage and layer points, with no second activation bonus.
- A bomb taps without a partner. `acceptCommand()` awards bomb activation points and suppresses automatic activation in `executeEffects()`. Swiping a bomb into licorice falls through to the non-suppressed path, so `executeEffects()` awards bomb activation points once.
- Two specials combine. Both specials award activation points in `acceptCommand()`. Converted partner-colour candies award creation points in the same call. Converted specials award activation points when `executeEffects()` processes their cell.
- A fish-wrapped target is converted to wrapped. The conversion awards creation points in `executeEffects()` and the activated wrapped awards activation points in the same call.
- A special pattern finds no eligible anchor. No creation is placed and no creation points are awarded.
- A newly created special is protected by package 02 for the rest of its match wave. The creating match awards creation points once. A later blast or activation in the same wave does not damage the protected occupant and awards no removal, activation or layer points for that protected cell. A later wave can damage it and awards normal points.
- An adjacent match hits frosting, chocolate or licorice under package 01 rules. `scoreDamage()` awards frosting layer points for the layer loss, chocolate points for chocolate removal, or licorice removal points plus jelly layer points for adjacent licorice removal. Adjacent hits that change no state award no points.
- A direct hit is absorbed by overlay under package 01 rules. Overlay layer points apply. Jelly layer points apply when package 01 removes a jelly layer. No removal points apply while the occupant survives.
- Two effects in one wave cover one existing special. Package 02 activation deduplication awards activation points once.
- A delayed wrapped effect belongs to its originating wave. Protected creations from that wave award no points if the delayed blast covers them. The delayed blast still awards damage points for unprotected cells.
- A move produces a cascade that reaches terminal status. Domain score and `Game.result` settle after all pending match and transport work resolves. The package 03 victory overlay remains hidden behind `Resolving...` until presentation consumes the cumulative log and finishes active handles, then shows the same `AttemptResult` and score.
- A terminal status arrives while the package 03 driver is suspended. Domain `Game.result` and `onWin(AttemptResult)` are already settled from authoritative status. The victory overlay appears only after `resume()` reconciles and `terminalPresented` fires for the current generation and status.
- A win and zero moves occur together from the final cascade. `evaluateTerminal()` checks objectives first and finalizes status `'won'`. The result has 1 to 3 stars.
- Moves reach zero while objectives remain. `evaluateTerminal()` finalizes status `'lost'` with `stars: 0`.
- A resolution budget exhausts or deadlock shuffle fails. The game status becomes `'failed'` with `stars: 0` and a stored result. The player can restart without spending currency or lives.
- `onWin` changes identity after the parent updates progress. The `reported` ref prevents a second result delivery for the same `generation`.
- The player restarts after a win. `generation` increments. The next win reports once for the new generation.
- A level omits `starThresholds`. `LevelSchema` applies `[1500, 2500]`.
- A level supplies equal or decreasing thresholds. `LevelSchema` rejects the level before an attempt starts.
- A level supplies only jelly or frosting objectives with `targetCount: 0`. `ObjectiveState.targetRemaining` starts at 0 and completion depends on jelly and frosting layers.

## Verification

Run these commands after implementation:

```text
pnpm typecheck
pnpm lint
pnpm build
```

Expected outcomes: all three commands exit with status 0. No new automated tests are added per `AGENTS.md`.

Run these cumulative symbol checks to confirm packages 01, 02 and 03 contracts remain after package 04:

```text
rg -n "DamageEffect|effectTargets|matchDamageEffect" src/domain
rg -n "MatchWave|activateStoredWave|startWave|chooseCreationAnchor|clearWaves" src/domain
rg -n "PresentationLog|emitPresentation|PresentationDriver" src
```

Expected outcomes: all three checks find the symbols in their package 01, 02 and 03 files and in the cumulative package 04 files. `src/domain/presentation.ts`, `src/presentation/driver.ts`, `src/domain/match-wave.ts`, `src/domain/damage.ts`, `src/domain/effects.ts`, `src/domain/special-effects.ts`, `src/domain/delayed-effects.ts`, `src/domain/specials.ts`, `src/PixiBoard.tsx` and `src/machine/game-machine.ts` remain unchanged from packages 01 to 03.

Manual scenarios:

1. Start level 1 and make one valid match. The HUD shows score increased by at least 60 points for a three-candy match, moves decreased by one, and the target-colour remaining count decreases for removed target-colour candies.
2. Attempt an invalid adjacent swap. The board, score, moves, target-colour remaining count and cumulative `PresentationLog` stay unchanged except for the rejected swap event when package 03 emits it.
3. Create a four-match or five-match. The score increases by removal points and the matching creation points. The special appears at the package 02 preferred anchor order destination, source, intersection, then row-major eligible cell.
4. Activate a stripe or bomb. The score increases by removal points, layer points and the matching activation points. Package 02 activation deduplication prevents a second activation bonus in the same wave. The package 03 log contains every special and damage payload in sequence with no gap.
5. Use a level with adjacent frosting, chocolate or licorice under package 01 rules. Adjacent frosting reduces frost layers and awards 60 points per layer removed. Adjacent chocolate removal awards 50 points and awards no jelly layer points. Adjacent licorice removal awards 20 removal points plus 40 jelly layer points when jelly is present. Jelly under non-licorice adjacent blockers stays unchanged and awards no jelly points.
6. Import a level in `LevelEditor` with jelly and frosting layers and `targetCount: 0`. Remove an occupant on a jelly cell and check that jelly remaining decreases by one layer and score increases by the jelly points. Win only after all jelly and frosting layers reach zero.
7. Set up a level where the final move completes all objectives through a cascade. The attempt ends with status won, stars in `{1, 2, 3}`, and the victory section shows score, stars, thresholds and moves remaining after `Resolving...` clears. `onWin` receives `AttemptResult` once from authoritative status.
8. Use a level that cannot complete objectives before moves reach zero. The attempt ends with status lost. The HUD shows zero stars. No result is reported through `onWin`.
9. Import a level without `starThresholds`. The editor accepts it and `GameScreen` victory displays thresholds `[1500, 2500]` values. Import a level with `[2500, 1500]`. The editor reports a schema error.
10. Click Replay after a win then win again. Each attempt reports one result to the parent. No duplicate result for the same generation appears. Replay disposes old presentation handles and starts a new empty log.
11. Trigger a terminal status while animations are running or while the package 03 driver is suspended. The board rejects input at terminal status. The overlay waits for terminal presentation or resume. Domain `AttemptResult` is already final and `onWin` fires from authoritative status once per generation.
12. Press Simulate 10 seeds in `LevelEditor`. The JSON result includes `meanScore`, `meanStars`, `meanShortfall` and the existing fields. `meanStars` is 0 when every run loses and is between 1 and 3 when every run wins.

## Acceptance criteria

- `src/domain/scoring.ts` exports `AttemptResult` with exactly `levelId`, `score`, `stars` and `movesRemaining`, plus the documented scoring and objective functions.
- `Game.score` starts at 0 in `createGame()` and changes only through domain scoring transitions.
- Removed normal candies award 20 points, removed special or armed occupants award 60 points, jelly layers award 40 points, frosting layers award 60 points, overlay layers award 30 points, chocolate removal awards 50 points, special activations and creations use the documented table.
- `GameScreen` HUD shows current score, moves, target-colour remaining, jelly layers remaining, frosting layers remaining and earned stars.
- `GameScreen` victory section shows `AttemptResult.stars`, `AttemptResult.score`, threshold values and `AttemptResult.movesRemaining` inside the package 03 terminal presentation gate.
- `GameScreen` keeps the package 03 `PresentationLog`, `attempt={generation}`, `onTerminalPresented`, `Resolving...` state and immediate failure presentation. `onWin(AttemptResult)` fires once per generation from authoritative status.
- Package 01 direct/adjacent damage, package 02 wave protection and activation deduplication, and package 03 presentation log and driver contracts remain intact in cumulative files.
- A win produces 1, 2 or 3 stars according to `starThresholds`. A loss or failure produces 0 stars.
- `finalizeAttempt()` sets `Game.result` once. A terminal cascade that satisfies objectives at zero moves wins before loss.
- `LevelSchema` accepts the ten generated levels and imports without `starThresholds` using default `[1500, 2500]`. It rejects non-increasing thresholds.
- `simulate()` returns `meanScore`, `meanStars` and `meanShortfall` with existing fields.
- `pnpm typecheck`, `pnpm lint` and `pnpm build` pass.
- Manual scenarios 1 through 12 produce their stated observable outcomes.
- The three cumulative symbol checks return the expected package 01 to 04 symbols and preserve-only files remain unchanged.

## Known limits and parity evidence

- Point values, special bonus values and star threshold formulas are provisional project tuning. No controlled King observation establishes these values.
- Rule ledger `C03` terminal barrier behavior is a project decision. Win-before-loss after pending work settles follows the ledger. The mechanical evidence matrix still marks `C03` as historical blocked evidence, and the 2026-12-25 maintainer authorization makes the project decision non-blocking.
- Objectives cover only target-colour count, jelly layers and frosting layers. Other objective types such as ingredients, orders or chocolate clearing are not implemented by this plan.
- Score attribution uses current damage deltas. If package 01 changes the set of removed occupants or layer changes, scoring follows the new deltas without additional point rules. Any new scoring source introduced by package 01, package 02 or package 05 must call `awardScore()` at its domain transition point.
- Package 01 direct and adjacent damage, package 02 match-wave protection and package 03 presentation ownership are earlier increments. Package 04 layers scoring, objectives, stars and `AttemptResult` on their cumulative code. Apply packages in order 01, 02, 03, 04.
- Persistent best score, accumulated stars, versioned progress migration, idempotent rewards and booster inventory remain owned by package 06. This plan only delivers `AttemptResult` and keeps current v1 progress behavior working.
- Shuffle count reporting and calibration thresholds remain owned by package 05. This plan leaves `simulate()` extensible for the `meanShuffles` field.
