# Implementation Plan: Graphical level editor and difficulty calibration

## Goal

Replace the JSON textarea editor with a graphical 8x8 level editor that uses pure typed operations and validates every change with `LevelSchema`. Provide deterministic headless simulation and difficulty calibration that use the same domain engine as gameplay, use a visible-state-only heuristic agent, use separate calibration and evaluation seed ranges, and report win rate, mean moves used, mean score, mean shuffles, and mean objective shortfall. Calibration reports advisory results only and never changes a level.

## Current state

Repository-confirmed facts:

- `src/editor/LevelEditor.tsx` exports `LevelEditor`. The component edits one JSON textarea, parses the text with `JSON.parse` and `LevelSchema.parse` inside `readLevel()`, renders `GameScreen` for playtest, and calls `simulate(level, 10)` for simulation. The component has no grid, no per-cell operations, no undo or redo, and no calibration metrics.
- `src/simulation/simulator.ts` exports `chooseMove(game)` and `simulate(level, runs)`. `chooseMove` scans `game.board` cells and tests right and down neighbors with `validateCommand`. The function scores immediate `matches(board)` cells, target-color matches, and a flat special bonus. `simulate` caps runs at 100, uses seeds `(level.seed + run) >>> 0`, reports `runs`, `wins`, `winRate`, `meanMoves`, and `meanShortfall`, and does not report score, shuffles, separate seed ranges, or objective shortfall for jelly and frosting.
- `src/levels/schema.ts` exports `ColorSchema`, `LevelSchema`, and `Level`; built-in campaign levels now live in `src/levels/campaign.ts`. `LevelSchema` is a strict version 1 schema with `id`, `version`, `topology`, `title`, `moves` from 1 to 100, `targetColor`, `targetCount` from 0 to 500, 64-cell arrays `licorice`, `chocolate`, `frosting` (0 to 5), `overlay` (0 to 2), and `jelly` (0 to 2), a six-element nonnegative `weights` tuple with at least two positive colors, and `seed` from 0 to 4294967295. The `superRefine` callback checks chocolate and licorice compatibility, objective presence, layer terrain compatibility, and positive color weight coverage.
- `src/domain/topology.ts` exports `TopologySchema`, `Topology`, and `rectangularTopology`. A topology contains `playable` (64 booleans), `dispensers`, and `edges` with `kind` `vertical`, `diagonal`, or `portal`. `TopologySchema` rejects non-playable dispenser cells, non-playable edge endpoints, cycles, and playable cells unreachable from a dispenser.
- `src/domain/core.ts` exports `size` (8), `Game`, `createGame`, and `move`. `Game` currently contains `board`, `level`, `jelly`, `frosting`, `chocolate`, `overlay`, `seed`, `nextId`, `moves`, `remaining`, and `status`. `Game` currently has no `shuffles` field. `createGame` drains transport and spawn until quiescent and rejects a seed that cannot produce a playable board.
- `src/domain/gameplay-rules.ts` exports `gameplayRules` and contains `evaluateTerminal`. When the board has no legal command, `evaluateTerminal` shuffles eligible ordinary candies for up to 100 attempts. On success the function returns `{ ...state, game: candidate }`. The function does not count performed shuffles.
- `src/domain/interaction.ts` exports `validateCommand(game, movingIds, command, size)` and `SwapCommand`. `src/domain/specials.ts` exports `groups(board, size)` returning objects with `cells`, `special`, and `intersections`. Package 02 keeps these signatures and shapes.
- `src/GameScreen.tsx` exports `GameScreen` with props `level`, `onWin`, `onExit`, and optional `onNext`. Package 04 changes `onWin` to `(result: AttemptResult) => void`. A zero-argument callback remains type-compatible.
- `src/main.tsx` renders `LevelEditor` when the URL search parameters contain `editor`.
- `src/evidence.ts` exports `EvidenceSchema`, `missingRules`, and rule identifiers. Evidence handling remains separate from the editor.
- `package.json` defines `typecheck` (`tsc --noEmit`), `lint` (`eslint . --max-warnings 0`), and `build` (`pnpm typecheck && vite build`).

Assumed applied dependencies:

- Packages 01 through 04 are applied before package 05 starts.
- Package 04 adds `src/domain/scoring.ts` with `ObjectiveState`, `AttemptResult`, `objectiveState(game)`, `objectiveShortfall(objectives)`, and `attemptResult(game)`. `AttemptResult` has `levelId`, `score`, `stars`, and `movesRemaining`.
- Package 04 adds `score: number` and `result: AttemptResult | null` to `Game` and initializes both in `createGame`.
- Package 04 adds `starThresholds` to `LevelSchema` with default `[1500, 2500]` and type `StarThresholds`.
- Package 02 keeps `groups(board, size)`, `move(game, first, second)`, and `validateCommand(game, movingIds, command, size)` signatures and does not change the deadlock shuffle in `evaluateTerminal`.

## Target design

The target has three parts:

1. Domain reporting field.
   - `Game` has `shuffles: number`.
   - `createGame` initializes `shuffles` to `0`.
   - A successful deadlock shuffle in `evaluateTerminal` increases `shuffles` by one.
2. Pure editor model and graphical UI.
   - `src/editor/editor-state.ts` owns `EditorState`, `EditorAction`, `editorReducer`, `initialEditorState`, `defaultEditorLevel`, `parseLevelJson`, and `formatLevel`.
   - Every structured edit constructs a candidate `Level` without mutating the current level.
   - Every candidate passes `LevelSchema.safeParse` before it enters `level` and history.
   - A rejected candidate returns the previous state plus a formatted validation error. The editor never keeps a partially applied edit.
   - History stores immutable `Level` snapshots. History is bounded to 100 entries.
   - `src/editor/LevelGrid.tsx` renders the 64 cells and calls `onPaint(index)`.
   - `src/editor/LevelEditor.tsx` composes the grid, paint tools, field inputs, topology controls, JSON import and export, playtest, and calibration controls.
3. Deterministic simulation and calibration.
   - `src/simulation/simulator.ts` exports `chooseMove`, `seedForRun`, `runCalibration`, `CALIBRATION_SEED_OFFSET`, `EVALUATION_SEED_OFFSET`, and `MAX_RUNS_PER_SPLIT`.
   - `chooseMove` reads only visible `Game` state. The function never reads `game.seed`, never calls `nextRandom`, and never calls `move` while scoring candidates.
   - `runCalibration` runs two independent splits. Calibration seeds start at `level.seed`. Evaluation seeds start at `level.seed + 1000000`. Each split runs 1 to 100 consecutive seeds.
   - Each attempt executes moves through `move(game, first, second)` from the domain engine. Terminal metrics come from `attemptResult(game)`, `objectiveState(game)`, `objectiveShortfall(objectives)`, and `game.shuffles`.
   - The calibration report is read-only. The editor never applies a level change from calibration results.

### Decisions and unresolved questions

Provisional project decisions:

- Board size stays 8x8 with 64 cells, matching `size` in `src/domain/core.ts` and the fixed 64-element arrays in `LevelSchema`.
- Paint tools cycle values forward. Jelly cycles 0, 1, 2, 0. Frosting cycles 0, 1, 2, 3, 4, 5, 0. Overlay cycles 0, 1, 2, 0. Chocolate and licorice toggle. Dispenser toggles membership in `topology.dispensers`.
- The Terrain tool toggles playability. Changing a playable cell to void clears jelly, frosting, overlay, chocolate, and licorice on that cell and removes its dispenser and incident edges. Changing a void cell to playable adds a vertical edge from the playable cell directly above when that cell exists and is playable. Otherwise the cell becomes a dispenser.
- A structured edit that makes the level invalid is rejected. The error text comes from `LevelSchema`. The editor keeps the previous valid level.
- The editor exposes all level fields: `id`, `title`, `moves`, `targetColor`, `targetCount`, `seed`, `starThresholds`, six `weights`, 64 cells, dispensers, and topology edges.
- Transport edges are edited with explicit source, destination, and kind controls plus per-edge remove buttons.
- Undo and redo store complete `Level` snapshots. A new committed edit clears the redo list. History keeps at most 100 snapshots.
- Text and number inputs commit on blur or Enter. This avoids storing invalid partial input in the level.
- The heuristic agent scores legal commands from visible state only. Tie-breaking uses ascending first index, then ascending second index. The heuristic weights are provisional tuning values, not game rules: matched cell 1, target-color eligible matched cell +5, created special +10, special activation 8 for horizontal or vertical, 12 for wrapped, 16 for bomb, 10 for fish, jelly layer 2, frosting layer 2, overlay layer 1, chocolate 4.
- A deadlock shuffle counter increases once per successful shuffle performed in `evaluateTerminal`. Attempts that fail before a candidate is accepted do not increase the counter. Exhausted shuffle attempts end with status `failed` and keep the existing counter.
- Calibration and evaluation seed ranges are disjoint by construction. `MAX_RUNS_PER_SPLIT` is 100. `EVALUATION_SEED_OFFSET` is 1000000. Since 100 is less than 1000000, consecutive unsigned 32-bit ranges cannot overlap.
- Calibration is advisory. Designers use calibration seeds for tuning and evaluation seeds to check the result. No automatic edit or approval exists.

Unresolved King parity evidence:

- Rule R01 shuffle mechanics, shuffle eligibility, and exact shuffle randomness remain unverified against a recorded King variant. The `shuffles` counter reports project behavior and does not claim King parity.
- Difficulty bands, win-rate targets, and hidden difficulty adjustment are not verified King behavior. The report exposes measurements for designer decisions only.
- Refill distribution R02 remains a project-configurable weighted distribution. Calibration reports do not establish RNG parity.

## File map

| Action | Path | Symbols | Purpose |
| --- | --- | --- | --- |
| Modify | `src/domain/core.ts` | `Game`, `createGame` | Add `shuffles: number` and initialize it to 0 |
| Modify | `src/domain/gameplay-rules.ts` | `evaluateTerminal` | Increase `shuffles` when a deadlock shuffle succeeds |
| Modify | `src/levels/schema.ts` | `LevelSchema` superRefine callback | Add per-field validation paths and per-layer terrain messages |
| Modify | `src/simulation/simulator.ts` | `chooseMove`, `seedForRun`, `runCalibration`, `CALIBRATION_SEED_OFFSET`, `EVALUATION_SEED_OFFSET`, `MAX_RUNS_PER_SPLIT`, `SimulationReport`, `CalibrationReport`, `SimulationOptions` | Visible-state agent, split seed ranges, and calibration metrics |
| Create | `src/editor/editor-state.ts` | `EditorState`, `EditorAction`, `LayerTool`, `Edge`, `ImportResult`, `editorReducer`, `initialEditorState`, `defaultEditorLevel`, `parseLevelJson`, `formatLevel`, `BOARD_SIZE`, `BOARD_CELLS`, `HISTORY_LIMIT` | Pure typed level editing operations and validation |
| Create | `src/editor/LevelGrid.tsx` | `LevelGrid` | Render the 8x8 cell grid and paint clicks |
| Modify | `src/editor/LevelEditor.tsx` | `LevelEditor` | Graphical editor, JSON import and export, playtest, and calibration report |
| Modify | `src/game.css` | `.editor-grid`, `.editor-cell`, `.editor-tools`, `.editor-fields`, `.editor-field`, `.editor-json`, `.editor-report` | Layout and readable cell markers |

## Dependencies

- Package 01 (`docs/implementation/01-mechanical-correctness.md`) must be applied first. Package 05 simulation consumes the resulting domain damage and match behavior through `move` and `groups`.
- Package 02 (`docs/implementation/02-match-wave-protection.md`) must be applied first. Package 05 keeps the confirmed `groups`, `move`, and `validateCommand` interfaces and does not change match-wave logic.
- Package 03 (`docs/implementation/03-presentation-and-input.md`) must be applied first. Package 05 playtest uses `GameScreen` and does not access presentation internals.
- Package 04 (`docs/implementation/04-scoring-and-objectives.md`) must be applied first. Package 05 requires `src/domain/scoring.ts`, `Game.score`, `Game.result`, `LevelSchema.starThresholds`, and the `GameScreen.onWin` signature. Package 04 adds `meanScore`, `meanStars`, and `meanShortfall` to `simulate()` in `src/simulation/simulator.ts`. Step 3 replaces `simulate()` with `runCalibration()` and preserves `meanStars` in each `SimulationReport`.
- Existing source dependencies: `src/domain/core.ts` (`createGame`, `move`, `size`, `Game`), `src/domain/interaction.ts` (`validateCommand`, `SwapCommand`, `OccupantReference`), `src/domain/specials.ts` (`groups`, `Special`), `src/domain/scoring.ts` (`attemptResult`, `objectiveState`, `objectiveShortfall`), `src/domain/topology.ts` (`Topology`), `src/levels/schema.ts` (`LevelSchema`, `ColorSchema`, `Level`, `levels`), and `src/GameScreen.tsx` (`GameScreen`).

## Implementation steps

### 1. Add the shuffle counter to the domain engine

**Files**

- `Modify: src/domain/core.ts`
- `Modify: src/domain/gameplay-rules.ts`

**Changes**

- Add `shuffles: number` to `Game` in `src/domain/core.ts`.
- Initialize `shuffles: 0` in the initial `Game` object inside `createGame()`.
- Keep the package 04 fields `score: number` and `result: AttemptResult | null` and their imports unchanged.
- In `evaluateTerminal()` in `src/domain/gameplay-rules.ts`, return the accepted shuffle candidate with `shuffles: game.shuffles + 1`.
- Do not change the failed shuffle return added by package 04. Do not change shuffle eligibility or retry count.
- Keep package 04's `finalizeAttempt` calls for win, loss, and failure unchanged.
- Package 02 adds a `clearWaves()` call around terminal cleanup. Keep that call unchanged.

**Code shape**

`src/domain/core.ts` requires the package 04 import:

```ts
import type { AttemptResult } from './scoring' // added by package 04, keep unchanged
```

Replace the `Game` type with this complete line. Keep all surrounding imports and declarations unchanged.

```ts
export type Game = { board: Board; level: Level; jelly: readonly number[]; frosting: readonly number[]; chocolate: readonly boolean[]; overlay: readonly number[]; seed: number; nextId: number; moves: number; remaining: number; score: number; result: AttemptResult | null; shuffles: number; status: 'playing' | 'won' | 'lost' | 'failed' }
```

In `createGame()`, replace the initial `Game` assignment with this complete line. Keep the remainder of `createGame()` unchanged.

```ts
  let game: Game = { board: Array<Candy | null>(64).fill(null), level, jelly: [...level.jelly], frosting: [...level.frosting], chocolate: [...level.chocolate], overlay: [...level.overlay], seed: seed >>> 0, nextId: 1, moves: level.moves, remaining: level.targetCount, score: 0, result: null, shuffles: 0, status: 'playing' }
```

In `evaluateTerminal()` in `src/domain/gameplay-rules.ts`, replace the candidate return inside the shuffle loop with this code. Keep the surrounding loop and the failed return unchanged.

```ts
    const candidate = { ...game, board, seed }
    if (!groups(board, 8).length && hasLegalCommand(candidate)) return { ...state, game: { ...candidate, shuffles: game.shuffles + 1 } }
```

**Validation**

- Run `pnpm typecheck` and expect no errors.
- Inspect `createGame(1, levels[0])`. The returned `Game` has `shuffles === 0`.
- Trigger a deadlock shuffle in a running attempt. The resulting `Game` has `shuffles === 1` more than before the shuffle.

### 2. Add precise validation paths and per-layer terrain messages

**Files**

- `Modify: src/levels/schema.ts`

**Changes**

- Keep the package 04 `starThresholds` field, `StarThresholdsSchema`, and defaults unchanged.
- Replace only the `superRefine` callback on `LevelSchema` with the callback below.
- Add field paths to every custom issue so `parseLevelJson()` shows field names.
- Split the mixed jelly, frosting, and overlay terrain check into three checks with distinct messages.

**Code shape**

```ts
}).strict().superRefine((level, context) => {
  if (level.chocolate.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.overlay[index]))) context.addIssue({ code: 'custom', path: ['chocolate'], message: 'Chocolate requires unobstructed playable terrain' })
  if (level.licorice.some((present, index) => present && (!level.topology.playable[index] || level.frosting[index] || level.chocolate[index] || level.overlay[index]))) context.addIssue({ code: 'custom', path: ['licorice'], message: 'Licorice requires unobstructed playable terrain' })
  if (!level.targetCount && !level.jelly.some(Boolean) && !level.frosting.some(Boolean)) context.addIssue({ code: 'custom', path: ['targetCount'], message: 'Level requires an objective' })
  if (level.jelly.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['jelly'], message: 'Jelly requires playable terrain' })
  if (level.frosting.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['frosting'], message: 'Frosting requires playable terrain' })
  if (level.overlay.some((layers, index) => layers > 0 && !level.topology.playable[index])) context.addIssue({ code: 'custom', path: ['overlay'], message: 'Overlay requires playable terrain' })
})
```

**Validation**

- Run `pnpm typecheck` and expect no errors.
- Run `pnpm lint` and expect no errors.
- In the browser console, `LevelSchema.safeParse({ ...levels[0], moves: 0 }).error?.issues[0]?.path` returns a path containing `moves`.
- A level with jelly on a void cell reports `jelly: Jelly requires playable terrain`.

### 3. Replace the simulator with deterministic calibration

**Files**

- `Modify: src/simulation/simulator.ts`

**Changes**

- Replace the complete contents of `src/simulation/simulator.ts` with the code below.
- Keep the visible-state agent free of `game.seed`, `nextRandom`, and candidate execution through `move`.
- Enumerate special taps and right and down swaps. `validateCommand` removes illegal commands.
- Score each legal candidate on a copied board with `groups(board, size)` and visible layer arrays.
- Execute the selected command with `move(game, first, second)`.
- Use `attemptResult(game)` for score, stars, and moves remaining.
- Use `objectiveShortfall(objectiveState(game))` for objective shortfall.
- Report both calibration and evaluation splits in one `CalibrationReport`.
- Replace the old `simulate` export. `src/editor/LevelEditor.tsx` is the only caller and step 6 updates it.

**Code shape**

```ts
import { createGame, type Game, move, size } from '../domain/core'
import { type OccupantReference, type SwapCommand, validateCommand } from '../domain/interaction'
import { attemptResult, objectiveShortfall, objectiveState } from '../domain/scoring'
import { groups, type Special } from '../domain/specials'
import type { Level } from '../levels/schema'

export type SimulationSplit = 'calibration' | 'evaluation'

export const CALIBRATION_SEED_OFFSET = 0
export const EVALUATION_SEED_OFFSET = 1_000_000
export const MAX_RUNS_PER_SPLIT = 100

export type SimulationOptions = Readonly<{ calibrationRuns?: number; evaluationRuns?: number }>

export type SimulationReport = Readonly<{
  split: SimulationSplit
  runs: number
  wins: number
  winRate: number
  meanMovesUsed: number
  meanScore: number
  meanStars: number
  meanShuffles: number
  meanObjectiveShortfall: number
}>

export type CalibrationReport = Readonly<{ calibration: SimulationReport; evaluation: SimulationReport }>

type RunOutcome = Readonly<{ won: boolean; movesUsed: number; score: number; stars: number; shuffles: number; objectiveShortfall: number }>

/** Visible state only. Seed, next ID, attempt result, and shuffle count are not readable. */
type VisibleGame = Omit<Game, 'seed' | 'nextId' | 'result' | 'shuffles'>

const NO_MOVING: ReadonlySet<number> = new Set()

const SPECIAL_SCORES: Readonly<Record<Special, number>> = {
  horizontal: 8,
  vertical: 8,
  wrapped: 12,
  bomb: 16,
  fish: 10,
}

export function seedForRun(levelSeed: number, split: SimulationSplit, run: number): number {
  if (!Number.isSafeInteger(run) || run < 0) throw new RangeError('Run index must be a nonnegative integer')
  const offset = split === 'evaluation' ? EVALUATION_SEED_OFFSET : CALIBRATION_SEED_OFFSET
  return (levelSeed + offset + run) >>> 0
}

function neighbors(index: number): number[] {
  const column = index % size
  const result: number[] = []
  if (column > 0) result.push(index - 1)
  if (column + 1 < size) result.push(index + 1)
  if (index >= size) result.push(index - size)
  if (index + size < size * size) result.push(index + size)
  return result
}

function layerScore(game: VisibleGame, index: number): number {
  const jelly = game.jelly[index] ?? 0
  const frosting = game.frosting[index] ?? 0
  const overlay = game.overlay[index] ?? 0
  const chocolate = game.chocolate[index] === true ? 4 : 0
  return jelly * 2 + frosting * 2 + overlay + chocolate
}

function candidateCommands(game: VisibleGame): readonly SwapCommand[] {
  const commands: SwapCommand[] = []
  const last = game.board.length - 1
  for (let index = 0; index <= last; index++) {
    const occupant = game.board[index]
    if (!occupant || game.overlay[index] || occupant.armed) continue
    const first: OccupantReference = { index, id: occupant.id }
    if (occupant.special) {
      const tap: SwapCommand = { first, second: first }
      if (validateCommand(game, NO_MOVING, tap, size)) commands.push(tap)
    }
    const column = index % size
    const targets: number[] = []
    if (column + 1 < size) targets.push(index + 1)
    if (index + size <= last) targets.push(index + size)
    for (const partnerIndex of targets) {
      const partner = game.board[partnerIndex]
      if (!partner) continue
      const command: SwapCommand = { first, second: { index: partnerIndex, id: partner.id } }
      if (validateCommand(game, NO_MOVING, command, size)) commands.push(command)
    }
  }
  return commands
}

function scoreCommand(game: VisibleGame, command: SwapCommand): number {
  const { first, second } = command
  const left = game.board[first.index]
  const right = game.board[second.index]
  if (!left || !right) return Number.NEGATIVE_INFINITY
  if (first.index === second.index) {
    if (!left.special) return Number.NEGATIVE_INFINITY
    return SPECIAL_SCORES[left.special] + layerScore(game, first.index)
  }
  const board = [...game.board]
  board[first.index] = right
  board[second.index] = left
  const postSwap: VisibleGame = { ...game, board }
  let score = 0
  const scoredLayers = new Set<number>()
  for (const group of groups(board, size)) {
    score += group.cells.length
    if (group.special) score += 10
    for (const cell of group.cells) {
      const occupant = board[cell]
      if (game.remaining > 0 && occupant && occupant.color === game.level.targetColor && !occupant.licorice && occupant.special !== 'bomb') score += 5
    }
    const affected = new Set<number>(group.cells)
    for (const cell of group.cells) {
      for (const neighbor of neighbors(cell)) {
        if (postSwap.frosting[neighbor] || postSwap.chocolate[neighbor] || postSwap.overlay[neighbor] || postSwap.board[neighbor]?.licorice) affected.add(neighbor)
      }
    }
    for (const cell of affected) {
      if (scoredLayers.has(cell)) continue
      scoredLayers.add(cell)
      score += layerScore(postSwap, cell)
    }
  }
  if (left.special) score += SPECIAL_SCORES[left.special]
  if (right.special) score += SPECIAL_SCORES[right.special]
  return score
}

function precedes(left: SwapCommand, right: SwapCommand): boolean {
  if (left.first.index !== right.first.index) return left.first.index < right.first.index
  return left.second.index < right.second.index
}

/** Reads visible game state only. VisibleGame has no seed, nextRandom, or future board. */
export function chooseMove(game: VisibleGame): SwapCommand | undefined {
  let best: SwapCommand | undefined
  let bestScore = Number.NEGATIVE_INFINITY
  for (const command of candidateCommands(game)) {
    const score = scoreCommand(game, command)
    if (!best || score > bestScore || (score === bestScore && precedes(command, best))) {
      best = command
      bestScore = score
    }
  }
  return best
}

function runAttempt(level: Level, seed: number): RunOutcome {
  let game = createGame(seed, level)
  while (game.status === 'playing' && game.moves > 0) {
    const command = chooseMove(game)
    if (!command) break
    const next = move(game, command.first.index, command.second.index).game
    if (next === game) break
    game = next
  }
  const result = attemptResult(game)
  const objectives = objectiveState(game)
  return {
    won: game.status === 'won',
    movesUsed: level.moves - result.movesRemaining,
    score: result.score,
    stars: result.stars,
    shuffles: game.shuffles,
    objectiveShortfall: objectiveShortfall(objectives),
  }
}

function validateRuns(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1 || value > MAX_RUNS_PER_SPLIT) throw new RangeError(`${label} must be an integer from 1 to ${MAX_RUNS_PER_SPLIT}`)
  return value
}

function runSplit(level: Level, split: SimulationSplit, runs: number): SimulationReport {
  let wins = 0
  let movesUsed = 0
  let score = 0
  let stars = 0
  let shuffles = 0
  let shortfall = 0
  for (let run = 0; run < runs; run++) {
    const outcome = runAttempt(level, seedForRun(level.seed, split, run))
    if (outcome.won) wins++
    movesUsed += outcome.movesUsed
    score += outcome.score
    stars += outcome.stars
    shuffles += outcome.shuffles
    shortfall += outcome.objectiveShortfall
  }
  return {
    split,
    runs,
    wins,
    winRate: wins / runs,
    meanMovesUsed: movesUsed / runs,
    meanScore: score / runs,
    meanStars: stars / runs,
    meanShuffles: shuffles / runs,
    meanObjectiveShortfall: shortfall / runs,
  }
}

export function runCalibration(level: Level, options: SimulationOptions = {}): CalibrationReport {
  const calibrationRuns = validateRuns(options.calibrationRuns ?? 20, 'Calibration runs')
  const evaluationRuns = validateRuns(options.evaluationRuns ?? 20, 'Evaluation runs')
  return {
    calibration: runSplit(level, 'calibration', calibrationRuns),
    evaluation: runSplit(level, 'evaluation', evaluationRuns),
  }
}
```

**Validation**

- Run `pnpm typecheck` and expect no errors after step 6 updates the only caller.
- Call `runCalibration(levels[0], { calibrationRuns: 2, evaluationRuns: 2 })` twice. Both calls return equal values.
- Confirm `chooseMove` accepts `VisibleGame` and that `scoreCommand` contains no `seed`, `nextRandom`, or `move(` reference.
- Inspect `runAttempt()`. It reads `game.shuffles` only after the attempt loop finishes and the game reaches a terminal status.

### 4. Create the pure editor state module

**Files**

- `Create: src/editor/editor-state.ts`

**Changes**

- Define the editor state, action union, layer tools, edge alias, import result, and validation formatting.
- Define `editorReducer` with complete handling for tool selection, cell painting, field edits, weights, target color, star thresholds, edge add and remove, undo, redo, JSON text edits, import, and export.
- Define `parseLevelJson` with JSON syntax handling and `LevelSchema.safeParse`.
- Define `formatLevel` for canonical indented JSON.
- Define `defaultEditorLevel` for the fallback initial level when `levels[0]` is absent.
- Define `initialEditorState`.
- Do not import `scoring` or domain runtime code. This module depends only on `Color`, `Topology`, and `src/levels/schema.ts`.

**Code shape**

```ts
import type { Color } from '../domain/core'
import type { Topology } from '../domain/topology'
import { type Level, LevelSchema } from '../levels/schema'

export const BOARD_SIZE = 8
export const BOARD_CELLS = BOARD_SIZE * BOARD_SIZE
export const HISTORY_LIMIT = 100

const MAX_JELLY = 2
const MAX_FROSTING = 5
const MAX_OVERLAY = 2
const WEIGHT_COUNT = 6

export type LayerTool = 'playable' | 'jelly' | 'frosting' | 'chocolate' | 'licorice' | 'overlay' | 'dispenser'
export type Edge = Topology['edges'][number]

export type EditorState = Readonly<{
  level: Level
  tool: LayerTool
  past: readonly Level[]
  future: readonly Level[]
  error: string
  jsonText: string
}>

export type ImportResult =
  | Readonly<{ ok: true; level: Level }>
  | Readonly<{ ok: false; errors: readonly string[] }>

export type EditorAction =
  | Readonly<{ type: 'SELECT_TOOL'; tool: LayerTool }>
  | Readonly<{ type: 'PAINT_CELL'; index: number }>
  | Readonly<{ type: 'SET_TEXT'; field: 'id' | 'title'; value: string }>
  | Readonly<{ type: 'SET_NUMBER'; field: 'moves' | 'targetCount' | 'seed'; value: number }>
  | Readonly<{ type: 'SET_TARGET_COLOR'; value: Color }>
  | Readonly<{ type: 'SET_WEIGHT'; index: number; value: number }>
  | Readonly<{ type: 'SET_STAR_THRESHOLD'; index: 0 | 1; value: number }>
  | Readonly<{ type: 'ADD_EDGE'; edge: Edge }>
  | Readonly<{ type: 'REMOVE_EDGE'; index: number }>
  | Readonly<{ type: 'UNDO' }>
  | Readonly<{ type: 'REDO' }>
  | Readonly<{ type: 'SET_JSON_TEXT'; value: string }>
  | Readonly<{ type: 'IMPORT_JSON' }>
  | Readonly<{ type: 'EXPORT_JSON' }>

type ValidationIssue = Readonly<{ path: readonly PropertyKey[]; message: string }>

function formatIssue(issue: ValidationIssue): string {
  const location = issue.path.map(segment => String(segment)).join('.')
  return location ? `${location}: ${issue.message}` : issue.message
}

function formatIssues(issues: readonly ValidationIssue[]): string {
  return issues.map(formatIssue).join('\n')
}

export function formatLevel(level: Level): string {
  return JSON.stringify(level, null, 2)
}

export function parseLevelJson(source: string): ImportResult {
  let value: unknown
  try {
    value = JSON.parse(source) as unknown
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : String(failure)
    return { ok: false, errors: ['Invalid JSON: ' + message] }
  }
  const parsed = LevelSchema.safeParse(value)
  if (parsed.success) return { ok: true, level: parsed.data }
  return { ok: false, errors: parsed.error.issues.map(formatIssue) }
}

export function defaultEditorLevel(): Level {
  return LevelSchema.parse({
    id: 'level-new',
    version: 1,
    title: 'New level',
    moves: 20,
    targetColor: 'red',
    targetCount: 20,
    weights: [1, 1, 1, 1, 1, 1],
    seed: 1,
  })
}

export function initialEditorState(level: Level): EditorState {
  return { level, tool: 'jelly', past: [], future: [], error: '', jsonText: formatLevel(level) }
}

function commit(state: EditorState, candidate: Level): EditorState {
  const parsed = LevelSchema.safeParse(candidate)
  if (!parsed.success) return { ...state, error: formatIssues(parsed.error.issues) }
  const level = parsed.data
  if (formatLevel(level) === formatLevel(state.level)) return state.error ? { ...state, error: '' } : state
  return {
    ...state,
    level,
    past: [...state.past, state.level].slice(-HISTORY_LIMIT),
    future: [],
    error: '',
    jsonText: formatLevel(level),
  }
}

function clearLayer(layers: readonly number[], index: number): readonly number[] {
  return layers.map((value, position) => position === index ? 0 : value)
}

function clearBoolean(values: readonly boolean[], index: number): readonly boolean[] {
  return values.map((value, position) => position === index ? false : value)
}

function toggleBoolean(values: readonly boolean[], index: number): readonly boolean[] {
  return values.map((value, position) => position === index ? !value : value)
}

function disableCell(level: Level, index: number): Level {
  return {
    ...level,
    jelly: clearLayer(level.jelly, index),
    frosting: clearLayer(level.frosting, index),
    overlay: clearLayer(level.overlay, index),
    chocolate: clearBoolean(level.chocolate, index),
    licorice: clearBoolean(level.licorice, index),
    topology: {
      ...level.topology,
      playable: level.topology.playable.map((playable, position) => position === index ? false : playable),
      dispensers: level.topology.dispensers.filter(dispenser => dispenser !== index),
      edges: level.topology.edges.filter(edge => edge.source !== index && edge.destination !== index),
    },
  }
}

function enableCell(level: Level, index: number): Level {
  const playable = level.topology.playable.map((value, position) => position === index ? true : value)
  const above = index - BOARD_SIZE
  if (index >= BOARD_SIZE && level.topology.playable[above] === true) {
    return {
      ...level,
      topology: {
        ...level.topology,
        playable,
        edges: [...level.topology.edges, { source: above, destination: index, kind: 'vertical' }],
      },
    }
  }
  return {
    ...level,
    topology: {
      ...level.topology,
      playable,
      dispensers: [...level.topology.dispensers, index],
    },
  }
}

function paintCell(level: Level, index: number, tool: LayerTool): Level {
  const playable = level.topology.playable[index] === true
  if (tool === 'playable') return playable ? disableCell(level, index) : enableCell(level, index)
  if (tool === 'dispenser') {
    const present = level.topology.dispensers.includes(index)
    return {
      ...level,
      topology: {
        ...level.topology,
        dispensers: present
          ? level.topology.dispensers.filter(dispenser => dispenser !== index)
          : [...level.topology.dispensers, index],
      },
    }
  }
  if (tool === 'chocolate') return { ...level, chocolate: toggleBoolean(level.chocolate, index) }
  if (tool === 'licorice') return { ...level, licorice: toggleBoolean(level.licorice, index) }
  if (tool === 'jelly') {
    const current = level.jelly[index] ?? 0
    const next = current >= MAX_JELLY ? 0 : current + 1
    return { ...level, jelly: level.jelly.map((layers, position) => position === index ? next : layers) }
  }
  if (tool === 'frosting') {
    const current = level.frosting[index] ?? 0
    const next = current >= MAX_FROSTING ? 0 : current + 1
    return { ...level, frosting: level.frosting.map((layers, position) => position === index ? next : layers) }
  }
  const current = level.overlay[index] ?? 0
  const next = current >= MAX_OVERLAY ? 0 : current + 1
  return { ...level, overlay: level.overlay.map((layers, position) => position === index ? next : layers) }
}

function replaceWeight(weights: Level['weights'], index: number, value: number): Level['weights'] {
  const [first, second, third, fourth, fifth, sixth] = weights
  switch (index) {
    case 0: return [value, second, third, fourth, fifth, sixth]
    case 1: return [first, value, third, fourth, fifth, sixth]
    case 2: return [first, second, value, fourth, fifth, sixth]
    case 3: return [first, second, third, value, fifth, sixth]
    case 4: return [first, second, third, fourth, value, sixth]
    case 5: return [first, second, third, fourth, fifth, value]
    default: return weights
  }
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'SELECT_TOOL':
      return { ...state, tool: action.tool, error: '' }
    case 'PAINT_CELL': {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= BOARD_CELLS) {
        return { ...state, error: `Cell index must be an integer from 0 to ${BOARD_CELLS - 1}` }
      }
      return commit(state, paintCell(state.level, action.index, state.tool))
    }
    case 'SET_TEXT': {
      const candidate: Level = action.field === 'id'
        ? { ...state.level, id: action.value }
        : { ...state.level, title: action.value }
      return commit(state, candidate)
    }
    case 'SET_NUMBER': {
      const candidate: Level = action.field === 'moves'
        ? { ...state.level, moves: action.value }
        : action.field === 'targetCount'
          ? { ...state.level, targetCount: action.value }
          : { ...state.level, seed: action.value }
      return commit(state, candidate)
    }
    case 'SET_TARGET_COLOR':
      return commit(state, { ...state.level, targetColor: action.value })
    case 'SET_WEIGHT': {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= WEIGHT_COUNT) {
        return { ...state, error: `Weight index must be an integer from 0 to ${WEIGHT_COUNT - 1}` }
      }
      return commit(state, { ...state.level, weights: replaceWeight(state.level.weights, action.index, action.value) })
    }
    case 'SET_STAR_THRESHOLD': {
      const [oneStar, twoStar] = state.level.starThresholds
      const next: Level['starThresholds'] = action.index === 0
        ? [action.value, twoStar]
        : [oneStar, action.value]
      return commit(state, { ...state.level, starThresholds: next })
    }
    case 'ADD_EDGE': {
      const { edge } = action
      const exists = state.level.topology.edges.some(
        existing => existing.source === edge.source && existing.destination === edge.destination && existing.kind === edge.kind,
      )
      if (exists) return { ...state, error: 'Transport edge already exists' }
      return commit(state, {
        ...state.level,
        topology: { ...state.level.topology, edges: [...state.level.topology.edges, edge] },
      })
    }
    case 'REMOVE_EDGE': {
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= state.level.topology.edges.length) {
        return { ...state, error: 'Edge index is out of range' }
      }
      return commit(state, {
        ...state.level,
        topology: {
          ...state.level.topology,
          edges: state.level.topology.edges.filter((_, position) => position !== action.index),
        },
      })
    }
    case 'UNDO': {
      const previous = state.past.at(-1)
      if (!previous) return state
      return {
        ...state,
        level: previous,
        past: state.past.slice(0, -1),
        future: [state.level, ...state.future],
        error: '',
        jsonText: formatLevel(previous),
      }
    }
    case 'REDO': {
      const [next, ...remaining] = state.future
      if (!next) return state
      return {
        ...state,
        level: next,
        past: [...state.past, state.level].slice(-HISTORY_LIMIT),
        future: remaining,
        error: '',
        jsonText: formatLevel(next),
      }
    }
    case 'SET_JSON_TEXT':
      return { ...state, jsonText: action.value, error: '' }
    case 'IMPORT_JSON': {
      const parsed = parseLevelJson(state.jsonText)
      if (!parsed.ok) return { ...state, error: parsed.errors.join('\n') }
      return commit(state, parsed.level)
    }
    case 'EXPORT_JSON':
      return { ...state, jsonText: formatLevel(state.level), error: '' }
  }
}
```

**Validation**

- Run `pnpm typecheck` and expect no errors.
- Run `pnpm lint` and expect no errors.
- Call `editorReducer(initialEditorState(levels[0]), { type: 'PAINT_CELL', index: 0 })` with step 1 applied. The cell has one jelly layer because the initial tool is `jelly`.
- Send `PAINT_CELL` three times at the same index. The jelly count returns to 0.
- Change a cell layer, call `UNDO`, and call `REDO`. The level matches the state before undo and the state after the edit.
- Call `parseLevelJson('{')`. The result has `ok: false` and one error starting with `Invalid JSON:`.

### 5. Create the 8x8 level grid component

**Files**

- `Create: src/editor/LevelGrid.tsx`

**Changes**

- Render 64 cell buttons in row-major order.
- Show cell index, void state, dispenser marker, and layer markers.
- Provide an accessible label for each cell that lists row, column, playability, and layer counts.
- Call `onPaint(index)` when a cell button is clicked.
- Mark the grid with an accessible label that includes the selected tool name.

**Code shape**

```tsx
import type { Level } from '../levels/schema'
import { BOARD_CELLS, BOARD_SIZE, type LayerTool } from './editor-state'

type Props = Readonly<{ level: Level; tool: LayerTool; onPaint: (index: number) => void }>

const TOOL_NAMES: Readonly<Record<LayerTool, string>> = {
  playable: 'terrain',
  jelly: 'jelly',
  frosting: 'frosting',
  chocolate: 'chocolate',
  licorice: 'licorice',
  overlay: 'overlay',
  dispenser: 'dispenser',
}

function cellLabel(level: Level, index: number): string {
  const row = Math.floor(index / BOARD_SIZE) + 1
  const column = index % BOARD_SIZE + 1
  if (level.topology.playable[index] !== true) return `Row ${row}, column ${column}, void`
  const parts = [`Row ${row}, column ${column}`, 'playable']
  if (level.topology.dispensers.includes(index)) parts.push('dispenser')
  const jelly = level.jelly[index] ?? 0
  if (jelly > 0) parts.push(`jelly ${jelly}`)
  const frosting = level.frosting[index] ?? 0
  if (frosting > 0) parts.push(`frosting ${frosting}`)
  const overlay = level.overlay[index] ?? 0
  if (overlay > 0) parts.push(`overlay ${overlay}`)
  if (level.chocolate[index] === true) parts.push('chocolate')
  if (level.licorice[index] === true) parts.push('licorice')
  return parts.join(', ')
}

function CellMarks({ level, index }: Readonly<{ level: Level; index: number }>) {
  const marks: string[] = []
  if (level.topology.dispensers.includes(index)) marks.push('D')
  const jelly = level.jelly[index] ?? 0
  if (jelly > 0) marks.push(`J${jelly}`)
  const frosting = level.frosting[index] ?? 0
  if (frosting > 0) marks.push(`F${frosting}`)
  const overlay = level.overlay[index] ?? 0
  if (overlay > 0) marks.push(`O${overlay}`)
  if (level.chocolate[index] === true) marks.push('C')
  if (level.licorice[index] === true) marks.push('L')
  return <>{marks.map(mark => <span key={mark} className="editor-mark">{mark}</span>)}</>
}

const CELL_INDICES = Array.from({ length: BOARD_CELLS }, (_, index) => index)

export function LevelGrid({ level, tool, onPaint }: Props) {
  return <div className="editor-grid" role="group" aria-label={`Level board, painting ${TOOL_NAMES[tool]}`}>
    {CELL_INDICES.map(index => {
      const playable = level.topology.playable[index] === true
      return <button
        key={index}
        type="button"
        className={playable ? 'editor-cell' : 'editor-cell editor-cell-void'}
        aria-label={cellLabel(level, index)}
        onClick={() => onPaint(index)}
      >
        <span className="editor-cell-index">{index}</span>
        {playable ? <CellMarks level={level} index={index} /> : <span className="editor-mark">void</span>}
      </button>
    })}
  </div>
}
```

**Validation**

- Run `pnpm typecheck` and expect no errors after step 6 adds the only caller.
- In the browser at `?editor`, the grid shows 64 buttons. Each button has a row and column label. Clicking a cell applies the selected tool to that cell only.

### 6. Replace the editor component and add styles

**Files**

- `Modify: src/editor/LevelEditor.tsx`
- `Modify: src/game.css`

**Changes**

- Replace `LevelEditor` with the complete component below.
- Use `useReducer(editorReducer, initialEditorState(levels[0] ?? defaultEditorLevel()))`.
- Render the grid, tool buttons, Undo, Redo, Playtest, level settings, topology controls, calibration controls, JSON import and export, and Campaign link.
- Commit text and number inputs on blur or Enter with `defaultValue` and `key` so rejected input remains editable and accepted input displays the canonical value.
- Render `GameScreen` with `onWin={handleWin}` and `onExit={handleExit}` for playtest.
- Run `runCalibration` inside a try block. Display the thrown error when run counts are outside 1 to 100.
- Mark a report stale when `stored.level !== state.level` because a committed edit creates a new `Level` object and undo restores the stored object reference.
- State in visible text that calibration results are advisory and do not change the level.
- Append the listed CSS rules to `src/game.css`. Keep all existing CSS rules unchanged.

**Code shape**

```tsx
import { useCallback, useReducer, useState } from 'react'

import type { Color } from '../domain/core'
import { GameScreen } from '../GameScreen'
import { ColorSchema, type Level, levels } from '../levels/schema'
import { type CalibrationReport, runCalibration, seedForRun } from '../simulation/simulator'
import {
  BOARD_CELLS,
  BOARD_SIZE,
  defaultEditorLevel,
  type Edge,
  editorReducer,
  initialEditorState,
  type LayerTool,
} from './editor-state'
import { LevelGrid } from './LevelGrid'

const TOOL_ORDER: readonly LayerTool[] = ['playable', 'jelly', 'frosting', 'chocolate', 'licorice', 'overlay', 'dispenser']

const TOOL_LABELS: Readonly<Record<LayerTool, string>> = {
  playable: 'Terrain',
  jelly: 'Jelly',
  frosting: 'Frosting',
  chocolate: 'Chocolate',
  licorice: 'Licorice',
  overlay: 'Overlay',
  dispenser: 'Dispenser',
}

const EDGE_KINDS: readonly Edge['kind'][] = ['vertical', 'diagonal', 'portal']
const CELL_INDICES = Array.from({ length: BOARD_CELLS }, (_, index) => index)
const WEIGHT_FIELDS: readonly (readonly [Color, 0 | 1 | 2 | 3 | 4 | 5])[] = [
  ['red', 0],
  ['blue', 1],
  ['green', 2],
  ['yellow', 3],
  ['purple', 4],
  ['orange', 5],
]

type StoredReport = Readonly<{ level: Level; report: CalibrationReport }>

function cellOptionLabel(index: number): string {
  return `${index} (row ${Math.floor(index / BOARD_SIZE) + 1}, column ${index % BOARD_SIZE + 1})`
}

type TextFieldProps = Readonly<{ label: string; value: string; onCommit: (value: string) => void }>

function TextField({ label, value, onCommit }: TextFieldProps) {
  return <label className="editor-field">
    <span>{label}</span>
    <input
      key={value}
      type="text"
      defaultValue={value}
      onBlur={event => onCommit(event.currentTarget.value)}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  </label>
}

type NumberFieldProps = Readonly<{
  label: string
  value: number
  onCommit: (value: number) => void
  min?: number
  max?: number
  step?: number
}>

function NumberField({ label, value, onCommit, min, max, step = 1 }: NumberFieldProps) {
  return <label className="editor-field">
    <span>{label}</span>
    <input
      key={String(value)}
      type="number"
      defaultValue={String(value)}
      min={min}
      max={max}
      step={step}
      onBlur={event => {
        const raw = event.currentTarget.value
        onCommit(raw.trim() === '' ? Number.NaN : Number(raw))
      }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  </label>
}

function ReportTable({ stored, currentLevel }: Readonly<{ stored: StoredReport; currentLevel: Level }>) {
  const stale = stored.level !== currentLevel
  const splits = [stored.report.calibration, stored.report.evaluation]
  return <div className="editor-report">
    {stale && <p role="status">The level changed after this report. Run calibration again for current results.</p>}
    <table>
      <thead>
        <tr>
          <th scope="col">Seed range</th>
          <th scope="col">Runs</th>
          <th scope="col">Win rate</th>
          <th scope="col">Mean moves used</th>
          <th scope="col">Mean score</th>
          <th scope="col">Mean stars</th>
          <th scope="col">Mean shuffles</th>
          <th scope="col">Mean objective shortfall</th>
        </tr>
      </thead>
      <tbody>
        {splits.map(split => <tr key={split.split}>
          <th scope="row">{split.split === 'calibration' ? 'Calibration' : 'Evaluation'}</th>
          <td>{split.runs}</td>
          <td>{(split.winRate * 100).toFixed(1)}%</td>
          <td>{split.meanMovesUsed.toFixed(2)}</td>
          <td>{split.meanScore.toFixed(2)}</td>
          <td>{split.meanStars.toFixed(2)}</td>
          <td>{split.meanShuffles.toFixed(2)}</td>
          <td>{split.meanObjectiveShortfall.toFixed(2)}</td>
        </tr>)}
      </tbody>
    </table>
    <p>Results are advisory. Calibration never changes the level. Edit the level explicitly to apply tuning.</p>
  </div>
}

export function LevelEditor() {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState(levels[0] ?? defaultEditorLevel()))
  const [preview, setPreview] = useState<Level | null>(null)
  const [report, setReport] = useState<StoredReport | null>(null)
  const [calibrationRuns, setCalibrationRuns] = useState(20)
  const [evaluationRuns, setEvaluationRuns] = useState(20)
  const [simulationError, setSimulationError] = useState('')
  const [edgeSource, setEdgeSource] = useState(0)
  const [edgeDestination, setEdgeDestination] = useState(BOARD_SIZE)
  const [edgeKind, setEdgeKind] = useState<Edge['kind']>('vertical')

  const handleWin = useCallback(() => undefined, [])
  const handleExit = useCallback(() => { setPreview(null) }, [])

  function handleCalibrate() {
    try {
      const nextReport = runCalibration(state.level, { calibrationRuns, evaluationRuns })
      setReport({ level: state.level, report: nextReport })
      setSimulationError('')
    } catch (failure) {
      setReport(null)
      setSimulationError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  if (preview) return <GameScreen level={preview} onWin={handleWin} onExit={handleExit} />

  return <main className="game">
    <h1>Level editor</h1>
    <section aria-label="Level grid">
      <div className="editor-tools" role="group" aria-label="Paint tools">
        {TOOL_ORDER.map(tool => <button
          key={tool}
          type="button"
          aria-pressed={state.tool === tool}
          onClick={() => dispatch({ type: 'SELECT_TOOL', tool })}
        >{TOOL_LABELS[tool]}</button>)}
      </div>
      <LevelGrid level={state.level} tool={state.tool} onPaint={index => dispatch({ type: 'PAINT_CELL', index })} />
      <div className="editor-tools">
        <button type="button" disabled={state.past.length === 0} onClick={() => dispatch({ type: 'UNDO' })}>Undo</button>
        <button type="button" disabled={state.future.length === 0} onClick={() => dispatch({ type: 'REDO' })}>Redo</button>
        <button type="button" onClick={() => setPreview(state.level)}>Playtest</button>
      </div>
      <p>Terrain toggles playable and void. Painting a layer cycles its value. Invalid combinations show an error and leave the level unchanged.</p>
      {state.error && <pre role="alert">{state.error}</pre>}
    </section>
    <section aria-label="Level settings">
      <h2>Level settings</h2>
      <div className="editor-fields">
        <TextField label="Level ID" value={state.level.id} onCommit={value => dispatch({ type: 'SET_TEXT', field: 'id', value })} />
        <TextField label="Title" value={state.level.title} onCommit={value => dispatch({ type: 'SET_TEXT', field: 'title', value })} />
        <NumberField label="Moves" value={state.level.moves} min={1} max={100} onCommit={value => dispatch({ type: 'SET_NUMBER', field: 'moves', value })} />
        <label className="editor-field">
          <span>Target color</span>
          <select
            value={state.level.targetColor}
            onChange={event => {
              const parsed = ColorSchema.safeParse(event.target.value)
              if (parsed.success) dispatch({ type: 'SET_TARGET_COLOR', value: parsed.data })
            }}
          >
            {ColorSchema.options.map(color => <option key={color} value={color}>{color}</option>)}
          </select>
        </label>
        <NumberField label="Target count" value={state.level.targetCount} min={0} max={500} onCommit={value => dispatch({ type: 'SET_NUMBER', field: 'targetCount', value })} />
        <NumberField label="Refill seed" value={state.level.seed} min={0} max={4294967295} onCommit={value => dispatch({ type: 'SET_NUMBER', field: 'seed', value })} />
        <NumberField label="1-star score" value={state.level.starThresholds[0]} min={1} onCommit={value => dispatch({ type: 'SET_STAR_THRESHOLD', index: 0, value })} />
        <NumberField label="2-star score" value={state.level.starThresholds[1]} min={1} onCommit={value => dispatch({ type: 'SET_STAR_THRESHOLD', index: 1, value })} />
        {WEIGHT_FIELDS.map(([color, index]) => <NumberField
          key={color}
          label={`Weight ${color}`}
          value={state.level.weights[index]}
          min={0.000001}
          step={0.1}
          onCommit={value => dispatch({ type: 'SET_WEIGHT', index, value })}
        />)}
      </div>
    </section>
    <section aria-label="Topology">
      <h2>Topology</h2>
      <p>Use the Dispenser tool on a playable cell to toggle a dispenser. Add and remove transport edges below.</p>
      <div className="editor-fields">
        <label className="editor-field">
          <span>Edge source</span>
          <select value={edgeSource} onChange={event => setEdgeSource(Number(event.target.value))}>
            {CELL_INDICES.map(index => <option key={index} value={index}>{cellOptionLabel(index)}</option>)}
          </select>
        </label>
        <label className="editor-field">
          <span>Edge destination</span>
          <select value={edgeDestination} onChange={event => setEdgeDestination(Number(event.target.value))}>
            {CELL_INDICES.map(index => <option key={index} value={index}>{cellOptionLabel(index)}</option>)}
          </select>
        </label>
        <label className="editor-field">
          <span>Edge kind</span>
          <select
            value={edgeKind}
            onChange={event => {
              const next = EDGE_KINDS.find(kind => kind === event.target.value)
              if (next) setEdgeKind(next)
            }}
          >
            {EDGE_KINDS.map(kind => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </label>
      </div>
      <div className="editor-tools">
        <button type="button" onClick={() => dispatch({ type: 'ADD_EDGE', edge: { source: edgeSource, destination: edgeDestination, kind: edgeKind } })}>Add edge</button>
      </div>
      <ul>
        {state.level.topology.edges.map((edge, index) => <li key={`${edge.source}-${edge.destination}-${edge.kind}-${index}`}>
          {cellOptionLabel(edge.source)} to {cellOptionLabel(edge.destination)} ({edge.kind}){' '}
          <button
            type="button"
            aria-label={`Remove edge from ${edge.source} to ${edge.destination} (${edge.kind})`}
            onClick={() => dispatch({ type: 'REMOVE_EDGE', index })}
          >Remove</button>
        </li>)}
      </ul>
    </section>
    <section aria-label="Simulation and calibration">
      <h2>Calibration</h2>
      <p>Calibration seeds start at {seedForRun(state.level.seed, 'calibration', 0)}. Evaluation seeds start at {seedForRun(state.level.seed, 'evaluation', 0)}. Both ranges use consecutive seeds and stay separate.</p>
      <div className="editor-fields">
        <NumberField label="Calibration runs" value={calibrationRuns} min={1} max={100} onCommit={setCalibrationRuns} />
        <NumberField label="Evaluation runs" value={evaluationRuns} min={1} max={100} onCommit={setEvaluationRuns} />
      </div>
      <div className="editor-tools">
        <button type="button" onClick={handleCalibrate}>Run calibration</button>
      </div>
      {simulationError && <pre role="alert">{simulationError}</pre>}
      {report && <ReportTable stored={report} currentLevel={state.level} />}
    </section>
    <section aria-label="Level JSON">
      <h2>Level JSON</h2>
      <textarea
        className="editor-json"
        aria-label="Level JSON"
        rows={12}
        value={state.jsonText}
        onChange={event => dispatch({ type: 'SET_JSON_TEXT', value: event.target.value })}
      />
      <div className="editor-tools">
        <button type="button" onClick={() => dispatch({ type: 'IMPORT_JSON' })}>Import JSON</button>
        <button type="button" onClick={() => dispatch({ type: 'EXPORT_JSON' })}>Export JSON</button>
      </div>
      <p>Import validates JSON with LevelSchema. Export replaces the text with the current level JSON.</p>
    </section>
    <p><a href="?">Campaign</a></p>
  </main>
}
```

Append these CSS rules to `src/game.css`:

```css
.editor-grid { display: grid; grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 4px; background: #79577e; padding: 8px; border-radius: 12px; margin: 12px 0; }
.editor-cell { aspect-ratio: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; min-width: 0; padding: 2px; border: 2px solid transparent; border-radius: 8px; background: #ffffff30; color: inherit; cursor: pointer; font: inherit; }
.editor-cell-void { background: #48234430; color: #ffffffb0; }
.editor-cell-index { font-size: 10px; opacity: 0.65; }
.editor-mark { font-size: 11px; font-weight: 700; line-height: 1.1; }
.editor-tools { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin: 8px 0; }
.editor-tools button { padding: 6px 10px; border: 1px solid #79577e; border-radius: 8px; background: white; color: #482344; font: inherit; }
.editor-tools button[aria-pressed='true'] { background: #793f81; color: white; }
.editor-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px; text-align: left; margin: 12px 0; }
.editor-field { display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.editor-field input, .editor-field select { padding: 4px 6px; font: inherit; }
.editor-json { width: 100%; box-sizing: border-box; font-family: ui-monospace, monospace; font-size: 12px; }
.editor-report { text-align: left; overflow-x: auto; }
.editor-report table { width: 100%; border-collapse: collapse; font-size: 12px; }
.editor-report th, .editor-report td { border: 1px solid #79577e80; padding: 4px; }
```

**Validation**

- Run `pnpm typecheck`, `pnpm lint`, and `pnpm build`. Expect no errors and no warnings.
- Open the app at `?editor` and confirm the grid renders level 1 with 64 playable cells, top-row dispensers, moves 30, target color red, target count 20, seed 1, and two star threshold fields.
- Confirm the Campaign link opens `?` and the evidence workbench remains at `?evidence`.

## Invariants

- Authoritative game state remains in `Game` and `Resolution`. The editor and simulator never mutate `Game`, `Level`, or `Board` in place.
- The editor and simulator use the same domain engine as gameplay through `LevelSchema`, `createGame`, `validateCommand`, `move`, `attemptResult`, `objectiveState`, and `objectiveShortfall`.
- Every committed `EditorState.level` passes `LevelSchema` at version 1.
- A failed validation never changes `state.level`, `state.past`, or `state.future`.
- Undo restores the exact previous `Level` snapshot. Redo restores the exact undone `Level` snapshot. A committed edit clears `future`. History length never exceeds `HISTORY_LIMIT` (100).
- Structured edits never leave layer values on void cells, dispensers on void cells, incident edges on void cells, or unreachable playable cells.
- `Game.shuffles` starts at 0 and increases only by one per successful deadlock shuffle in `evaluateTerminal`.
- `chooseMove` accepts `VisibleGame` (`Omit<Game, 'seed' | 'nextId' | 'result' | 'shuffles'>`) and depends only on the visible snapshot: `board`, `overlay`, `jelly`, `frosting`, `chocolate`, `level.targetColor`, and `remaining`. The type prevents reading `game.seed`. The function never calls `nextRandom` and never calls `move` while scoring.
- Calibration seed set `{ (level.seed + run) >>> 0 | 0 <= run < calibrationRuns }` and evaluation seed set `{ (level.seed + 1000000 + run) >>> 0 | 0 <= run < evaluationRuns }` are disjoint because both run counts are at most 100 and 100 is less than 1000000.
- Calibration results never change the level. Only explicit editor actions and valid JSON imports change the level.
- `runCalibration` is deterministic. Repeated calls with the same level and run counts return equal reports.

## Edge cases and failure behavior

- Invalid JSON syntax in the import textarea shows `Invalid JSON: <message>`. The editor keeps the previous level and the textarea text.
- Valid JSON that fails `LevelSchema` shows one line per issue with the field path and message. The editor keeps the previous level and the textarea text.
- Unknown JSON keys fail because `LevelSchema` is strict.
- JSON without optional arrays or `starThresholds` parses with schema defaults. Its canonical text appears after import.
- Empty `id` or `title` fails with a path and message. The level keeps the old text. The input keeps the rejected text for correction.
- Non-finite, zero, negative, or over-limit numbers fail `LevelSchema`. The level keeps the old value. The input keeps the rejected text for correction.
- `moves` outside 1 to 100, `targetCount` outside 0 to 500, or `seed` outside 0 to 4294967295 fails validation.
- `starThresholds` that are not strictly increasing fails validation with `starThresholds: Star thresholds must increase` from package 04.
- Weights equal to or below zero fail validation.
- Setting `targetCount` to 0 when no jelly and no frosting exist fails with `Level requires an objective` on path `targetCount`.
- Painting chocolate on a cell with frosting, overlay, or void fails with `Chocolate requires unobstructed playable terrain`. Licorice follows the same rule and excludes chocolate too.
- Painting jelly, frosting, or overlay on a void cell fails with the matching layer message.
- Toggling a void cell to playable adds a vertical edge from the playable cell directly above. If the cell is in the top row or the cell above is void, the cell becomes a dispenser.
- Toggling a playable cell to void clears its layers, removes its dispenser, and removes incident edges. If another playable cell becomes unreachable, validation fails with `Every playable cell must be reachable from a dispenser` and the level stays unchanged.
- Removing a dispenser that disconnects playable cells fails with the reachability message.
- Adding a duplicate edge fails with `Transport edge already exists`.
- Adding an edge that creates a cycle fails with `Transport graph must be acyclic`. Adding an edge with a non-playable endpoint fails with `Transport endpoints must be playable`.
- Undo with empty `past` and redo with empty `future` do nothing.
- A level change makes an existing report stale. The report stays visible with a stale message until the designer runs calibration again.
- Calibration run counts outside 1 to 100, non-integer values, or `NaN` show a range error and clear the stored report.
- `createGame` returns status `failed` for a level and seed that cannot produce a stable playable board. `runAttempt` counts that attempt as not won, uses `movesRemaining` from `attemptResult(game)`, and reads `shuffles` and `objectiveState(game)` from the failed game.
- `chooseMove` returns `undefined` only when `validateCommand` accepts no candidate. `runAttempt` stops without looping and records the game's current metrics.
- A move that returns the same `Game` object stops the attempt loop to prevent an infinite loop.
- Shuffle attempts that fail all 100 tries end with status `failed` and do not increase `shuffles`.
- `seedForRun` wraps with `>>> 0`, matching unsigned 32-bit seeds required by `LevelSchema`.

## Verification

Run these commands after all steps:

- `pnpm install --frozen-lockfile`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm build`

Expected result: all commands exit with status 0, lint reports zero warnings, and build produces the Vite output.

Manual browser scenarios:

1. Open `?editor`.
   - Expected: the level 1 grid renders 64 playable cells with top-row `D` markers. Level settings show id `level-1`, title `Level 1`, moves 30, target color red, target count 20, seed 1, two star threshold fields, and six weight fields equal to 1.
2. Select Jelly and click cell 9 three times.
   - Expected: marks change `J1`, `J2`, then no jelly mark. JSON text updates after each accepted click.
3. Select Frosting and click cell 10 six times.
   - Expected: marks change `F1` through `F5`, then no mark.
4. Select Overlay and click cell 11 three times.
   - Expected: marks change `O1`, `O2`, then no mark.
5. Select Chocolate and click cell 12, then click cell 13 after painting jelly 1 and frosting 1 on cell 13.
   - Expected: cell 12 shows `C`. The second click shows `chocolate: Chocolate requires unobstructed playable terrain` and leaves cell 13 unchanged.
6. Select Licorice and click cell 12.
   - Expected: error `licorice: Licorice requires unobstructed playable terrain` appears and cell 12 stays chocolate only.
7. Use Undo and Redo repeatedly.
   - Expected: each undo restores the exact prior grid and JSON. Undo is disabled at the start. A new edit after undo disables redo.
8. Select Terrain and click cell 27, then click cell 35.
   - Expected: the first click fails with an unreachable-cell message because cells below lose their path. The second click fails because cell 27 is still playable. The level stays unchanged.
9. Select Terrain and click cell 0 on level 1.
   - Expected: cell 0 becomes void, its dispenser and vertical edge are removed, and cells 8 through 56 become unreachable, so the edit is rejected with an error. Then click cells 56, 48, 40, 32, 24, 16, 8, and 0 in that order. Each accepted edit updates JSON, and the final state has all column 0 cells void.
10. After scenario 9, select Terrain and click cell 8.
    - Expected: cell 8 becomes playable and becomes a dispenser because cell 0 above it is void. Reload `?editor`, toggle cell 56 to void, then select Terrain and click cell 56 again. Cell 56 becomes playable and a new vertical edge from cell 48 to cell 56 appears in the topology list.
11. Reload `?editor`. Select Dispenser and click cell 7.
    - Expected: the edit is rejected with `Every playable cell must be reachable from a dispenser` because cells 15 through 63 lose their path. Select Dispenser and click cell 40: cell 40 shows `D`. Click cell 40 again: the mark disappears and the edit succeeds.
12. In Topology, add an edge from cell 0 to cell 0 with kind vertical.
    - Expected: error `Transport graph must be acyclic`. Add a duplicate vertical edge from cell 0 to cell 8: error `Transport edge already exists`. Remove the first vertical edge from cell 0 to cell 8: error about reachable playable cells and the level stays unchanged. Add a diagonal edge from cell 0 to cell 9: succeeds and appears in the edge list. Remove that diagonal edge: succeeds.
13. Set Moves to 0 and blur the input.
    - Expected: error on path `moves`, level keeps moves 30, input keeps `0`. Set Moves to 25 and blur: level shows 25 moves and input shows 25. Set Moves to 101: error, level keeps 25.
14. Set Target count to 0 while no jelly or frosting exist.
    - Expected: error `Level requires an objective` on path `targetCount` and the level keeps the prior target count.
15. Set 1-star score to 3000 while 2-star score is 1500.
    - Expected: error `starThresholds: Star thresholds must increase`. Set 1-star to 1000 and 2-star to 3000 and expect success.
16. Clear the JSON textarea and type `{`.
    - Expected: clicking Import JSON shows `Invalid JSON:` and the grid keeps the current level.
17. Replace the JSON with a valid level object that omits optional arrays and `starThresholds`, with id `import-test`, moves 12, target color blue, target count 8, weights `[1,1,1,1,1,1]`, and seed 5.
    - Expected: Import JSON succeeds. Grid shows all playable cells and top-row dispensers. Star threshold fields show 1500 and 2500. The textarea shows canonical formatted JSON with all fields.
18. Click Playtest.
    - Expected: GameScreen opens with the current level. The board is playable and Exit returns to the editor with the same level and history.
19. Run calibration with calibration runs 20 and evaluation runs 20.
    - Expected: a two-row table shows Calibration and Evaluation with runs, win rate, mean moves used, mean score, mean stars, mean shuffles, and mean objective shortfall. Calibration seed start equals the level seed. Evaluation seed start equals the level seed plus 1000000. No level field changes.
20. Click Run calibration again without changes.
    - Expected: every reported value is identical to scenario 19.
21. Change Target count and commit. Leave the report visible.
    - Expected: the table shows `The level changed after this report. Run calibration again for current results.` The level contains only the explicit Target count edit.
22. Set Calibration runs to 0.
    - Expected: clicking Run calibration shows `Calibration runs must be an integer from 1 to 100` and clears the report.
23. Open `?` and `?evidence`.
    - Expected: the campaign screen and evidence workbench render as before.

## Acceptance criteria

- `src/editor/LevelEditor.tsx` renders a graphical 8x8 grid with cell-level paint tools for terrain, jelly, frosting, chocolate, licorice, overlay, and dispenser.
- The editor edits `id`, `title`, `moves`, `targetColor`, `targetCount`, `seed`, `starThresholds`, six `weights`, dispensers, and topology edges.
- Every structured edit validates the candidate with `LevelSchema` before commit. Invalid edits show field-path errors and do not change the level.
- JSON import validates with `LevelSchema` and reports syntax errors and schema issues. JSON export writes the current level as canonical indented JSON.
- Undo and redo restore exact level snapshots and are bounded to 100 entries.
- Playtest opens `GameScreen` with the edited level and returns to the editor on exit.
- `src/simulation/simulator.ts` exposes `chooseMove`, `seedForRun`, and `runCalibration`. `chooseMove` accepts `VisibleGame`, never reads a seed, and never calls `nextRandom`.
- Simulated attempts execute through `move`, read score, stars, and moves remaining from `attemptResult`, read objective shortfall from `objectiveState` and `objectiveShortfall`, and read shuffles from `game.shuffles`.
- Calibration uses seeds starting at `level.seed`. Evaluation uses seeds starting at `level.seed + 1000000`. Both splits run 1 to 100 consecutive seeds and never overlap.
- The calibration table reports win rate, mean moves used, mean score, mean stars, mean shuffles, and mean objective shortfall for both splits.
- Calibration never changes the level. A changed level marks an existing report stale.
- `Game.shuffles` starts at 0 and increases by one per successful deadlock shuffle in `evaluateTerminal`.
- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass.

## Known limits and parity evidence

- Rule R01 shuffle behavior and shuffle randomness are unverified against a recorded King variant. `meanShuffles` reports project behavior only.
- Rule R02 refill distribution is a configurable project distribution. Calibration reports are not RNG parity evidence.
- Difficulty bands and win-rate targets are provisional product tuning decisions. No automatic acceptance threshold exists.
- The heuristic agent uses static visible-state scoring. It does not search cascades, predict refill randomness, or prove that a level is winnable. A low win rate is a signal for designer review, not proof of impossibility.
- The editor is not connected to the evidence workbench in `src/evidence.ts`. `missingRules` and approved evidence records keep their existing role.
- The editor does not add levels to the campaign list in `src/levels/schema.ts`. Exporting JSON is the persistence boundary for designer review.
- The board size stays 8x8. Variable board sizes require a schema and domain change outside package 05.
