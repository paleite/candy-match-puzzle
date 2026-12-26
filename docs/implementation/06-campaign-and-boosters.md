# Implementation Plan: Campaign rewards and boosters

## Goal

Persist campaign progress with versioned migration from v1 to v2. Record best score and stars from package 04 `AttemptResult`. Award first-completion and star rewards exactly once across replay and migration. Track earned booster inventory. Allow deterministic, validated booster commands in active attempts. Debit inventory only after the domain accepts a booster command. Show storage failures visibly without corrupting in-memory progress.

This plan is cumulative after packages 01 through 05. It preserves package 01 damage contracts, package 02 match-wave state and cleanup, package 03 sequenced presentation and terminal gating, package 04 scoring, `AttemptResult` and score/star UI, and package 05 `shuffles` accounting and editor playtest integration.

## Current state

Current repository facts before packages 01 through 05:

- `src/campaign/progress.ts` stores one JSON value under `candy-match-puzzle:progress:v1`. `ProgressSchema` contains `version: 1`, `completed: string[]` and `rewardPoints: number`. `loadProgress()` returns an empty v1 progress value on any failure. `completeLevel(progress, id)` appends a new level id and adds one reward point only when the id is absent. `saveProgress(progress)` returns `false` on storage failure. Progress has no score, stars, reward ledger or booster inventory.
- `src/campaign/Overworld.tsx` loads progress with `useState(loadProgress)`. `onWin(id)` calls `completeLevel`, updates in-memory state and sets `storageFailed` from `saveProgress`. The overworld renders `Reward points`, sequential unlock buttons and a storage alert.
- `src/GameScreen.tsx` accepts `{ level, onWin, onExit, onNext }`. It sends `SWAP`, `PRESS`, `TICK` and `RESTART` events to `gameMachine`. It has no booster controls.
- `src/machine/game-machine.ts` takes `Level` as machine input. Context contains `resolution`, `selected` and `generation`. `submit()` calls `enqueueCommand()` and `advanceResolution()` at the current queue tick.
- `src/domain/gameplay-rules.ts` defines `hasLegalCommand()`, `completeCommands()`, `evaluateTerminal()` and `gameplayRules`. `evaluateTerminal()` wins before loss, then runs a bounded 100-attempt shuffle of eligible normal candies.
- `src/domain/core.ts` defines `Game` fields `board`, `level`, `jelly`, `frosting`, `chocolate`, `overlay`, `seed`, `nextId`, `moves`, `remaining` and `status`. `src/editor/LevelEditor.tsx` renders `GameScreen` with `level`, `onWin={() => {}}` and `onExit`.
- `package.json` provides `pnpm typecheck`, `pnpm lint` and `pnpm build`.

Assumed cumulative baseline after packages 01 through 05 are applied:

- **Package 01:** `applyDamage(game, effects)` accepts `readonly DamageEffect[]`. A direct hit is `{ cells: readonly number[] }`. `DamageResult` keeps `{ game, removedIds, chocolateRemoved }`. `DamagePresentationEvent` keeps `{ kind: 'damage'; cells; removedIds } | { kind: 'special'; special; anchor; target? }`.
- **Package 02:** `Resolution` has `wave: WaveState`. `src/domain/match-wave.ts` exports `clearWaves()`. Package 02 `evaluateTerminal()` calls `clearWaves()` after `completeCommands()` and before terminal status checks. `resolveMatches()` starts match waves. `command-resolution.ts` and `delayed-effects.ts` manage wave state.
- **Package 03:** `src/domain/presentation.ts` defines `PresentationPayload`, sequenced `PresentationEvent`, `PresentationLog`, `emptyPresentationLog()` and `appendPresentation()`. `Resolution.presentation` is a `PresentationLog`. `emitPresentation(state, ...payloads)` appends sequenced events using `state.queue.tick`. `advanceResolution()` never clears `resolution.presentation`. `game-machine.ts` uses `selectable()` and clears stale selections on `TICK`. `PixiBoard` accepts `{ presentation, attempt, game, moving, selected, onSwap, onPress, onTerminalPresented }`. `GameScreen` gates the victory overlay and final status text on `onTerminalPresented` for the current `generation` and `status`.
- **Package 04:** `src/domain/scoring.ts` exports `StarCount`, `AttemptResult`, `attemptResult()`, `objectiveState()`, `objectivesComplete()`, `objectiveShortfall()`, `finalizeAttempt()` and `scoreDamage()`. `Game` has `score: number` and `result: AttemptResult | null`. `evaluateTerminal()` uses `objectivesComplete(objectiveState(game))` and `finalizeAttempt()` for won, lost and failed outcomes. `GameScreen` accepts `onWin: (result: AttemptResult) => void`, shows score, objective state and stars in the HUD, shows stars, score, thresholds and moves remaining in the victory section, and reports `attemptResult(game)` once per `generation` with a `useRef` guard. `Overworld` accepts `AttemptResult`.
- **Package 05:** `Game` has `shuffles: number` initialized to `0`. A successful deadlock shuffle in `evaluateTerminal()` returns the candidate with `shuffles: game.shuffles + 1`. Exhausted shuffle attempts end with `finalizeAttempt({ ...game, seed }, 'failed')` and keep the existing counter. `src/editor/LevelEditor.tsx` playtest renders `GameScreen` with `level`, `onWin={handleWin}` and `onExit={handleExit}` and passes no booster props.

These cumulative contracts are defined in `docs/implementation/01-mechanical-correctness.md` through `docs/implementation/05-editor-and-calibration.md`. Apply packages 01 through 05 before this plan. This plan does not claim those packages are already implemented in the current repository.

## Target design

### Cross-package contract from package 04

Package 04 owns `src/domain/scoring.ts`. This plan consumes this exact contract:

```ts
export type StarCount = 0 | 1 | 2 | 3
export type AttemptResult = Readonly<{
  levelId: string
  score: number
  stars: StarCount
  movesRemaining: number
}>
export function attemptResult(game: Game): AttemptResult
export function scoreDamage(before: Game, after: Game, removedIds: ReadonlySet<number>): Game
```

`attemptResult(game)` returns `stars` from `1` to `3` when the attempt is won and `0` otherwise. `score` is a nonnegative integer. `levelId` is `game.level.id`. `GameScreen` reports `attemptResult(game)` to `onWin` once per `generation` when `game.status === 'won'`.

### Progress v2

Progress v2 uses the storage key `candy-match-puzzle:progress:v2`. The v1 key `candy-match-puzzle:progress:v1` remains unchanged as migration input.

```ts
type Progress = {
  version: 2
  levels: Record<string, { completed: true; bestScore: number; bestStars: number }>
  rewardPoints: number
  boosters: { hammer: number; shuffle: number; extraMoves: number }
  rewardedCompletions: string[]
  rewardedStars: Record<string, number>
}
```

- `levels[levelId]` stores the best score and best stars for a completed level.
- `rewardedCompletions` records level ids that already received the first-completion reward.
- `rewardedStars[levelId]` records the highest star tier already rewarded. Missing entries mean tier `0`.
- `boosters` stores earned inventory counts. Counts are nonnegative integers.
- `rewardPoints` preserves the v1 currency and value.

`recordAttempt(progress, result)` is a pure function. If `result.stars <= 0`, the function returns `progress` unchanged. If `result.stars > 0`, the function updates `bestScore` and `bestStars` with maxima. It then grants these rewards:

| Event | Reward |
|---|---|
| First completion of a level id | `rewardPoints + 1`, `hammer + 1` |
| Star tier 1 reached for the first time | `shuffle + 1` |
| Star tier 2 reached for the first time | `extraMoves + 1` |
| Star tier 3 reached for the first time | `hammer + 1` |

Star rewards use the highest star count for the level. A replay that reaches the same or a lower star count grants nothing. A replay that reaches a higher star count grants only the newly reached tiers. `recordAttempt()` is idempotent because `rewardedCompletions` and `rewardedStars` both persist.

`loadProgress()` returns `{ progress, storageFailed, migrated }`. When the v2 key is absent and the v1 key parses, `loadProgress()` calls `migrateV1()`. Migration preserves `rewardPoints`. Migration creates `levels[id]` with `completed: true`, `bestScore: 0` and `bestStars: 0` for each unique completed level id. Migration records each id in `rewardedCompletions` and sets `rewardedStars[id] = 0`. Migration removes duplicate completed ids. Migration sets boosters to zero. A migrated level has no v1 star record. Therefore the first v2 result for a migrated level can award star tiers once. The migrated level can never receive the first-completion reward again. Migration keeps the v1 key untouched for rollback.

`saveProgress()` writes only the v2 key. `consumeBooster(progress, booster)` decrements one booster count when the count is positive. The parent calls `consumeBooster()` only after the machine reports an accepted booster command.

### Booster types and command semantics

Booster ids are `'hammer' | 'shuffle' | 'extraMoves'`. These are earned boosters only. No purchase, ad or currency conversion path exists.

```ts
type BoosterCommand =
  | Readonly<{ booster: 'hammer'; target: OccupantReference }>
  | Readonly<{ booster: 'shuffle' }>
  | Readonly<{ booster: 'extraMoves' }>
```

Common validation runs before every booster command:

1. The game status must be `'playing'`. Otherwise reject with `'not-playing'`.
2. `resolution.moving` must be empty and `resolution.queue.pending` must be empty. Otherwise reject with `'busy'`.
3. The attempt-local inventory count for the booster must be greater than zero. Otherwise reject with `'no-inventory'`.

Booster rules:

| Booster | Eligibility and target | Effect |
|---|---|---|
| `hammer` | Requires `target` with an integer `index` inside the board. `game.board[index]` must exist, must equal `target.id` and must not be `armed`. | Applies one package 01 direct damage effect `{ cells: [index] }` through `applyDamage()`. A special candy is removed without activation. Hammer awards package 04 damage score through `scoreDamage()` exactly once. Hammer never costs a move. Hammer records causes, preserves package 02 wave state through the resolution spread, appends its `{ kind: 'damage', cells: [index], removedIds }` presentation payload through `emitPresentation()`, schedules `transport` at the current tick and settles through `advanceResolution()`. |
| `shuffle` | No target. Requires only common validation. | Runs `shuffleEligible(game)`. Exchanges eligible normal candies in place with seeded Fisher-Yates over up to 100 attempts. Eligible candies exclude armed, special, licorice and overlaid cells. Blockers, specials and overlays stay in their cells. If no match-free board with a legal swap exists after 100 attempts, reject with `'unsafe-shuffle'` and keep the original resolution and RNG seed. Shuffle never costs a move. Shuffle does not change package 05 `game.shuffles`, which counts automatic deadlock shuffles only. |
| `extraMoves` | No target. Requires only common validation. | Adds `EXTRA_MOVES` (`3`) to `game.moves`. It consumes no randomness and changes no board cell. Extra moves never cost a move. |

- Rejected booster commands return the original `Resolution` unchanged. They consume no randomness, no moves, no score and no inventory.
- Accepted booster commands return a new `Resolution`. `submitBooster()` returns `{ accepted: true, resolution, reason: null }` or `{ accepted: false, resolution, reason }`.
- Every booster path preserves the existing `Resolution` fields: `game`, `moving`, `queue`, `chocolateCommands`, `cellCauses`, `activeCauses`, `presentation` and `wave`.
- No booster path assigns `presentation: []` or spreads a raw presentation array. Presentation events append only through `emitPresentation()` so package 03 sequence numbers and ticks stay contiguous.
- Hammer and shuffle never spread chocolate. Booster commands do not append an entry to `chocolateCommands`. Chocolate spread remains tied to accepted swaps only.
- Hammer emits its damage payload on the pre-settlement state so the payload gets the current tick and the next sequence number. Settlement events emitted inside `advanceResolution()` follow in sequence order.
- Shuffle and extraMoves change game state directly after validation. Shuffle already guarantees a match-free board with a legal swap. ExtraMoves cannot create a terminal state. Neither needs `advanceResolution()`.
- Manual booster shuffle does not increment `game.shuffles`. Package 05 defines `shuffles` as the automatic deadlock-shuffle counter incremented in `evaluateTerminal()`. Booster shuffle keeps package 05 invariants intact.

### Machine and UI coordination

- `gameMachine` input becomes `{ level: Level; boosters?: BoosterInventory }`. Context stores the attempt-local `boosters`, the latest `boosterReceipt` (`{ sequence, booster }`), and `boosterError`.
- Preserve package 03 `selectable()`, `TICK` selection clearing and terminal `PRESS` rejection in `gameMachine`.
- `USE_BOOSTER` calls `submitBooster(context.resolution, event.command, context.boosters, gameplayRules)`. On rejection, the transition sets only `boosterError`. On acceptance, the transition stores the new resolution, decrements `boosters` with `spendBooster()`, clears `boosterError` and writes a new receipt with sequence `previous + 1`.
- `RESTART` keeps `boosters` and `boosterReceipt` sequence. Spent boosters stay spent across replays in the same `GameScreen` mount. `RESTART` clears `boosterError`, selected state and increments `generation` as package 03 requires.
- `GameScreen` calls `onBoosterUsed(receipt.booster)` once per new receipt sequence. A `useRef` stores the last processed sequence. The parent `Overworld` calls `consumeBooster(progressRef.current, booster)` and persists v2 progress. The machine context and parent progress start from the same `progress.boosters` value. Both decrement once per accepted command.
- `GameScreen` keeps package 03 presentation integration: it passes `resolution.presentation` (`PresentationLog`), `attempt={generation}` and `onTerminalPresented` to `PixiBoard`. It keeps the `presented` marker keyed by `{ attempt, status }`. It keeps `game.status === 'failed'` as immediately presented. It shows `Resolving...` while a won or lost status waits for terminal presentation.
- `GameScreen` keeps package 04 HUD and victory content: score, objective state, stars, star thresholds and `movesRemaining` from `AttemptResult`. Package 04 `onWin(AttemptResult)` stays once per `generation` through the `reported` ref.
- `GameScreen` renders Hammer, Shuffle and +3 Moves buttons. Buttons disable when the game is not playing, when the board is busy or when the attempt-local count is zero. Hammer enters targeting mode. While targeting mode is active, a board tap sends a hammer command for that `OccupantReference` and drag swaps are ignored. Pressing Hammer again cancels targeting mode. Shuffle and +3 Moves send commands immediately.
- `Overworld` keeps a synchronous `progressRef` so callbacks are stable and each accepted receipt or won attempt updates progress once. `commit(next)` updates the ref and React state, then calls `saveProgress(next)`. If saving fails, `storageFailed` becomes `true` and in-memory progress remains at `next`.
- Migration persistence runs in a mount effect when `initial.migrated` is true. The effect calls `saveProgress(initial.progress)` and sets `storageFailed` from the result.

### Decisions and unresolved questions

**Provisional project decisions**

- Reward amounts are `rewardPoints + 1` and `hammer + 1` for first completion, `shuffle + 1` for star tier 1, `extraMoves + 1` for star tier 2 and `hammer + 1` for star tier 3. These are provisional product tuning.
- Booster ids are `hammer`, `shuffle` and `extraMoves`. Booster commands are free actions that do not decrement `game.moves`.
- Hammer applies one package 01 direct damage effect to a settled occupied cell. It follows package 01 damage rules exactly, including overlay and layer handling. Special candies are removed without activation. Hammer awards package 04 damage score through `scoreDamage()`.
- Shuffle is always available when the board is quiescent and the attempt is playing. It is not limited to deadlock states. It uses the same eligible set and bounded attempt count as the automatic deadlock shuffle.
- Booster commands do not trigger chocolate spread.
- Booster shuffle does not increment package 05 `game.shuffles`. That counter reports automatic deadlock shuffles from `evaluateTerminal()`.
- `extraMoves` adds three moves with no cap beyond inventory.
- Migrated v1 completed levels start with `bestStars: 0`, so their first v2 completion can award star tiers once. They never receive the first-completion reward again.
- Malformed v2 storage returns empty progress with `storageFailed: true`. The next successful save replaces the malformed value. Malformed v2 data does not silently fall back to stale v1 data.

**Historical/parity evidence**

- No controlled King observations support booster behavior, reward amounts or pricing. The rule ledger defines no booster rules. These booster behaviors and reward amounts are project decisions, not parity claims.
- Existing auto-shuffle eligibility and the 100-attempt bound come from earlier project mechanics. Shuffle target selection uses seeded Mulberry32 from `src/domain/random.ts`. Exact distribution parity with King is not claimed. Package 05 `shuffles` accounting is project behavior and does not claim King parity (rule `R01`).
- Package 04 point values and star thresholds are provisional project decisions. Package 06 adds no score values.
- No unresolved choice blocks implementation. The cross-package `AttemptResult` contract is resolved by package 04 as listed above.

## File map

| Action | Path | Symbols | Purpose |
|---|---|---|---|
| Create | `src/domain/shuffle.ts` | `hasLegalCommand`, `shuffleEligible`, `ShuffleResult` | Shared bounded eligible shuffle and legal-command check. Cumulative with packages 01 through 05. |
| Modify | `src/domain/gameplay-rules.ts` | `gameplayRules`, `evaluateTerminal`, re-exported `hasLegalCommand` | Keep package 02 `clearWaves()`, package 04 objective and `finalizeAttempt()` accounting, and package 05 `shuffles + 1`. Replace inline shuffle with `shuffleEligible()`. |
| Create | `src/domain/boosters.ts` | `BOOSTER_IDS`, `BoosterId`, `BoosterInventory`, `emptyBoosterInventory`, `EXTRA_MOVES`, `BoosterCommand`, `BoosterRejection`, `BoosterSubmission`, `validateBooster`, `spendBooster`, `submitBooster` | Booster command contract, validation, inventory spend and domain execution using package 01 damage, package 03 `emitPresentation()` and package 04 `scoreDamage()`. |
| Modify | `src/campaign/progress.ts` | `Progress`, `ProgressLoad`, `migrateV1`, `loadProgress`, `recordAttempt`, `consumeBooster`, `saveProgress` | Versioned v2 schema, v1 migration, idempotent rewards and booster inventory persistence. |
| Modify | `src/machine/game-machine.ts` | `gameMachine`, `GameMachineInput`, `selectable` | Preserve package 03 selection and terminal input authority. Add booster event, attempt-local inventory, receipts and rejection state. |
| Modify | `src/GameScreen.tsx` | `GameScreen` | Preserve package 03 `PresentationLog` and terminal gating, package 04 score/star UI and `onWin(AttemptResult)`, and package 05 editor playtest compatibility. Add booster controls and receipt forwarding. |
| Modify | `src/campaign/Overworld.tsx` | `Overworld` | Accept package 04 `AttemptResult`, load migration result, record attempts, persist booster debits and show booster inventory. |

## Dependencies

- Packages 01 through 05 must be applied first. This plan consumes these cumulative contracts:
  - Package 01: `applyDamage(game, [{ cells }])`, `DamageResult`, `DamagePresentationEvent`.
  - Package 02: `Resolution.wave`, `clearWaves()`, `resolveMatches()` wave handling. Booster code preserves `wave` by spreading the existing `Resolution` and never constructs a resolution without wave state.
  - Package 03: `Resolution.presentation` as `PresentationLog`, `emitPresentation()`, `PresentationPayload`, `PixiBoard` props `{ presentation, attempt, game, moving, selected, onSwap, onPress, onTerminalPresented }`, `selectable()` and terminal gating in `GameScreen`.
  - Package 04: `src/domain/scoring.ts` exports `StarCount`, `AttemptResult`, `attemptResult()`, `objectiveState()`, `objectivesComplete()`, `objectiveShortfall()`, `finalizeAttempt()` and `scoreDamage()`. `Game` has `score` and `result`. `GameScreen` HUD and victory score/star UI and `onWin(AttemptResult)`.
  - Package 05: `Game.shuffles`, `evaluateTerminal()` deadlock shuffle `shuffles + 1`, and `src/editor/LevelEditor.tsx` playtest `GameScreen` usage with no booster props.
- `src/domain/boosters.ts` depends on `src/domain/damage.ts` (`applyDamage`), `src/domain/causality.ts` (`recordDamage`), `src/domain/event-queue.ts` (`schedule`), `src/domain/resolution.ts` (`advanceResolution`, `emitPresentation`, `Resolution`, `ResolutionRules`), `src/domain/scoring.ts` (`scoreDamage`), `src/domain/interaction.ts` (`OccupantReference`) and `src/domain/shuffle.ts` (`shuffleEligible`).
- `src/domain/shuffle.ts` depends on `src/domain/core.ts` (`Game`), `src/domain/interaction.ts` (`validateCommand`), `src/domain/random.ts` (`nextRandom`) and `src/domain/specials.ts` (`groups`).
- `src/domain/gameplay-rules.ts` depends on `src/domain/match-wave.ts` (`clearWaves`), `src/domain/scoring.ts` (`finalizeAttempt`, `objectiveState`, `objectivesComplete`), `src/domain/shuffle.ts` (`hasLegalCommand`, `shuffleEligible`), `src/domain/command-resolution.ts`, `src/domain/delayed-effects.ts`, `src/domain/match-resolution.ts`, `src/domain/random.ts`, `src/domain/resolution.ts` and `src/domain/spawn.ts`.
- `src/campaign/progress.ts` depends on `src/domain/boosters.ts` (`BoosterId`, `BoosterInventory`, `emptyBoosterInventory`) and `src/domain/scoring.ts` (`AttemptResult`).
- `src/machine/game-machine.ts` depends on `src/domain/boosters.ts`, `src/domain/gameplay-rules.ts`, `src/domain/resolution.ts`, `src/domain/interaction.ts`, `src/domain/core.ts` and `src/levels/schema.ts`.
- `src/GameScreen.tsx` depends on `src/domain/scoring.ts` (`attemptResult`, `objectiveState`, `AttemptResult`), `src/domain/boosters.ts`, `src/domain/core.ts` (`Game`), `src/machine/game-machine.ts` and `src/PixiBoard.tsx`.
- `src/campaign/Overworld.tsx` depends on `src/GameScreen.tsx`, `src/domain/boosters.ts`, `src/domain/scoring.ts` and `src/campaign/progress.ts`.
- No other source file consumes `completeLevel`, `loadProgress`, `saveProgress` or the v1 `Progress` type. `src/editor/LevelEditor.tsx` needs no change because new `GameScreen` props are optional.
- Package 07 and package 08 do not change this plan. Package 08 calls package 03 `suspendActivePresentation()` and `resumeActivePresentation()`. This plan does not edit `PixiBoard.tsx`, `src/presentation/driver.ts` or playback state.

## Implementation steps

### 1. Extract bounded shuffle and legal-command helpers while preserving packages 02, 04 and 05

**Files**

- Create: `src/domain/shuffle.ts`
- Modify: `src/domain/gameplay-rules.ts`

**Changes**

- Create `src/domain/shuffle.ts` with `hasLegalCommand()` moved from `src/domain/gameplay-rules.ts` and `shuffleEligible()` extracted from `evaluateTerminal()`.
- Keep the existing algorithm from `evaluateTerminal()` after packages 04 and 05: eligible normal candies, Fisher-Yates with `nextRandom()`, up to 100 attempts, accept only a board with no matches and a legal command.
- `shuffleEligible()` returns `{ game: null, seed }` after the final failed attempt. The seed is the post-attempt seed. Callers decide whether to commit it.
- In `src/domain/gameplay-rules.ts`, preserve package 02 `clearWaves()` after `completeCommands()` and before status checks.
- Preserve package 04 `objectivesComplete(objectiveState(game))`, `finalizeAttempt(game, 'won')`, `finalizeAttempt(game, 'lost')` and `finalizeAttempt({ ...game, seed }, 'failed')`.
- Preserve package 05 `shuffles: game.shuffles + 1` on the accepted deadlock shuffle candidate. Failed shuffle attempts keep the existing `shuffles` value through the `...game` spread.
- Remove the now-unused `validateCommand`, `nextRandom` in shuffle search and `groups` imports from `src/domain/gameplay-rules.ts`. Keep `nextRandom` because `completeCommands()` still uses it.
- Re-export `hasLegalCommand` from `src/domain/gameplay-rules.ts` so `src/domain/core.ts` keeps its current import.

**Code shape**

`src/domain/shuffle.ts`:

```ts
import type { Game } from './core'
import { validateCommand } from './interaction'
import { nextRandom } from './random'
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

export type ShuffleResult = Readonly<{ game: Game | null; seed: number }>

/** Bounded Fisher-Yates over eligible normal candies. Preserves blockers, specials and overlays. */
export function shuffleEligible(game: Game, attempts = 100): ShuffleResult {
  const eligible = game.board.flatMap((occupant, index) => occupant && !occupant.armed && !occupant.special && !occupant.licorice && !game.overlay[index] ? [index] : [])
  let seed = game.seed
  for (let attempt = 0; attempt < attempts; attempt++) {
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
    if (!groups(board, 8).length && hasLegalCommand(candidate)) return { game: candidate, seed }
  }
  return { game: null, seed }
}
```

`src/domain/gameplay-rules.ts` (cumulative complete file):

```ts
import { acceptCommand } from './command-resolution'
import type { Game } from './core'
import { resolveWrappedEffect } from './delayed-effects'
import { clearWaves } from './match-wave'
import { resolveMatches } from './match-resolution'
import { nextRandom } from './random'
import type { Resolution, ResolutionRules } from './resolution'
import { finalizeAttempt, objectiveState, objectivesComplete } from './scoring'
import { hasLegalCommand, shuffleEligible } from './shuffle'
import { spawnDispensers } from './spawn'

export { hasLegalCommand }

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
  const shuffled = shuffleEligible(game)
  if (shuffled.game) return { ...state, game: { ...shuffled.game, shuffles: game.shuffles + 1 } }
  return { ...state, game: finalizeAttempt({ ...game, seed: shuffled.seed }, 'failed') }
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

- `pnpm typecheck` passes.
- `pnpm lint` passes.
- Manual check: a quiescent deadlocked board still auto-shuffles on `TICK`, increments `game.shuffles` by one, clears waves at terminal evaluation, and reports `failed` with an unchanged `shuffles` count when 100 attempts fail.
- Manual check: winning with a final cascade still finalizes as `won` before loss and stores `Game.result`.

### 2. Create the booster domain module using package 01 damage, package 03 presentation and package 04 scoring

**Files**

- Create: `src/domain/boosters.ts`

**Changes**

- Add booster id, inventory, command and rejection types.
- Add `validateBooster()` for state, quiescence and hammer target validation.
- Add `spendBooster()` for attempt-local inventory decrement.
- Add `submitBooster()` that checks inventory, validates the command, applies the accepted effect and returns a typed submission result.
- `submitBooster()` returns the original resolution for every rejection. Rejected hammer, shuffle and extraMoves calls consume no randomness, no moves, no score and no inventory.
- `submitBooster()` handles hammer by:
  - applying one package 01 direct damage effect `{ cells: [index] }` with `applyDamage()`
  - awarding package 04 damage score with `scoreDamage(resolution.game, damage.game, damage.removedIds)`
  - recording causes with `recordDamage()`
  - building the next resolution by spreading `resolution` so package 02 `wave` and package 03 `presentation` stay intact
  - scheduling `transport` at the current tick
  - appending the hammer damage payload through `emitPresentation()`
  - settling through `advanceResolution()`
- `submitBooster()` handles shuffle through `shuffleEligible()`. If shuffle returns `game: null`, return `'unsafe-shuffle'` with the original resolution. On success, return `{ ...resolution, game: shuffled.game }` without touching `presentation` or `game.shuffles`.
- `submitBooster()` handles extraMoves by returning `{ ...resolution, game: { ...resolution.game, moves: resolution.game.moves + EXTRA_MOVES } }` with no random draw and no presentation change.

**Code shape**

`src/domain/boosters.ts`:

```ts
import { recordDamage } from './causality'
import { applyDamage } from './damage'
import { schedule } from './event-queue'
import type { OccupantReference } from './interaction'
import { advanceResolution, emitPresentation, type Resolution, type ResolutionRules } from './resolution'
import { scoreDamage } from './scoring'
import { shuffleEligible } from './shuffle'

export const BOOSTER_IDS = ['hammer', 'shuffle', 'extraMoves'] as const
export type BoosterId = typeof BOOSTER_IDS[number]
export type BoosterInventory = Readonly<Record<BoosterId, number>>
export const emptyBoosterInventory: BoosterInventory = { hammer: 0, shuffle: 0, extraMoves: 0 }
export const EXTRA_MOVES = 3

export type BoosterCommand =
  | Readonly<{ booster: 'hammer'; target: OccupantReference }>
  | Readonly<{ booster: 'shuffle' }>
  | Readonly<{ booster: 'extraMoves' }>

export type BoosterRejection = 'no-inventory' | 'not-playing' | 'busy' | 'invalid-target' | 'unsafe-shuffle'

export type BoosterSubmission =
  | Readonly<{ accepted: true; resolution: Resolution; reason: null }>
  | Readonly<{ accepted: false; resolution: Resolution; reason: BoosterRejection }>

export function validateBooster(resolution: Resolution, command: BoosterCommand): BoosterRejection | null {
  if (resolution.game.status !== 'playing') return 'not-playing'
  if (resolution.moving.size > 0 || resolution.queue.pending.length > 0) return 'busy'
  if (command.booster === 'hammer') {
    const { index, id } = command.target
    if (!Number.isInteger(index) || index < 0 || index >= resolution.game.board.length) return 'invalid-target'
    const occupant = resolution.game.board[index]
    if (!occupant || occupant.armed || occupant.id !== id) return 'invalid-target'
  }
  return null
}

export function spendBooster(inventory: BoosterInventory, booster: BoosterId): BoosterInventory {
  switch (booster) {
    case 'hammer': return { ...inventory, hammer: Math.max(0, inventory.hammer - 1) }
    case 'shuffle': return { ...inventory, shuffle: Math.max(0, inventory.shuffle - 1) }
    case 'extraMoves': return { ...inventory, extraMoves: Math.max(0, inventory.extraMoves - 1) }
  }
}

export function submitBooster(resolution: Resolution, command: BoosterCommand, inventory: BoosterInventory, rules: ResolutionRules): BoosterSubmission {
  if (inventory[command.booster] <= 0) return { accepted: false, resolution, reason: 'no-inventory' }
  const rejection = validateBooster(resolution, command)
  if (rejection) return { accepted: false, resolution, reason: rejection }
  switch (command.booster) {
    case 'extraMoves':
      return { accepted: true, resolution: { ...resolution, game: { ...resolution.game, moves: resolution.game.moves + EXTRA_MOVES } }, reason: null }
    case 'shuffle': {
      const shuffled = shuffleEligible(resolution.game)
      if (!shuffled.game) return { accepted: false, resolution, reason: 'unsafe-shuffle' }
      return { accepted: true, resolution: { ...resolution, game: shuffled.game }, reason: null }
    }
    case 'hammer': {
      const index = command.target.index
      const damage = applyDamage(resolution.game, [{ cells: [index] }])
      const scored = scoreDamage(resolution.game, damage.game, damage.removedIds)
      const causes = [resolution.chocolateCommands.length]
      const recorded = recordDamage(resolution, scored, causes)
      const moving = new Set([...resolution.moving].filter(id => !damage.removedIds.has(id)))
      const hammered = emitPresentation(
        {
          ...recorded,
          activeCauses: causes,
          moving,
          queue: schedule(resolution.queue, resolution.queue.tick, 'transport', { kind: 'transport' }),
        },
        { kind: 'damage', cells: [index], removedIds: [...damage.removedIds] },
      )
      return { accepted: true, resolution: advanceResolution(hammered, hammered.queue.tick, rules), reason: null }
    }
  }
}
```

**Validation**

- `pnpm typecheck` passes.
- `pnpm lint` passes.
- Manual check: a rejected hammer command on a stale id, armed candy, empty cell, busy board, ended level or zero inventory returns the identical `resolution` object and does not change `game.seed`, `game.moves`, `game.score` or `game.board`.
- Manual check: an accepted hammer emits one damage event into the cumulative `PresentationLog` at the current tick with the next sequence number. Settlement events that follow have contiguous sequence numbers.
- Manual check: an accepted hammer that removes a target-colour candy adds the package 04 candy removal score once. Hammer removal of a special does not activate the special and does not add activation score.
- Manual check: booster shuffle leaves `game.shuffles` unchanged.

### 3. Implement progress v2 schema, migration and idempotent rewards

**Files**

- Modify: `src/campaign/progress.ts`

**Changes**

- Replace the v1 persisted schema with the v2 schema under `candy-match-puzzle:progress:v2`.
- Keep `candy-match-puzzle:progress:v1` as migration input.
- Add `ProgressLoad`, `migrateV1()`, `recordAttempt()` and `consumeBooster()`.
- Remove `completeLevel()` because `Overworld` replaces it with `recordAttempt()`.
- Make `loadProgress()` return storage failure and migration flags. A corrupt v2 value returns initial v2 progress with `storageFailed: true`. A missing v2 value reads v1 and migrates on parse success.
- Make `recordAttempt()` grant first-completion and star-tier rewards through the `rewardedCompletions` and `rewardedStars` ledgers.
- Make `saveProgress()` write only the v2 key and return `false` on storage failure.

**Code shape**

`src/campaign/progress.ts`:

```ts
import { z } from 'zod'

import { type BoosterId, type BoosterInventory, emptyBoosterInventory } from '../domain/boosters'
import type { AttemptResult } from '../domain/scoring'

const v2Key = 'candy-match-puzzle:progress:v2'
const v1Key = 'candy-match-puzzle:progress:v1'

const BoosterCountSchema = z.number().int().nonnegative()
const BoosterInventorySchema = z.object({
  hammer: BoosterCountSchema,
  shuffle: BoosterCountSchema,
  extraMoves: BoosterCountSchema,
}).strict()

const LevelProgressSchema = z.object({
  completed: z.literal(true),
  bestScore: z.number().int().nonnegative(),
  bestStars: z.number().int().min(0).max(3),
}).strict()

const ProgressSchema = z.object({
  version: z.literal(2),
  levels: z.record(z.string(), LevelProgressSchema),
  rewardPoints: z.number().int().nonnegative(),
  boosters: BoosterInventorySchema,
  rewardedCompletions: z.array(z.string()),
  rewardedStars: z.record(z.string(), z.number().int().min(0).max(3)),
}).strict()

export type Progress = z.infer<typeof ProgressSchema>

const ProgressV1Schema = z.object({
  version: z.literal(1),
  completed: z.array(z.string()),
  rewardPoints: z.number().int().nonnegative(),
}).strict()

export type ProgressLoad = Readonly<{ progress: Progress; storageFailed: boolean; migrated: boolean }>

type Reward = Readonly<{ rewardPoints: number; boosters: BoosterInventory }>

const FIRST_COMPLETION_REWARD: Reward = { rewardPoints: 1, boosters: { hammer: 1, shuffle: 0, extraMoves: 0 } }
const STAR_REWARDS: Readonly<Record<1 | 2 | 3, Reward>> = {
  1: { rewardPoints: 0, boosters: { hammer: 0, shuffle: 1, extraMoves: 0 } },
  2: { rewardPoints: 0, boosters: { hammer: 0, shuffle: 0, extraMoves: 1 } },
  3: { rewardPoints: 0, boosters: { hammer: 1, shuffle: 0, extraMoves: 0 } },
}

function initialProgress(): Progress {
  return { version: 2, levels: {}, rewardPoints: 0, boosters: { ...emptyBoosterInventory }, rewardedCompletions: [], rewardedStars: {} }
}

function addInventory(current: BoosterInventory, reward: BoosterInventory): BoosterInventory {
  return {
    hammer: current.hammer + reward.hammer,
    shuffle: current.shuffle + reward.shuffle,
    extraMoves: current.extraMoves + reward.extraMoves,
  }
}

function addReward(progress: Progress, reward: Reward): Progress {
  return { ...progress, rewardPoints: progress.rewardPoints + reward.rewardPoints, boosters: addInventory(progress.boosters, reward.boosters) }
}

export function migrateV1(progress: z.infer<typeof ProgressV1Schema>): Progress {
  const completed = [...new Set(progress.completed)]
  const levels: Progress['levels'] = {}
  const rewardedStars: Progress['rewardedStars'] = {}
  for (const id of completed) {
    levels[id] = { completed: true, bestScore: 0, bestStars: 0 }
    rewardedStars[id] = 0
  }
  return {
    version: 2,
    levels,
    rewardPoints: progress.rewardPoints,
    boosters: { ...emptyBoosterInventory },
    rewardedCompletions: completed,
    rewardedStars,
  }
}

export function loadProgress(): ProgressLoad {
  try {
    const rawV2 = localStorage.getItem(v2Key)
    if (rawV2 !== null) {
      const parsedV2 = ProgressSchema.safeParse(JSON.parse(rawV2))
      if (parsedV2.success) return { progress: parsedV2.data, storageFailed: false, migrated: false }
      return { progress: initialProgress(), storageFailed: true, migrated: false }
    }
    const rawV1 = localStorage.getItem(v1Key)
    if (rawV1 !== null) {
      const parsedV1 = ProgressV1Schema.safeParse(JSON.parse(rawV1))
      if (parsedV1.success) return { progress: migrateV1(parsedV1.data), storageFailed: false, migrated: true }
      return { progress: initialProgress(), storageFailed: true, migrated: false }
    }
  } catch {
    return { progress: initialProgress(), storageFailed: true, migrated: false }
  }
  return { progress: initialProgress(), storageFailed: false, migrated: false }
}

export function recordAttempt(progress: Progress, result: AttemptResult): Progress {
  if (result.stars <= 0 || !Number.isInteger(result.score) || result.score < 0) return progress
  const previous = progress.levels[result.levelId]
  const bestScore = Math.max(previous?.bestScore ?? 0, result.score)
  const bestStars = Math.max(previous?.bestStars ?? 0, result.stars)
  let next: Progress = {
    ...progress,
    levels: { ...progress.levels, [result.levelId]: { completed: true, bestScore, bestStars } },
  }
  if (!next.rewardedCompletions.includes(result.levelId)) {
    next = { ...addReward(next, FIRST_COMPLETION_REWARD), rewardedCompletions: [...next.rewardedCompletions, result.levelId] }
  }
  const rewardedStars = next.rewardedStars[result.levelId] ?? 0
  for (const tier of [1, 2, 3] as const) {
    if (tier > rewardedStars && tier <= bestStars) next = addReward(next, STAR_REWARDS[tier])
  }
  if (bestStars > rewardedStars) {
    next = { ...next, rewardedStars: { ...next.rewardedStars, [result.levelId]: bestStars } }
  }
  return next
}

export function consumeBooster(progress: Progress, booster: BoosterId): Progress {
  if (progress.boosters[booster] <= 0) return progress
  switch (booster) {
    case 'hammer': return { ...progress, boosters: { ...progress.boosters, hammer: progress.boosters.hammer - 1 } }
    case 'shuffle': return { ...progress, boosters: { ...progress.boosters, shuffle: progress.boosters.shuffle - 1 } }
    case 'extraMoves': return { ...progress, boosters: { ...progress.boosters, extraMoves: progress.boosters.extraMoves - 1 } }
  }
}

export function saveProgress(progress: Progress): boolean {
  try {
    localStorage.setItem(v2Key, JSON.stringify(progress))
    return true
  } catch {
    return false
  }
}
```

**Validation**

- `pnpm typecheck` passes.
- `pnpm lint` passes.
- Manual check: with a v1 storage value `{"version":1,"completed":["level-1","level-2"],"rewardPoints":2}`, loading shows completed levels 1 and 2, reward points 2, zero boosters and migrates to v2.
- Manual check: replaying level 1 with three stars adds `shuffle`, `extraMoves` and `hammer` once. Replaying again adds nothing. Replaying with one star after three stars adds nothing.

### 4. Add booster commands and attempt-local inventory to the cumulative game machine

**Files**

- Modify: `src/machine/game-machine.ts`

**Changes**

- Change machine input type from `Level` to `GameMachineInput` with `{ level, boosters? }`.
- Preserve package 03 `selectable()` validation, terminal `PRESS` rejection, stale selection clearing, special tap submission and toggle-off behavior.
- Preserve `submit()` and immediate `SWAP` processing at `resolution.queue.tick`.
- Add `boosters`, `boosterReceipt` and `boosterError` to context.
- Add `USE_BOOSTER` event handling through `submitBooster()`.
- Decrement attempt-local inventory with `spendBooster()` only on accepted submissions.
- Increment `boosterReceipt.sequence` only on accepted submissions.
- Keep inventory and receipt sequence across `RESTART`. Keep package 03 `selected: null` and `generation + 1`. Clear `boosterError` on `RESTART`, `SWAP`, accepted `PRESS` commands and accepted booster commands.

**Code shape**

`src/machine/game-machine.ts` (cumulative complete file):

```ts
import { assign, setup } from 'xstate'

import {
  type BoosterCommand,
  type BoosterId,
  type BoosterInventory,
  emptyBoosterInventory,
  type BoosterRejection,
  spendBooster,
  submitBooster,
} from '../domain/boosters'
import { createGame } from '../domain/core'
import { gameplayRules } from '../domain/gameplay-rules'
import type { OccupantReference, SwapCommand } from '../domain/interaction'
import { advanceResolution, createResolution, enqueueCommand, type Resolution } from '../domain/resolution'
import type { Level } from '../levels/schema'

export type GameMachineInput = Readonly<{ level: Level; boosters?: BoosterInventory }>
type BoosterReceipt = Readonly<{ sequence: number; booster: BoosterId }>
type Context = {
  resolution: Resolution
  selected: OccupantReference | null
  generation: number
  boosters: BoosterInventory
  boosterReceipt: BoosterReceipt | null
  boosterError: BoosterRejection | null
}
type Event =
  | { type: 'SWAP'; command: SwapCommand }
  | { type: 'PRESS'; reference: OccupantReference }
  | { type: 'USE_BOOSTER'; command: BoosterCommand }
  | { type: 'TICK' }
  | { type: 'RESTART'; seed: number }

function submit(resolution: Resolution, command: SwapCommand): Resolution {
  return advanceResolution(enqueueCommand(resolution, command), resolution.queue.tick, gameplayRules)
}

function selectable(resolution: Resolution, reference: OccupantReference): boolean {
  const occupant = resolution.game.board[reference.index]
  return resolution.game.status === 'playing' && !!occupant && !occupant.armed && occupant.id === reference.id && !resolution.moving.has(reference.id) && !resolution.game.overlay[reference.index]
}

export const gameMachine = setup({ types: { context: {} as Context, events: {} as Event, input: {} as GameMachineInput } }).createMachine({
  context: ({ input }) => ({
    resolution: createResolution(createGame(Date.now(), input.level)),
    selected: null,
    generation: 0,
    boosters: input.boosters ?? emptyBoosterInventory,
    boosterReceipt: null,
    boosterError: null,
  }),
  on: {
    RESTART: {
      actions: assign(({ context, event }) => ({
        resolution: createResolution(createGame(event.seed, context.resolution.game.level)),
        selected: null,
        generation: context.generation + 1,
        boosterError: null,
      })),
    },
    TICK: {
      actions: assign(({ context }) => {
        const resolution = advanceResolution(context.resolution, context.resolution.queue.tick + 1, gameplayRules)
        const selected = context.selected && selectable(resolution, context.selected) ? context.selected : null
        return { resolution, selected }
      }),
    },
    SWAP: {
      actions: assign(({ context, event }) => ({
        resolution: submit(context.resolution, event.command),
        selected: null,
        boosterError: null,
      })),
    },
    PRESS: {
      actions: assign(({ context, event }) => {
        const { resolution, selected } = context
        const reference = event.reference
        const occupant = resolution.game.board[reference.index]
        if (!selectable(resolution, reference) || !occupant) return {}
        const active = selected && selectable(resolution, selected) ? selected : null
        if (!active) {
          if (occupant.special) return { resolution: submit(resolution, { first: reference, second: reference }), selected: null, boosterError: null }
          return { selected: reference }
        }
        if (active.id === reference.id) return { selected: null }
        return { resolution: submit(resolution, { first: active, second: reference }), selected: null, boosterError: null }
      }),
    },
    USE_BOOSTER: {
      actions: assign(({ context, event }) => {
        const submission = submitBooster(context.resolution, event.command, context.boosters, gameplayRules)
        if (!submission.accepted) return { boosterError: submission.reason }
        return {
          resolution: submission.resolution,
          selected: null,
          boosters: spendBooster(context.boosters, event.command.booster),
          boosterError: null,
          boosterReceipt: {
            sequence: (context.boosterReceipt?.sequence ?? 0) + 1,
            booster: event.command.booster,
          },
        }
      }),
    },
  },
})
```

**Validation**

- `pnpm typecheck` passes.
- `pnpm lint` passes.
- Manual check: sending `USE_BOOSTER` with zero inventory leaves `resolution`, `boosters` and `boosterReceipt` unchanged and sets `boosterError` to `'no-inventory'`.
- Manual check: sending an accepted hammer decrements only `hammer` and increments `boosterReceipt.sequence`.
- Manual check: `PRESS` on a won or lost attempt is rejected by `selectable()`. A stale `selected` reference clears on `TICK`.

### 5. Add booster controls to `GameScreen` while preserving package 03 presentation and package 04 score and star UI

**Files**

- Modify: `src/GameScreen.tsx`

**Changes**

- Keep package 03 `PixiBoard` props: `presentation={resolution.presentation}` (`PresentationLog`), `attempt={generation}`, `game`, `moving`, `selected`, `onSwap`, `onPress` and `onTerminalPresented`.
- Keep package 03 `presented` marker keyed by `{ attempt, status }`, `terminalPresented` and the `Resolving...` status while a won or lost attempt waits for terminal presentation.
- Keep package 03 victory overlay gating through `terminalPresented && game.status === 'won'`.
- Keep package 04 `onWin: (result: AttemptResult) => void` with the `reported` ref guard once per `generation`.
- Keep package 04 HUD fields: score, moves, objective state target remaining, jelly remaining, frosting remaining and stars.
- Keep package 04 victory fields: stars, score, star thresholds and `movesRemaining`.
- Add optional `boosters` and `onBoosterUsed` props. Default `boosters` to `emptyBoosterInventory` so `src/editor/LevelEditor.tsx` keeps compiling with zero boosters.
- Pass `{ level, boosters }` as `useMachine` input.
- Add a receipt effect that calls `onBoosterUsed(booster)` once per new receipt sequence.
- Add booster buttons for `BOOSTER_IDS`. Disable them when the game is not playing, the board is busy or the attempt-local count is zero.
- Hammer enters and cancels targeting mode. During targeting mode, a board press sends a hammer command for the pressed reference. Drag swaps are ignored during targeting mode.
- Shuffle and +3 Moves send `USE_BOOSTER` immediately.
- Show `boosterError` with a concrete user message.
- Clear targeting mode on restart.

**Code shape**

`src/GameScreen.tsx` (cumulative complete file):

```tsx
import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useRef, useState } from 'react'

import {
  BOOSTER_IDS,
  type BoosterId,
  type BoosterInventory,
  type BoosterRejection,
  emptyBoosterInventory,
} from './domain/boosters'
import type { Game } from './domain/core'
import { attemptResult, objectiveState, type AttemptResult } from './domain/scoring'
import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

const boosterLabels: Record<BoosterId, string> = { hammer: 'Hammer', shuffle: 'Shuffle', extraMoves: '+3 Moves' }
const rejectionMessages: Record<BoosterRejection, string> = {
  'no-inventory': 'No booster remaining.',
  'not-playing': 'Boosters are unavailable after the level ends.',
  busy: 'Wait for the board to settle.',
  'invalid-target': 'Choose a settled candy to remove.',
  'unsafe-shuffle': 'The board could not be shuffled safely. No booster was used.',
}

export function GameScreen({ level, onWin, onExit, onNext, boosters = emptyBoosterInventory, onBoosterUsed }: {
  level: Level
  onWin: (result: AttemptResult) => void
  onExit: () => void
  onNext?: () => void
  boosters?: BoosterInventory
  onBoosterUsed?: (booster: BoosterId) => void
}) {
  const [snapshot, send] = useMachine(gameMachine, { input: { level, boosters } })
  const { resolution, selected, generation, boosterReceipt, boosterError } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const objectives = objectiveState(game)
  const result = attemptResult(game)
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const [targeting, setTargeting] = useState<BoosterId | null>(null)
  const reported = useRef<number | null>(null)
  const lastReceipt = useRef(0)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)

  useEffect(() => {
    if (!boosterReceipt || boosterReceipt.sequence <= lastReceipt.current) return
    lastReceipt.current = boosterReceipt.sequence
    onBoosterUsed?.(boosterReceipt.booster)
  }, [boosterReceipt, onBoosterUsed])

  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, 140)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])

  useEffect(() => {
    if (game.status !== 'won' || reported.current === generation) return
    reported.current = generation
    onWin(attemptResult(game))
  }, [game, generation, onWin])

  const canUseBooster = game.status === 'playing' && !busy
  const toggleHammer = () => {
    if (!canUseBooster || snapshot.context.boosters.hammer <= 0) return
    setTargeting(current => current === 'hammer' ? null : 'hammer')
  }
  const useImmediateBooster = (booster: 'shuffle' | 'extraMoves') => {
    setTargeting(null)
    send({ type: 'USE_BOOSTER', command: { booster } })
  }
  const restart = () => {
    setTargeting(null)
    send({ type: 'RESTART', seed: Date.now() })
  }
  const status = game.status === 'playing'
    ? targeting === 'hammer'
      ? 'Select a settled candy to remove. Press Hammer again to cancel.'
      : 'Select adjacent settled candies to swap.'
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
    <div className="boosters" role="group" aria-label="Boosters">
      {BOOSTER_IDS.map(booster => <button key={booster} disabled={!canUseBooster || snapshot.context.boosters[booster] <= 0 || (targeting !== null && booster !== 'hammer')} aria-pressed={booster === 'hammer' ? targeting === 'hammer' : undefined} onClick={() => booster === 'hammer' ? toggleHammer() : useImmediateBooster(booster)}>{boosterLabels[booster]} ({snapshot.context.boosters[booster]})</button>)}
    </div>
    {boosterError && <p role="alert">{rejectionMessages[boosterError]}</p>}
    <div className="board-shell">
      <PixiBoard presentation={resolution.presentation} attempt={generation} game={game} moving={moving} selected={game.status === 'playing' && !targeting ? selected : null} onSwap={command => { if (!targeting) send({ type: 'SWAP', command }) }} onPress={reference => { if (targeting === 'hammer') { setTargeting(null); send({ type: 'USE_BOOSTER', command: { booster: 'hammer', target: reference } }) } else if (!targeting) send({ type: 'PRESS', reference }) }} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status"><h2>Level complete!</h2><p>All objectives completed</p><p>Stars: {result.stars} of 3</p><p>Score: {result.score}</p><p>2 stars: {level.starThresholds[0]} score, 3 stars: {level.starThresholds[1]} score</p><strong>{result.movesRemaining} moves remaining</strong>{onNext && <button className="next-level" onClick={onNext}>Next level</button>}<div><button onClick={restart}>Replay</button> <button onClick={onExit}>Campaign</button></div></section>}
    </div>
    <p role="status">{status}</p>
    <button onClick={restart}>Restart</button><p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
```

**Validation**

- `pnpm typecheck` passes.
- `pnpm lint` passes.
- Manual check: in playtest mode (`?editor`, preview) all booster buttons show zero and are disabled.
- Manual check: pressing Restart while targeting hammer cancels targeting mode.
- Manual check: using Hammer then tapping a settling board is rejected with `Wait for the board to settle.` and does not spend inventory.
- Manual check: winning after any booster use still waits for terminal presentation before showing the victory overlay, shows package 04 stars, score, thresholds and moves remaining, and reports `onWin` once for that attempt generation.
- Manual check: the HUD still shows package 04 score and star values, and the victory overlay still contains the package 04 star, score, threshold and moves remaining fields.

### 6. Update `Overworld` for v2 progress, rewards and booster inventory while preserving package 04 `AttemptResult`

**Files**

- Modify: `src/campaign/Overworld.tsx`

**Changes**

- Store the full `loadProgress()` result once with a lazy state initializer.
- Persist migrated v1 progress in a mount effect when `initial.migrated` is true.
- Keep a `progressRef` as the synchronous source for callbacks. `commit(next)` updates the ref, updates React state and sets `storageFailed` from `saveProgress(next)`.
- Replace package 04 `completeLevel(progress, result.levelId)` with `recordAttempt(progressRef.current, result)` in `onWin`.
- Add `onBoosterUsed` with `consumeBooster(progressRef.current, booster)`.
- Pass `boosters={progress.boosters}` and `onBoosterUsed={onBoosterUsed}` to `GameScreen`.
- Show booster inventory counts in the overworld.
- Read completed state from `progress.levels[id]?.completed`. Show best score and best stars from the same entry.
- Show the storage alert when `storageFailed` is true. Keep in-memory progress when saving fails.

**Code shape**

`src/campaign/Overworld.tsx` (cumulative complete file):

```tsx
import { useCallback, useEffect, useRef, useState } from 'react'

import type { BoosterId } from '../domain/boosters'
import type { AttemptResult } from '../domain/scoring'
import { GameScreen } from '../GameScreen'
import { type Level, levels } from '../levels/schema'
import { consumeBooster, loadProgress, type Progress, recordAttempt, saveProgress } from './progress'

export function Overworld() {
  const [initial] = useState(loadProgress)
  const [progress, setProgress] = useState(initial.progress)
  const [storageFailed, setStorageFailed] = useState(initial.storageFailed)
  const progressRef = useRef(progress)
  const [selected, setSelected] = useState<Level | null>(null)

  useEffect(() => {
    if (initial.migrated) setStorageFailed(!saveProgress(initial.progress))
  }, [initial])

  const commit = useCallback((next: Progress) => {
    if (next === progressRef.current) return
    progressRef.current = next
    setProgress(next)
    setStorageFailed(!saveProgress(next))
  }, [])

  const onWin = useCallback((result: AttemptResult) => {
    commit(recordAttempt(progressRef.current, result))
  }, [commit])

  const onBoosterUsed = useCallback((booster: BoosterId) => {
    commit(consumeBooster(progressRef.current, booster))
  }, [commit])

  const nextLevel = selected ? levels[levels.findIndex(level => level.id === selected.id) + 1] : undefined
  if (selected) {
    return <GameScreen
      key={selected.id}
      level={selected}
      boosters={progress.boosters}
      onWin={onWin}
      onBoosterUsed={onBoosterUsed}
      onExit={() => setSelected(null)}
      onNext={nextLevel ? () => setSelected(nextLevel) : undefined}
    />
  }
  return <main className="game">
    <h1>Candy Match</h1>
    <p>Reward points: {progress.rewardPoints}</p>
    <p>Boosters: hammer {progress.boosters.hammer} | shuffle {progress.boosters.shuffle} | extra moves {progress.boosters.extraMoves}</p>
    {storageFailed && <p role="alert">Progress could not be stored. This session keeps progress in memory.</p>}
    {levels.map((level, index) => {
      const entry = progress.levels[level.id]
      const previous = levels[index - 1]
      const unlocked = index === 0 || (previous !== undefined && progress.levels[previous.id]?.completed === true)
      return <p key={level.id}><button disabled={!unlocked} onClick={() => setSelected(level)}>{level.title}{entry?.completed ? ` — Completed | Best ${entry.bestScore} | Stars ${entry.bestStars}/3` : ''}</button></p>
    })}
    <a href="?evidence">Mechanical evidence workbench</a>
  </main>
}
```

**Validation**

- `pnpm typecheck` passes.
- `pnpm lint` passes.
- `pnpm build` passes.
- Manual check: after winning level 1, reward points and booster counts update immediately, level 2 unlocks, and the existing level 1 best score and best stars remain the maximum across replays.

## Invariants

- Authoritative progress lives in `src/campaign/progress.ts` and React state. Rendering and animation never decide rewards, stars or booster acceptance.
- `recordAttempt()` is a pure function. Repeating the same result or replaying a level with the same or lower stars never duplicates rewards.
- `rewardedCompletions` contains a level id only after first-completion reward is granted. `rewardedStars[id]` never decreases.
- `loadProgress()` migration never changes the v1 storage key.
- `saveProgress()` failure never mutates or rolls back in-memory progress. `storageFailed` reflects the latest save result and shows an alert.
- A booster command is accepted only when the game is `playing`, the board is quiescent, inventory is positive and the target is valid.
- Rejected booster commands return the same `Resolution` reference. They consume no randomness, no moves, no score and no inventory.
- Inventory decrements exactly once per accepted booster command. The machine decrements attempt-local inventory in the same transition. The parent decrements persisted progress once per receipt sequence.
- Booster commands never decrement `game.moves`. Only accepted swaps decrement `game.moves`.
- Hammer uses package 01 `applyDamage()` and package 04 `scoreDamage()` exactly once. Hammer removes a special without activation.
- Every accepted booster preserves package 02 `Resolution.wave`. Terminal evaluation clears waves through `clearWaves()`.
- Every booster presentation append uses package 03 `emitPresentation()`. Booster code never assigns a raw presentation array and never resets `resolution.presentation`.
- Manual booster shuffle does not change `game.shuffles`. Package 05 `game.shuffles` increments only on a successful deadlock shuffle inside `evaluateTerminal()`.
- Shuffle uses only `nextRandom()` and is bounded to 100 attempts. `shuffle` preserves blockers, specials and overlays in place.
- `hasLegalCommand()` keeps one implementation in `src/domain/shuffle.ts` and remains exported from `src/domain/gameplay-rules.ts`.
- `AttemptResult` fields consumed by this plan are exactly `levelId`, `score`, `stars` and `movesRemaining`.
- `GameScreen` reports `onWin(AttemptResult)` once per `generation`. `GameScreen` gates the victory overlay and final status text on package 03 terminal presentation for the current `generation` and `status`.
- `GameScreen` keeps package 03 `PixiBoard` props and package 04 HUD and victory score/star content.
- Earned boosters are the only booster source. No ad or purchase path exists.

## Edge cases and failure behavior

| Case | Behavior |
|---|---|
| v2 storage is absent and v1 storage is absent | `loadProgress()` returns fresh v2 progress with `storageFailed: false` and `migrated: false`. |
| v2 storage is absent and v1 storage parses | `loadProgress()` returns migrated v2 progress with `migrated: true`. `Overworld` mount effect saves v2 and shows an alert if saving fails. |
| v2 storage exists and parses | `loadProgress()` returns the parsed v2 progress. The v1 key is ignored. |
| v2 storage exists and fails schema parse or JSON parse | `loadProgress()` returns fresh v2 progress with `storageFailed: true`. The alert is visible. The next successful save replaces the malformed v2 value. |
| `localStorage.getItem` throws | `loadProgress()` returns fresh v2 progress with `storageFailed: true`. |
| `localStorage.setItem` throws | `saveProgress()` returns `false`. In-memory progress remains at the new value. `storageFailed` is `true` and the alert is visible. The stored value stays at the previous successful save. |
| Replay with lower stars | `bestScore` and `bestStars` stay at their maxima. No reward is granted. |
| Replay with higher stars | `bestStars` rises. Only newly crossed star tiers grant rewards. First-completion reward is not granted again. |
| Migrated v1 level replayed with stars | No first-completion reward. Star tiers up to the new `bestStars` grant once. |
| v1 `completed` contains duplicates | Migration deduplicates levels and `rewardedCompletions`. |
| Booster command sent after win, loss or resolution failure | Rejected with `'not-playing'`. Inventory unchanged. Terminal input remains rejected by package 03 `selectable()` as well. |
| Booster command sent while candies move or events are pending | Rejected with `'busy'`. Inventory unchanged. |
| Hammer target is stale, empty, out of range or armed | Rejected with `'invalid-target'`. Inventory unchanged. |
| Hammer target has an overlay or multi-layer blocker | One package 01 direct hit applies. Damage follows package 01 overlay and layer handling. Package 04 score reflects the actual state delta. The booster is spent because the command is accepted. |
| Hammer removes a special candy | The candy is removed without special activation and without activation score. |
| Hammer starts a cascade that ends the attempt | Hammer event and all settlement events appear in the cumulative log in sequence order. Terminal presentation gating waits for the package 03 driver to present them. |
| Shuffle cannot find a match-free board with a legal swap in 100 attempts | Rejected with `'unsafe-shuffle'`. Original resolution, board, presentation log and RNG seed remain unchanged. Inventory unchanged. |
| Shuffle succeeds on a board without deadlock | Accepted. Board changes deterministically from the current seed. `game.shuffles` stays unchanged. |
| Extra moves when inventory is positive | Accepted. `game.moves` increases by 3. No random draw occurs. |
| Second accepted booster before parent receipt effect runs | Machine checks attempt-local inventory. Acceptance stops at the attempt-local count. The receipt effect persists each accepted use in sequence order. |
| `GameScreen` renders from package 05 `LevelEditor` playtest with no booster props | Booster inventory defaults to zero. Buttons are disabled. No crash. |
| Restart after spending a booster | The spent booster stays spent in machine context. New rewards require a new win. Package 03 generation increments and the new resolution has an empty presentation log. |
| Parent `progress` save fails after booster use | In-memory progress and machine inventory both reflect the debit. The alert is visible. On reload the last saved value returns. |
| React StrictMode double-invokes mount effects | Migration save writes the same migrated v2 value twice. Alert state matches the latest result. |
| React StrictMode re-renders receipt effect | `lastReceipt` ref skips duplicate sequence numbers. `consumeBooster()` also returns the same progress at zero inventory. |
| Booster controls pressed while terminal presentation waits | `game.status` is already won or lost, so `canUseBooster` is false and machine validation returns `'not-playing'`. |
| Automatic deadlock shuffle after packing package 05 | Successful deadlock shuffle increments `game.shuffles` by one. Booster shuffle does not. |

## Verification

Run these commands after implementation:

```text
pnpm typecheck
pnpm lint
pnpm build
```

Do not add automated tests. Verify these manual scenarios in a browser:

1. **Fresh campaign start**: clear `localStorage`. Open the app. Expected: reward points 0, all boosters 0, level 1 enabled and later levels disabled.
2. **First completion rewards**: win level 1 with one star. Expected: level 2 unlocks, reward points increase by 1, hammer increases by 1, shuffle increases by 1, extra moves do not change, best score and stars show the result values.
3. **Higher star replay**: replay level 1 and reach two stars. Expected: only the extraMoves reward increases. Replay again with two stars. Expected: no reward changes. Replay with three stars. Expected: only the hammer reward increases by 1. Best score and stars never decrease.
4. **v1 migration**: set `localStorage.setItem('candy-match-puzzle:progress:v1', JSON.stringify({ version: 1, completed: ['level-1', 'level-2'], rewardPoints: 2 }))` and remove the v2 key. Reload. Expected: levels 1 and 2 are completed with best score 0 and best stars 0, reward points are 2, boosters are 0 and the v2 key now contains migrated progress. Win level 1 with three stars. Expected: no first-completion reward, star tier rewards granted once. Repeat the replay. Expected: no additional rewards.
5. **Package 03 terminal gate with boosters**: spend a hammer or extraMoves, then win the level. Expected: the HUD shows package 04 score and stars, the victory overlay waits for the presentation driver to consume the remaining event log, the status shows `Resolving...` until then, and all booster buttons are disabled as soon as the status becomes won.
6. **Hammer acceptance and rejection**: earn a hammer. Open a level. Press Hammer and tap a settled candy. Expected: the target takes one package 01 direct hit, score increases by package 04 `scoreDamage()` values, the board settles, hammer count decreases by 1, moves do not change, and no console error mentions presentation sequence gaps. Repeat with zero hammer. Expected: button disabled. Use the remaining hammer while the board is busy. Expected: `Wait for the board to settle.` and no inventory change.
7. **Shuffle determinism and package 05 counter**: with two shuffle boosters, spend one on a settled board. Expected: `game.shuffles` does not change. Restart the level with the same seed, recreate the same board state and spend a shuffle again. Expected: identical resulting board. Bring a level to a deadlocked board and let auto-shuffle run. Expected: `game.shuffles` increases by one.
8. **Extra moves**: spend `+3 Moves`. Expected: moves increase by 3, inventory decreases by 1, seed and board do not change.
9. **Terminal booster lockout**: win or lose a level. Expected: all booster buttons disabled and direct `USE_BOOSTER` events do not change inventory.
10. **Storage failure visibility**: override `Storage.prototype.setItem` to throw in the browser console. Win a level or spend a booster. Expected: alert with `Progress could not be stored. This session keeps progress in memory.`, in-memory reward or debit remains visible, and reload returns to the last successfully saved progress. Restore `setItem`, win or spend again. Expected: alert clears and progress saves.
11. **Malformed v2 value**: set the v2 key to invalid JSON. Reload. Expected: alert is visible, game loads with empty progress, and a later successful action writes valid v2 JSON.
12. **Editor playtest**: open `?editor` and preview a level. Expected: booster buttons show zero and are disabled, and the existing playtest flow, exit behavior and calibration table work unchanged.
13. **Level select continuity**: complete level 2 after migration and reload. Expected: levels 1 to 3 are unlocked with persisted best score and stars.

## Acceptance criteria

- A v1 progress value migrates to v2 with completed levels preserved, duplicate completed ids removed, reward points preserved unchanged, and booster inventory initialized to zero.
- v2 progress persists best score and best stars from package 04 `AttemptResult` using maxima across attempts.
- First-completion reward grants exactly one reward point and one hammer per level id. Replaying or remigrating the same level grants no additional first-completion reward.
- Star rewards grant each tier once per level at most. Higher-star replays grant only newly reached tiers. Lower-star replays grant nothing.
- The overworld displays reward points, booster counts, completed levels, best score and best stars.
- Every rejected booster command leaves inventory, moves, score, RNG seed, presentation log and resolution unchanged.
- Every accepted booster command decrements exactly one unit of the matching booster in machine context and in persisted progress.
- Booster controls and machine commands do not accept use on won, lost, failed or busy states.
- `hammer` targets only a settled occupant with matching id, applies one package 01 direct damage effect without activation, awards package 04 damage score once, preserves wave state and appends its damage event through `emitPresentation()`.
- `shuffle` is deterministic from the current seed, uses at most 100 attempts, preserves blockers, specials and overlays in place and leaves package 05 `game.shuffles` unchanged.
- `extraMoves` adds exactly three moves without changing the board or consuming randomness.
- `src/domain/gameplay-rules.ts` keeps package 02 `clearWaves()`, package 04 objective and `finalizeAttempt()` accounting, and package 05 `shuffles + 1` on automatic deadlock shuffle.
- `GameScreen` keeps package 03 `PixiBoard` props, cumulative `PresentationLog` delivery and terminal presentation gating.
- `GameScreen` keeps package 04 score and star HUD and victory content and reports `onWin(AttemptResult)` once per generation.
- `src/editor/LevelEditor.tsx` still compiles and runs with zero boosters and no required prop changes.
- Storage failure reports a visible alert and keeps current in-memory progress. A successful later save clears the alert.
- `pnpm typecheck`, `pnpm lint` and `pnpm build` pass.
- No purchase, ad, currency conversion or duplicate game engine is introduced.

## Known limits and parity evidence

- Booster behavior, reward amounts and star reward tiers are provisional project decisions. No controlled King observation supports them. They are not labeled as observed King behavior.
- Hammer damage follows package 01 direct damage rules. Hammer does not trigger special activation or chocolate spread.
- Package 05 `game.shuffles` counts automatic deadlock shuffles from `evaluateTerminal()` only. Manual booster shuffle does not change `game.shuffles`.
- Star reward backfill for migrated v1 completed levels starts at tier 0 because v1 stored no stars. A migrated completed level can award star rewards once on its first v2 completion.
- Progress storage uses one localStorage key. Cross-tab synchronization, conflict resolution and storage quota recovery are out of scope. Failed saves keep progress only for the current session.
- Malformed v2 storage starts a fresh in-memory session with a visible alert. The next successful save replaces the malformed value. The old value is not archived.
- The v1 key remains after migration. v2 always takes precedence when present.
- Progress records completed levels only. Lost or failed attempts do not store attempted scores or stars.
- Booster inventory is global across levels. Booster use is available only during a settled active attempt.
- Exact refill and shuffle distribution parity with King is not claimed. Shuffle uses existing seeded `nextRandom()` and the existing 100-attempt bound.
- This plan assumes packages 01 through 05 are applied first. If package 04 changes `AttemptResult` fields or `scoring.ts` exports, update the imports in `src/campaign/progress.ts`, `src/domain/boosters.ts` and `src/GameScreen.tsx` before implementation. If package 03 changes the `PixiBoard` prop names or terminal callback signature, preserve its interface in `src/GameScreen.tsx` and apply only the package 06 booster additions around it.
