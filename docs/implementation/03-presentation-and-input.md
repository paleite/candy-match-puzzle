# Implementation Plan: Presentation ownership, lossless event delivery and independent input

> Historical plan note (2026-12-28): this package originally introduced `PresentationDriver` and active-driver lifecycle hooks. The `feat/presentation-architecture` refactor replaced that layer with `TurnRecording → pure PresentationPlan → PresentationPlayer → passive PixiSceneRenderer` and removed `src/presentation/driver.ts`. Symbols, code blocks and the `presentation-flow.svg` diagram below are the historical Package 03 plan; see [presentation pacing and semantics](../presentation-pacing-and-semantics.md) and [architecture](../architecture.md) for the current implementation.

## Goal

The attempt produces every presentation event in logical order without gaps while React, XState and animation timing advance independently. Sprite identity stays bound to the domain occupant ID. Per-occupant animation handles cancel and retarget without a global swap barrier. Pointer input is accepted from authoritative domain state rather than animation state. The page lifecycle can suspend and resume the active presentation driver. Reduced motion snaps to authoritative cells and suppresses transient effects. Win and loss overlays wait for pending presentation to settle while input and domain terminal rules do not wait for animation.

> Later changes: [package 09](09-presentation-polish-and-input.md) updates `S01` input (single tap selects/arms; unmatched special + normal is rejected), adds pointer-capture threshold drag handling, circular selection behind candy, crush ghosts, fish travel/impact timing, Color Bomb target payloads/preview and visual polish. The architectural contracts below remain unchanged.

## Current state

These facts are confirmed in the current repository.

- `src/domain/resolution.ts` defines `PresentationEvent` as an unsequenced union of swap, damage and special events. `advanceResolution()` builds `initialState` with `presentation: []`, so each call discards the previous presentation array. The swap event also copies `board: state.game.board`.
- `src/domain/execute-effects.ts` returns `DamagePresentationEvent[]` from `executeEffects()`. `src/domain/command-resolution.ts`, `src/domain/delayed-effects.ts` and `src/domain/match-resolution.ts` append those raw arrays to `state.presentation` with array spreads.
- `src/domain/event-queue.ts` already orders scheduled events by integer `tick`, `phase` and monotonically increasing `sequence` through `schedule()` and `advance()`. Presentation events have no equivalent sequence or tick.
- `src/domain/core.ts` `move()` drains the same resolution through `drainResolution()` and returns only `game` and `frames`. Headless simulation does not consume presentation output.
- `src/machine/game-machine.ts` stores `resolution`, `selected` and `generation` in context. `submit()` calls `advanceResolution(enqueueCommand(resolution, command), resolution.queue.tick, gameplayRules)`. `PRESS` validates the pressed cell against `resolution.game.board`, `resolution.moving`, `armed` and `overlay`, but it does not reject a terminal status before starting a selection and it does not discard a stale `selected` reference.
- `src/GameScreen.tsx` passes `resolution.presentation` and `key={generation}` to `PixiBoard`, ticks the domain every 100 ms while `busy`, calls `onWin()` as soon as `game.status === 'won'`, and renders the victory overlay immediately from `game.status`.
- `src/PixiBoard.tsx` compares `presentation !== lastPresentation` and copies the latest array into `pendingPresentation`. The swap event runs on one module-level `swapTimeline`, and `sync()` returns while `swapTimeline` exists. `referenceAt()` returns `null` while `swapTimeline` exists or while the sprite is more than 2 pixels from the cell center. `visibilityChanged()` pauses and resumes tweens. Reduced motion skips `showEffect()` and uses zero-duration movement, but swap still enters the unreduced branch and there is no authoritative snap/reconciliation path.
- `src/PixiBoard.tsx` keeps `sprites` keyed by occupant ID, but each sprite record stores its own `tween` and `destination`. There is no shared ownership record for a two-occupant swap timeline. Removing a sprite kills only `sprite.tween`, not a swap timeline that owns the graphic.
- `src/game.css` contains layout, HUD, `.board-shell` and `.victory`. No CSS change is required for this work package.
- `docs/architecture.md` states that presentation currently emits per-advance event arrays and is not a guaranteed lossless stream, and that a global swap timeline can delay unrelated input.
- Packages 01 and 02 are separate prerequisite plans in `docs/implementation/01-mechanical-correctness.md` and `docs/implementation/02-match-wave-protection.md`. The repository facts above describe current `main` before those plans. All implementation steps in this plan are cumulative against the final package 01 and 02 code.

## Target design

This plan applies cumulatively after packages 01 and 02. Package 01 direct and adjacent damage fields, `matchDamageEffect()`, package 02 match-wave state, wave IDs, activation deduplication, creation protection and wave cleanup remain intact. Package 03 adds only sequenced presentation emission, presentation ownership and independent input.

The authoritative domain remains unchanged in its outcome rules. Presentation receives an append-only, sequenced log. React may coalesce renders because the latest snapshot always carries the complete log for the attempt. The presentation driver consumes each sequence exactly once.

![Presentation ownership, lossless event delivery and independent input flow](../diagrams/presentation-flow.svg)

The diagram shows three independent paths. Pointer input reads authoritative `game.board`, `moving` and status before the machine submits a command. Domain resolution appends sequenced events to the cumulative log inside the XState snapshot. `GameScreen` passes the log and snapshot to `PixiBoard`, where `PresentationDriver` owns event consumption, per-occupant animation handles, reconciliation, suspension and terminal presentation. Package 08 calls the active driver through `suspendActivePresentation()` and `resumeActivePresentation()`.

### Cumulative domain contracts inherited from packages 01 and 02

Package 03 does not replace or weaken these contracts:

- Package 01: `src/domain/effects.ts` exports `DamageEffect` with fields `cells` and optional `adjacent`, plus `effectTargets()`. `src/domain/special-effects.ts` exports `matchDamageEffect()`. `src/domain/damage.ts` `applyDamage()` accepts `readonly DamageEffect[]`. `src/domain/execute-effects.ts` preserves direct `cells`, optional `adjacent`, `suppressActivation`, fish variant, `DamagePresentationEvent` shape and armed wrapped retention filtering.
- Package 02: `src/domain/match-wave.ts` exports `MatchWave`, `WaveState`, `emptyWaveState()`, `startWave()`, `activeWave()`, `storeWave()`, `activateStoredWave()`, `clearWaves()`, `protectedIndices()` and `chooseCreationAnchor()`. `Resolution` includes `wave: WaveState`. `ResolutionEvent` effect events include `waveId` and match events include optional `preferredAnchors`. `ResolutionRules.match` accepts optional `preferredAnchors`. `executeEffects(initial, initialEffects, initialWave)` returns the updated `wave`. `src/domain/gameplay-rules.ts` `evaluateTerminal()` calls `clearWaves()`.
- Package 03: `Resolution.presentation` becomes `PresentationLog`. Existing payload appends call `emitPresentation()`. `executeEffects()` in `src/domain/execute-effects.ts` is not modified by package 03 and remains the package 01 and 02 version.

### Lossless sequenced event stream

- **Current:** `Resolution.presentation` is `readonly PresentationEvent[]` and `advanceResolution()` clears it on every call. Two updates coalesced by React or a second tick can drop earlier events.
- **Target:** Add `PresentationLog` in `src/domain/presentation.ts` with `{ nextSequence, events }`. Each `PresentationEvent` carries `sequence: number` and `tick: number`. Sequence starts at `0` for each attempt and increases by `1` for every appended event. `tick` is the current logical `state.queue.tick`.
- `advanceResolution()` never clears `resolution.presentation`. Only `createResolution()` creates an empty log. `emitPresentation(state, ...payloads)` appends payloads to the log and stamps `sequence` and `tick`.
- The swap payload keeps `kind`, `command` and `accepted`. The unused `board` snapshot is removed. Consumers read the authoritative `game` snapshot passed with the log.
- `PresentationLog.events` is append-only and contiguous: `events[index].sequence === index` and `events.length === nextSequence`. The driver throws on a length or sequence mismatch instead of skipping an event.
- `PresentationEvent`, `PresentationSwapEvent`, `PresentationEffectEvent`, `PresentationPayload` and `PresentationLog` are exported from `src/domain/presentation.ts`. `src/domain/resolution.ts` no longer defines or re-exports `PresentationEvent`. Consumers import the types from `src/domain/presentation.ts`.

### Stable identity

- An occupant ID from `Game.board` is the sprite identity for the entire attempt. `sprites` in `PixiBoard` remains keyed by occupant ID and never by cell index.
- A presentation event is identified by `{ attempt generation, sequence }`. One attempt is one `generation` value from `game-machine.ts`.
- A swap event identifies its participants through `command.first` and `command.second`. Each reference contains both expected `index` and stable `id`.
- Damage events carry `removedIds`. Special and damage effects use emission-time cell coordinates for transient graphics only. Cell coordinates never own sprites.

### Per-sprite animation ownership and cancellation

- `src/presentation/driver.ts` defines `PresentationDriver` and `AnimationHandle`.
- The driver owns a map from occupant ID to `OwnedOperation`. An operation has one `AnimationHandle` and a destination cell for each participant. A swap operation maps both occupants to the same operation. A movement operation maps one occupant.
- A new swap event cancels any active operation for `command.first.id` and `command.second.id` before starting the swap animation.
- Reconciliation computes the authoritative cell of every occupant from `latest.snapshot.game.board`. If an active operation destination differs from the authoritative cell or the occupant is absent, the driver cancels that operation. The host kills only the handle owned by that operation.
- After cancellation, reconciliation calls `host.reconcile(snapshot)` to update sprites, appearance, blockers, background and selection, then starts a per-occupant move for any occupant whose sprite is not at its authoritative cell.
- Effects are independent `AnimationHandle` values tracked in `Set<AnimationHandle>`. Effects do not map to occupant sprites and do not block unrelated sprites or input.
- No animation completion callback advances domain time. A completion callback only releases its handle, reconciles against the latest snapshot and checks terminal presentation.

### Independent logical input

- `PixiBoard.referenceAt(index)` reads only `latestRef.current.game.status`, `game.board[index]`, `game.overlay[index]` and `moving`. It does not read `sprites`, sprite coordinates, GSAP timelines or any animation state.
- `selectable(resolution, reference)` in `src/machine/game-machine.ts` requires `game.status === 'playing'`, exact occupant ID at the expected cell, `!occupant.armed`, `!moving.has(reference.id)` and `!game.overlay[reference.index]`. The domain `validateCommand()` remains the final authority at execution.
- `PRESS` treats an invalid `selected` reference as no selection before processing the new press. `TICK` clears a selection that authoritative state made invalid.
- A swap in an unaffected region can be submitted while another occupant is moving or animating. `validateCommand()` rejects a reference whose occupant is logically moving. The swap is accepted when its two occupants are settled at their expected cells, even if other sprites have active animations.
- Terminal status blocks `referenceAt()`, `PRESS`, `SWAP` at execution and pointer handlers. No animation callback is responsible for blocking input.

### Suspension, reduced motion and terminal presentation

- `PresentationDriver.suspend()` is idempotent. It sets `suspended` and pauses every active occupant operation handle and effect handle. `update()` records the latest `log` and `snapshot` while suspended but does not consume events or reconcile.
- `PresentationDriver.resume()` is idempotent. It cancels active handles, reconciles the latest authoritative snapshot in snap mode, then applies any pending update. Pending updates carry the cumulative log, so every event emitted while suspended is still consumed in sequence. Terminal presentation is checked after reconciliation and event delivery.
- `suspendActivePresentation()` and `resumeActivePresentation()` in `src/presentation/driver.ts` act on the active `PresentationDriver` registered by `PixiBoard`. Package 08 calls these functions for page visibility and lifecycle coordination.
- Reduced motion follows `window.matchMedia('(prefers-reduced-motion: reduce)')`. The driver listens for changes and removes the listener in `dispose()`.
- Under reduced motion, the driver still consumes every event and validates sequence contiguity. It does not create swap, movement or effect animations. Reconciliation snaps every sprite to its authoritative cell. A change to reduced motion cancels active handles and snaps the scene.
- Terminal presentation means `game.status !== 'playing'`. Domain rules decide the status independently of presentation. Input stops immediately when the terminal status is authoritative. The driver records every consumed event, finishes active occupant operations and effects, then calls `host.terminalPresented(generation, status)` once for that generation and status.
- `GameScreen` gates the victory overlay and the won/lost status text on the callback for the current `generation` and status. `onWin(level.id)` still fires from authoritative `game.status === 'won'` so persistence is independent of animation timing. `game.status === 'failed'` presents its error message immediately.
- A restart increments `generation` and creates a new `Resolution` with an empty log. React remounts `PixiBoard` through `key={generation}`. A driver update with a new generation also cancels handles, resets `consumedSequence` to `-1`, clears the terminal record and clears pending input.

### Presentation log and terminal contract for later packages

Later packages 04, 06, 07 and 08 must extend this contract without reverting terminal gating or authoritative win delivery.

`src/PixiBoard.tsx` public props are:

```ts
type Props = Readonly<{
  presentation: PresentationLog
  attempt: number
  game: Game
  moving: ReadonlySet<number>
  selected: OccupantReference | null
  onPress: (reference: OccupantReference) => void
  onSwap: (command: SwapCommand) => void
  onTerminalPresented: (attempt: number, status: Game['status']) => void
}>
```

`src/GameScreen.tsx` external props remain `level`, `onWin`, `onExit` and optional `onNext`.

Contract rules for later plans:

- Pass `resolution.presentation` unmodified to `PixiBoard`. Never slice, reset or replace the log in React. A restart increments `generation` and creates a fresh resolution with an empty log. Keep `attempt={generation}` and `key={generation}`.
- Keep `onPress` and `onSwap` as machine `PRESS` and `SWAP` event senders. Do not derive input eligibility from presentation state.
- Keep the `onTerminalPresented` callback storing `{ attempt, status }`. Win and loss UI must remain gated on `terminalPresented = game.status === 'failed' || (presented?.attempt === generation && presented.status === game.status)`. Package 04 can replace the victory content inside that gate, but must not render that content directly from `game.status` before presentation settles.
- Keep the `onWin(level.id)` effect driven by authoritative `game.status === 'won'`. Package 04 or 06 can replace or extend this callback with an `AttemptResult` pipeline, but it must preserve exactly one completion signal per finished attempt, keep it independent of animation callbacks and keep it outside the terminal presentation barrier.
- Package 04 scoring, stars, objective UI and `AttemptResult` may extend the terminal section gated by `terminalPresented`. Do not change `PresentationLog`, `PresentationEvent`, `PixiBoard` props or driver terminal signaling without updating `src/domain/presentation.ts` and the exhaustive `PresentationDriver.present()` dispatch together.
- Package 07 audio can subscribe to consumed `PresentationEvent` delivery through a `PresentationHost` extension or driver callback. Do not replace the `presentation` prop with a separate event channel and do not advance domain state from audio callbacks. Audio pause and resume must use the package 08 lifecycle calls to the active driver.
- Package 08 calls `suspendActivePresentation()` and `resumeActivePresentation()` or `getActivePresentationDriver()?.suspend()` and `getActivePresentationDriver()?.resume()`. Keep `PixiBoard` registration with `setActivePresentationDriver()` and its guarded cleanup. Do not add a second visibility listener inside `PixiBoard` that bypasses the driver. Keep `GameScreen`'s `!document.hidden` tick guard or move it into package 08 lifecycle coordination without changing `PresentationLog` delivery.

### Decisions and unresolved questions

| Topic | Classification | Decision |
| --- | --- | --- |
| Concurrent independent swaps during animation | Provisional project decision (C01 candidate rule, evidence blocked) | Accept commands against authoritative board and `moving` set only. Reject occupants absent, moving, armed, overlaid, stale or terminal. Animation state never rejects input. |
| Visual ownership on conflict | Provisional project decision (C02 candidate rule, evidence blocked) | Newest per-occupant operation wins. Reconciliation cancels the stale handle and moves the sprite to the authoritative destination. |
| Event sequencing | Provisional project decision | Sequence starts at `0` per attempt and increases by `1` for each payload. Events are delivered in emission order and never cleared during an attempt. |
| Swap payload content | Provisional project decision | Keep `command` and `accepted`. Omit the board snapshot. Consumers use the authoritative `game` passed alongside the log. |
| Presentation timing | Provisional project decision | Effects and unrelated occupant operations can overlap. Swap uses eased `0.14` s movement with a short settle; movement uses `0.14` s ease-out with a short landing squash. These are project tuning choices informed by the animation resource audit, not strict parity. Logical state never waits for these durations. |
| Terminal barrier | Provisional project decision | The domain terminal status is authoritative immediately. The win/loss overlay waits for the driver to consume the remaining log and release all occupant and effect handles. Persistence stays independent of the barrier. |
| Suspension reconciliation | Provisional project decision | `suspend()` pauses handles. `resume()` cancels stale work, snaps to the latest authoritative snapshot, then consumes pending events from the log. |
| Reduced motion | Provisional project decision | Consume all events without transient effects or swap/movement tweens. Snap sprites to authoritative cells. Terminal presents after log consumption and reconciliation. |
| Cumulative package order | Provisional project decision | Apply package 01, then package 02, then package 03. Package 03 preserves `DamageEffect` direct/adjacent fields and all match-wave state, events, protection and cleanup. |
| Strict King parity for C01, C02 and C03 | Historical/parity evidence unresolved | `docs/research/mechanical-evidence.md` lists C01, C02 and C03 as blocked. The 2026-12-25 maintainer authorization in `docs/specification/target-contract.md` permits these provisional project decisions. No verified parity claim applies. |

No unresolved choice blocks implementation in this plan.

## File map

| Action | Path | Symbols | Purpose |
| --- | --- | --- | --- |
| Create | `src/domain/presentation.ts` | `PresentationPayload`, `PresentationEvent`, `PresentationSwapEvent`, `PresentationEffectEvent`, `PresentationLog`, `emptyPresentationLog()`, `appendPresentation()` | Define sequenced presentation events and the cumulative attempt log. |
| Modify | `src/domain/resolution.ts` | `Resolution`, `createResolution()`, `emitPresentation()`, `advanceResolution()` | Keep package 02 wave state, `waveId` effect events, `preferredAnchors` match events and wave activation. Store `PresentationLog`, append sequenced swap events and stop clearing presentation on each advance. |
| Modify | `src/domain/command-resolution.ts` | `acceptCommand()` | Preserve package 02 command waves, conversion exclusions, anchor preferences and delayed wave IDs. Append damage presentation payloads through `emitPresentation()`. |
| Modify | `src/domain/delayed-effects.ts` | `scheduleWrappedEffect()`, `resolveWrappedEffect()` | Preserve package 02 wave ID propagation and active-wave execution. Append wrapped special and damage payloads through `emitPresentation()`. |
| Modify | `src/domain/match-resolution.ts` | `resolveMatches()` | Preserve package 01 `matchDamageEffect()` and package 02 match wave, anchor selection, protection, activation and delayed wave IDs. Append match damage payloads through `emitPresentation()`. |
| Create | `src/presentation/driver.ts` | `PresentationDriver`, `PresentationHost`, `PresentationSnapshot`, `PresentationUpdate`, `AnimationHandle`, `setActivePresentationDriver()`, `getActivePresentationDriver()`, `suspendActivePresentation()`, `resumeActivePresentation()` | Own event consumption, per-occupant animation handles, reconciliation, suspension, reduced motion and terminal signaling. |
| Modify | `src/PixiBoard.tsx` | `PixiBoard` | Implement `PresentationHost`, pass updates to `PresentationDriver`, make `referenceAt()` authoritative and register the active driver. |
| Modify | `src/machine/game-machine.ts` | `selectable()`, `gameMachine` | Validate press and selection against authoritative state, clear stale selection on `TICK`, keep terminal input rejection in the machine. |
| Modify | `src/GameScreen.tsx` | `GameScreen` | Pass log and attempt generation to `PixiBoard`, gate terminal overlay and status text on terminal presentation, preserve `onWin()` on authoritative win. |

`src/domain/event-queue.ts`, `src/domain/execute-effects.ts` and `src/game.css` require no change from package 03. `src/domain/event-queue.ts` already provides integer tick, phase and sequence ordering for domain events. `src/domain/execute-effects.ts` stays at its package 01 and 02 version. `src/game.css` already provides `.victory` overlay positioning.

## Dependencies

- Required earlier plans: apply `docs/implementation/01-mechanical-correctness.md`, then `docs/implementation/02-match-wave-protection.md`, then this plan. Every code shape in these steps is cumulative against both plans.
- Inherited package 01 contract: `DamageEffect` in `src/domain/effects.ts` has fields `cells` and optional `adjacent`. `effectTargets()` and `applyDamage()` enforce direct and adjacent accounting. `matchDamageEffect()` in `src/domain/special-effects.ts` supplies direct matched cells and adjacent-only blocker cells. `DamagePresentationEvent` in `src/domain/execute-effects.ts` keeps the `damage` shape with `cells` and `removedIds` and the `special` shape with `special`, `anchor` and optional `target`.
- Inherited package 02 contract: `src/domain/match-wave.ts` exports wave types and helpers. `Resolution` stores `wave: WaveState`. Effect events carry `waveId`. Match events carry optional `preferredAnchors`. `executeEffects()` takes `initialWave` and returns the updated `wave`. `acceptCommand()` starts a command wave and schedules match anchors. `resolveMatches()` starts a match wave with protected creation IDs. `resolveWrappedEffect()` runs under the stored wave and carries `waveId` forward. `evaluateTerminal()` calls `clearWaves()`.
- Package 03 modifies `src/domain/presentation.ts`, `src/domain/resolution.ts`, `src/domain/command-resolution.ts`, `src/domain/delayed-effects.ts`, `src/domain/match-resolution.ts`, `src/presentation/driver.ts`, `src/PixiBoard.tsx`, `src/machine/game-machine.ts` and `src/GameScreen.tsx`. It does not modify `src/domain/execute-effects.ts`, `src/domain/damage.ts`, `src/domain/effects.ts`, `src/domain/special-effects.ts`, `src/domain/causality.ts`, `src/domain/match-wave.ts` or `src/domain/gameplay-rules.ts`.
- Package 04 consumes authoritative terminal state and can consume the `terminalPresented` boundary. This plan does not define `AttemptResult` or scoring. Later packages must follow the presentation log and terminal contract in Target design.
- Package 06 consumes win persistence through `onWin(level.id)` and `src/campaign/progress.ts`. This plan keeps the existing `onWin` effect and the terminal presentation gate separate.
- Package 07 audio playback can be attached to consumed `PresentationEvent` delivery through the driver host interface in a later change. This plan does not add audio calls.
- Package 08 calls `suspendActivePresentation()` and `resumeActivePresentation()` exported by `src/presentation/driver.ts`. `PixiBoard` registers and clears its active driver through `setActivePresentationDriver()`.
- Current source dependencies used by the new code are `gsap`, `pixi.js`, `react`, `xstate`, `@xstate/react`, and existing domain modules `core.ts`, `interaction.ts`, `resolution.ts`, `execute-effects.ts`, `match-wave.ts` and `gameplay-rules.ts`.

## Implementation steps

### 1. Add the sequenced presentation log and append helper

**Files**

- `Create: src/domain/presentation.ts`
- `Modify: src/domain/resolution.ts`
- `Unchanged: src/domain/event-queue.ts` (existing tick, phase and sequence ordering is reused)

**Changes**

- Add `PresentationPayload`, sequenced `PresentationEvent`, `PresentationSwapEvent`, `PresentationEffectEvent`, `PresentationLog`, `emptyPresentationLog()` and `appendPresentation()`.
- Change `Resolution.presentation` from a raw array to `PresentationLog`.
- Add `emitPresentation(state, ...payloads)` which stamps each payload with `state.queue.tick` and the next sequence.
- Remove the `presentation: []` reset from `advanceResolution()`.
- Emit the swap payload without the board snapshot.
- Preserve `Resolution.wave`. Preserve effect events with `waveId` and match events with optional `preferredAnchors`. Preserve `ResolutionRules.match(state, preferredAnchors?)`, `activateStoredWave()` before `rules.effect()` and `rules.match(state, payload.preferredAnchors)`.
- Keep all scheduler phases, rule hooks, `emptyWaveState()`, `enqueueCommand()` and `evaluateTerminal()` wave cleanup unchanged.
- Apply the complete `src/domain/resolution.ts` replacement after package 02. Its only differences from the package 02 version are the `PresentationLog` field, the `emitPresentation()` helper, sequenced swap emission and removal of the per-advance presentation reset. `PresentationEvent` types move to `src/domain/presentation.ts`.

**Code shape**

`src/domain/presentation.ts`:

```ts
import type { DamagePresentationEvent } from './execute-effects'
import type { SwapCommand } from './interaction'

export type SwapPresentationEvent = Readonly<{ kind: 'swap'; command: SwapCommand; accepted: boolean }>
export type PresentationPayload = SwapPresentationEvent | DamagePresentationEvent
type Sequenced<Event> = Event & Readonly<{ sequence: number; tick: number }>
export type PresentationEvent = Sequenced<SwapPresentationEvent> | Sequenced<DamagePresentationEvent>
export type PresentationSwapEvent = Extract<PresentationEvent, { kind: 'swap' }>
export type PresentationEffectEvent = Exclude<PresentationEvent, { kind: 'swap' }>
export type PresentationLog = Readonly<{ nextSequence: number; events: readonly PresentationEvent[] }>

export function emptyPresentationLog(): PresentationLog {
  return { nextSequence: 0, events: [] }
}

function sequencePayload(payload: PresentationPayload, sequence: number, tick: number): PresentationEvent {
  switch (payload.kind) {
    case 'swap': return { ...payload, sequence, tick }
    case 'damage': return { ...payload, sequence, tick }
    case 'special': return { ...payload, sequence, tick }
  }
}

export function appendPresentation(log: PresentationLog, tick: number, payloads: readonly PresentationPayload[]): PresentationLog {
  if (!Number.isSafeInteger(tick) || tick < 0) throw new Error('Invalid presentation tick')
  if (!payloads.length) return log
  if (!Number.isSafeInteger(log.nextSequence + payloads.length)) throw new Error('Invalid presentation sequence')
  const events = [...log.events]
  let nextSequence = log.nextSequence
  for (const payload of payloads) {
    events.push(sequencePayload(payload, nextSequence, tick))
    nextSequence++
  }
  return { nextSequence, events }
}
```

`src/domain/resolution.ts` (complete replacement):

```ts
import { type Causes, mergeCauses } from './causality'
import type { Game } from './core'
import { advance, emptyQueue, type EventQueue, schedule } from './event-queue'
import { type SwapCommand, validateCommand } from './interaction'
import { activateStoredWave, emptyWaveState, type WaveState } from './match-wave'
import { appendPresentation, emptyPresentationLog, type PresentationLog, type PresentationPayload } from './presentation'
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
  return { ...result.state, queue: result.queue, game: result.exhausted ? { ...result.state.game, status: 'failed' } : result.state.game }
}
```

**Validation**

- Run `rg -n "appendPresentation|emptyPresentationLog|emitPresentation" src/domain`. Expected matches are in `src/domain/presentation.ts` and `src/domain/resolution.ts`.
- Run `rg -n "presentation: \[\]" src/domain/resolution.ts`. Expected: no matches, because `advanceResolution()` no longer resets presentation.
- After step 2 applies the producer call sites, run `pnpm typecheck`. Expected: exit code `0`.
- After steps 1 and 2, make two moves in `pnpm dev` and inspect the latest XState snapshot in React DevTools. Expected: `resolution.presentation.events` sequences start at `0` and remain contiguous across both advances.

### 2. Route existing presentation payload producers through `emitPresentation()`

**Files**

- `Modify: src/domain/command-resolution.ts`
- `Modify: src/domain/delayed-effects.ts`
- `Modify: src/domain/match-resolution.ts`

**Changes**

- Replace raw `presentation: [...state.presentation, ...damage.presentation]` array spreads with `emitPresentation(state, ...damage.presentation)`.
- Preserve event order in each producer. Wrapped events emit `{ kind: 'special', special: 'wrapped', anchor }` before wrapped damage payloads.
- Preserve package 01 `matchDamageEffect()` calls and `DamageEffect` direct and adjacent fields.
- Preserve package 02 command waves, conversion-cell footprint exclusion, conversion activation order, `preferredAnchors` match scheduling, match wave creation protection, wave storage, activation deduplication and `scheduleWrappedEffect(..., waveId)` calls.
- Preserve all rule behavior, `executeEffects(..., wave)` calls, damage calls, moving updates, cause tracking, scheduling and `evaluateTerminal()` wave cleanup.
- Leave `src/domain/execute-effects.ts` unchanged at its package 01 and 02 version.
- Apply each complete replacement below after package 01 and package 02. The only package 03 difference is replacing presentation array appends with `emitPresentation()`. All package 01 direct/adjacent calls and package 02 wave fields, events, anchor preferences, protection, activation sets and wave IDs remain.

**Code shape**

`src/domain/command-resolution.ts` (complete cumulative replacement):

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
  const moving = new Set([...next.moving].filter(id => !damage.removedIds.has(id)))
  next = emitPresentation({ ...next, moving }, ...damage.presentation)
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'match', { kind: 'match', preferredAnchors: [second, first] }) }
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of [...delayed, ...damage.delayed]) if (!damage.removedIds.has(effect.occupantId)) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, started.wave.id)
  return next
}
```

`src/domain/delayed-effects.ts` (complete cumulative replacement):

```ts
import { recordDamage } from './causality'
import { areaCells } from './effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { activeWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution } from './resolution'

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
  const moving = new Set([...next.moving].filter(id => !executed.removedIds.has(id)))
  next = emitPresentation({ ...next, moving }, { kind: 'special', special: 'wrapped', anchor }, ...executed.presentation)
  next = { ...next, queue: schedule(next.queue, next.queue.tick, 'transport', { kind: 'transport' }) }
  for (const effect of executed.delayed) next = scheduleWrappedEffect(next, effect.occupantId, effect.radius, 1, wave.id)
  return next
}
```

`src/domain/match-resolution.ts` (complete cumulative replacement after packages 01 and 02):

```ts
import { mergeCauses, recordDamage } from './causality'
import type { Candy } from './core'
import { scheduleWrappedEffect } from './delayed-effects'
import { schedule } from './event-queue'
import { executeEffects } from './execute-effects'
import { chooseCreationAnchor, startWave, storeWave } from './match-wave'
import { emitPresentation, type Resolution } from './resolution'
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
    const moving = new Set([...next.moving].filter(id => !damage.removedIds.has(id)))
    next = emitPresentation({ ...next, activeCauses: causes, moving }, ...damage.presentation)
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

- Run `pnpm typecheck`. Expected: exit code `0`.
- Run `rg -n "presentation: \[\.\.\." src/domain`. Expected: no matches.
- Run `rg -n "emitPresentation" src/domain/command-resolution.ts src/domain/delayed-effects.ts src/domain/match-resolution.ts`. Expected: at least one match in each file.
- Run `rg -n "matchDamageEffect|match-wave|waveId|preferredAnchors" src/domain/match-resolution.ts src/domain/command-resolution.ts src/domain/delayed-effects.ts`. Expected: matches for package 01 `matchDamageEffect()` and package 02 wave fields and calls.
- Run the Verification scenario `Cascade event burst` in `pnpm dev`. Expected: every clear and special effect appears with no missing event.

### 3. Create the presentation driver and lifecycle registry

**Files**

- `Create: src/presentation/driver.ts`

**Changes**

- Export `PresentationDriver`, `PresentationHost`, `PresentationSnapshot`, `PresentationUpdate`, `AnimationHandle`, `setActivePresentationDriver()`, `getActivePresentationDriver()`, `suspendActivePresentation()` and `resumeActivePresentation()`.
- Consume unseen events by exact sequence. Throw on a log length or sequence mismatch.
- Own `Map<number, OwnedOperation>` keyed by occupant ID and `Set<AnimationHandle>` for effects.
- Cancel stale operations during reconciliation, reconcile the host scene, then start per-occupant movement animations only when the host reports a nonzero distance.
- Support reduced motion, media-query change, idempotent `suspend()` and `resume()`, pending updates while suspended, and one terminal notification per generation and status.
- Dispose all handles and remove the media-query listener in `dispose()`.

**Code shape**

`src/presentation/driver.ts`:

```ts
import type { Game } from '../domain/core'
import type { OccupantReference } from '../domain/interaction'
import type { PresentationEffectEvent, PresentationEvent, PresentationLog, PresentationSwapEvent } from '../domain/presentation'

export type PresentationSnapshot = Readonly<{
  game: Game
  moving: ReadonlySet<number>
  selected: OccupantReference | null
}>

export type PresentationUpdate = Readonly<{
  generation: number
  log: PresentationLog
  snapshot: PresentationSnapshot
}>

export type AnimationHandle = Readonly<{
  pause: () => void
  resume: () => void
  cancel: () => void
}>

export type PresentationHost = Readonly<{
  reconcile: (snapshot: PresentationSnapshot) => void
  snapOccupant: (occupantId: number, cell: number) => void
  animateOccupant: (occupantId: number, cell: number, duration: number, onComplete: () => void) => AnimationHandle | null
  animateSwap: (event: PresentationSwapEvent, onComplete: () => void) => AnimationHandle | null
  showEffect: (event: PresentationEffectEvent, onComplete: () => void) => AnimationHandle | null
  terminalPresented: (generation: number, status: Game['status']) => void
}>

type OwnedOperation = {
  handle: AnimationHandle
  destinations: ReadonlyMap<number, number>
  active: boolean
}

const moveDuration = 0.14

export class PresentationDriver {
  private readonly host: PresentationHost
  private readonly motionQuery: MediaQueryList | null
  private readonly motionListener = (event: MediaQueryListEvent) => { this.setReducedMotion(event.matches) }
  private generation = -1
  private log: PresentationLog = { nextSequence: 0, events: [] }
  private snapshot: PresentationSnapshot | null = null
  private consumedSequence = -1
  private suspended = false
  private disposed = false
  private pending: PresentationUpdate | null = null
  private operations = new Map<number, OwnedOperation>()
  private effects = new Set<AnimationHandle>()
  private terminal: Readonly<{ generation: number; status: Game['status'] }> | null = null
  private reducedMotion: boolean

  constructor(host: PresentationHost) {
    this.host = host
    this.motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    this.reducedMotion = this.motionQuery?.matches ?? false
    this.motionQuery?.addEventListener('change', this.motionListener)
  }

  update(update: PresentationUpdate): void {
    if (this.disposed) return
    if (update.generation !== this.generation) {
      this.cancelAll()
      this.generation = update.generation
      this.consumedSequence = -1
      this.terminal = null
      this.pending = null
    } else if (update.log.nextSequence < this.log.nextSequence) {
      throw new Error('Presentation log regressed within attempt')
    }
    this.log = update.log
    this.snapshot = update.snapshot
    if (this.suspended) {
      this.pending = update
      return
    }
    this.apply()
  }

  suspend(): void {
    if (this.disposed || this.suspended) return
    this.suspended = true
    for (const operation of new Set(this.operations.values())) operation.handle.pause()
    for (const handle of this.effects) handle.pause()
  }

  resume(): void {
    if (this.disposed || !this.suspended) return
    this.suspended = false
    this.cancelAll()
    this.reconcile('snap')
    const pending = this.pending
    this.pending = null
    if (pending) this.apply()
    else this.maybePresentTerminal()
  }

  isSuspended(): boolean {
    return this.suspended
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelAll()
    this.pending = null
    this.motionQuery?.removeEventListener('change', this.motionListener)
  }

  private apply(): void {
    const events = this.log.events
    if (events.length !== this.log.nextSequence) throw new Error('Presentation log length does not match nextSequence')
    const start = this.consumedSequence + 1
    for (let index = start; index < events.length; index++) {
      const event = events[index]
      if (!event || event.sequence !== index) throw new Error('Presentation sequence gap')
      this.consumedSequence = event.sequence
      if (!this.reducedMotion) this.present(event)
    }
    this.reconcile(this.reducedMotion ? 'snap' : 'animate')
    this.maybePresentTerminal()
  }

  private present(event: PresentationEvent): void {
    if (event.kind === 'swap') {
      this.presentSwap(event)
      return
    }
    this.presentEffect(event)
  }

  private presentSwap(event: PresentationSwapEvent): void {
    const first = event.command.first
    const second = event.command.second
    this.cancelOccupant(first.id)
    this.cancelOccupant(second.id)
    const destinations = new Map<number, number>([
      [first.id, event.accepted ? second.index : first.index],
      [second.id, event.accepted ? first.index : second.index],
    ])
    this.startOperation(destinations, onComplete => this.host.animateSwap(event, onComplete))
  }

  private presentEffect(event: PresentationEffectEvent): void {
    let handle: AnimationHandle | null = null
    handle = this.host.showEffect(event, () => {
      if (handle) this.effects.delete(handle)
      if (this.disposed || this.suspended) return
      this.maybePresentTerminal()
    })
    if (handle) this.effects.add(handle)
  }

  private startOperation(destinations: ReadonlyMap<number, number>, animate: (onComplete: () => void) => AnimationHandle | null): void {
    let operation: OwnedOperation | null = null
    const handle = animate(() => {
      if (!operation || !operation.active) return
      operation.active = false
      for (const occupantId of operation.destinations.keys()) {
        if (this.operations.get(occupantId) === operation) this.operations.delete(occupantId)
      }
      if (this.disposed || this.suspended) return
      this.reconcile(this.reducedMotion ? 'snap' : 'animate')
      this.maybePresentTerminal()
    })
    if (!handle) return
    operation = { handle, destinations, active: true }
    for (const occupantId of destinations.keys()) this.operations.set(occupantId, operation)
  }

  private reconcile(mode: 'animate' | 'snap'): void {
    const snapshot = this.snapshot
    if (!snapshot) return
    const cells = new Map<number, number>()
    for (const [cell, occupant] of snapshot.game.board.entries()) if (occupant) cells.set(occupant.id, cell)
    for (const operation of new Set(this.operations.values())) {
      let stale = false
      for (const [occupantId, cell] of operation.destinations) {
        if (cells.get(occupantId) !== cell) {
          stale = true
          break
        }
      }
      if (stale) this.cancelOperation(operation)
    }
    this.host.reconcile(snapshot)
    if (mode === 'snap' || this.reducedMotion) {
      this.cancelAll()
      for (const [occupantId, cell] of cells) this.host.snapOccupant(occupantId, cell)
      return
    }
    for (const [occupantId, cell] of cells) {
      if (this.operations.has(occupantId)) continue
      this.startOperation(new Map([[occupantId, cell]]), onComplete => this.host.animateOccupant(occupantId, cell, moveDuration, onComplete))
    }
  }

  private maybePresentTerminal(): void {
    const snapshot = this.snapshot
    if (!snapshot || snapshot.game.status === 'playing') return
    if (this.suspended || this.disposed) return
    if (this.operations.size > 0 || this.effects.size > 0) return
    if (this.terminal?.generation === this.generation && this.terminal.status === snapshot.game.status) return
    this.terminal = { generation: this.generation, status: snapshot.game.status }
    this.host.terminalPresented(this.generation, snapshot.game.status)
  }

  private cancelOccupant(occupantId: number): void {
    const operation = this.operations.get(occupantId)
    if (operation) this.cancelOperation(operation)
  }

  private cancelOperation(operation: OwnedOperation): void {
    if (!operation.active) return
    operation.active = false
    operation.handle.cancel()
    for (const occupantId of operation.destinations.keys()) {
      if (this.operations.get(occupantId) === operation) this.operations.delete(occupantId)
    }
  }

  private cancelAll(): void {
    for (const operation of new Set(this.operations.values())) this.cancelOperation(operation)
    for (const handle of this.effects) handle.cancel()
    this.effects.clear()
  }

  private setReducedMotion(reduced: boolean): void {
    if (this.disposed || this.reducedMotion === reduced) return
    this.reducedMotion = reduced
    if (!reduced) return
    this.cancelAll()
    if (this.suspended) return
    this.reconcile('snap')
    this.maybePresentTerminal()
  }
}

let activeDriver: PresentationDriver | null = null

export function setActivePresentationDriver(driver: PresentationDriver | null): void {
  activeDriver = driver
}

export function getActivePresentationDriver(): PresentationDriver | null {
  return activeDriver
}

export function suspendActivePresentation(): void {
  activeDriver?.suspend()
}

export function resumeActivePresentation(): void {
  activeDriver?.resume()
}
```

**Validation**

- Run `pnpm typecheck`. Expected: exit code `0`.
- Run `rg -n "export class PresentationDriver|suspend\\(\\): void|resume\\(\\): void|export function suspendActivePresentation|export function resumeActivePresentation" src/presentation/driver.ts`. Expected: matches for the class, both methods and both lifecycle functions.
- After step 4 registers the driver, run `pnpm dev`, open the browser console and call `getActivePresentationDriver()?.suspend()` during a fall animation. Expected: the sprite motion pauses. Call `getActivePresentationDriver()?.resume()`. Expected: stale motion ends, sprites snap to authoritative cells and any pending log events are consumed.

### 4. Integrate the driver into `PixiBoard`

**Files**

- `Modify: src/PixiBoard.tsx`

**Changes**

- Replace the presentation-array comparison, `pendingPresentation`, `swapTimeline` and `visibilityChanged` listener with `PresentationDriver`.
- Keep `sprites` keyed by occupant ID. Remove `tween` and `destination` fields from each sprite record. GSAP handles are owned by `PresentationDriver`.
- Implement `PresentationHost`:
  - `reconcile()` destroys sprites absent from the authoritative board, updates background, blockers, selection and appearance, creates missing sprites, and renders. New sprites for `moving` occupants start one cell above the destination.
  - `snapOccupant()` uses `gsap.set()` and renders.
  - `animateOccupant()` returns `null` when the sprite is already within `0.5` pixels of the cell center, otherwise starts a `0.14` s tween and returns its handle.
  - `animateSwap()` animates accepted swaps to the opposite cells in `0.12` s. A rejected swap animates out in `0.12` s and returns home in `0.12` s.
  - `showEffect()` renders damage and special graphics with effect handles whose `cancel()` kills the tween and destroys the graphic.
  - `terminalPresented()` calls the latest `onTerminalPresented` prop.
- Make `referenceAt(index)` read only `latestRef.current.game` and `latestRef.current.moving`. Reject non-playing status, absent candy, `armed`, moving occupants and overlaid cells. Do not inspect sprites or timelines.
- Register the driver with `setActivePresentationDriver()` after Pixi initialization. On cleanup, clear only this driver, call `driver.dispose()`, destroy remaining graphics and destroy the Pixi application.

**Code shape**

`src/PixiBoard.tsx` (complete replacement):

```tsx
import { gsap } from 'gsap'
import { Application, Graphics, Rectangle } from 'pixi.js'
import { useEffect, useRef } from 'react'

import { type Color, type Game, size } from './domain/core'
import type { OccupantReference, SwapCommand } from './domain/interaction'
import type { PresentationEffectEvent, PresentationLog, PresentationSwapEvent } from './domain/presentation'
import { type AnimationHandle, getActivePresentationDriver, PresentationDriver, type PresentationHost, type PresentationSnapshot, setActivePresentationDriver } from './presentation/driver'

const cellSize = 64, extent = size * cellSize
const palette: Record<Color, number> = { red: 0xe83c53, blue: 0x3297ee, green: 0x45b953, yellow: 0xffd13b, purple: 0xa450d7, orange: 0xff922f }
type Props = Readonly<{ presentation: PresentationLog; attempt: number; game: Game; moving: ReadonlySet<number>; selected: OccupantReference | null; onPress: (reference: OccupantReference) => void; onSwap: (command: SwapCommand) => void; onTerminalPresented: (attempt: number, status: Game['status']) => void }>
export function PixiBoard(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null), latestRef = useRef(props), updateRef = useRef<(() => void) | null>(null)
  useEffect(() => { latestRef.current = props; updateRef.current?.() }, [props])
  useEffect(() => {
    const element = hostRef.current
    if (!element) return
    const app = new Application(), background = new Graphics(), blockers = new Graphics()
    const sprites = new Map<number, { graphic: Graphics; appearance: string }>()
    const effectGraphics = new Set<Graphics>()
    const lifecycle = { disposed: false }
    let initialized = false
    let driver: PresentationDriver | null = null
    const render = () => { if (!lifecycle.disposed && !document.hidden) app.render() }
    const center = (index: number) => ({ x: index % size * cellSize + 32, y: Math.floor(index / size) * cellSize + 32 })
    const animationHandle = (animation: gsap.core.Tween | gsap.core.Timeline): AnimationHandle => ({
      pause: () => { animation.pause() },
      resume: () => { animation.resume() },
      cancel: () => { animation.kill() },
    })
    const host: PresentationHost = {
      reconcile(snapshot: PresentationSnapshot) {
        background.clear(); blockers.clear()
        const ids = new Set<number>()
        for (const candy of snapshot.game.board) if (candy) ids.add(candy.id)
        for (const [id, sprite] of sprites) if (!ids.has(id)) { sprite.graphic.destroy(); sprites.delete(id) }
        snapshot.game.level.topology.playable.forEach((playable, index) => {
          if (!playable) return
          const x = index % size * cellSize, y = Math.floor(index / size) * cellSize
          background.roundRect(x + 3, y + 3, 58, 58, 8).fill({ color: snapshot.game.jelly[index] ? 0x7be6ef : 0xffffff, alpha: snapshot.game.jelly[index] ? 0.6 : 0.15 })
          if (snapshot.game.chocolate[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 6).fill(0x653a24)
          if (snapshot.game.frosting[index]) blockers.roundRect(x + 6, y + 6, 52, 52, 9).fill(0xffefd9).stroke({ color: 0xb88b72, width: (snapshot.game.frosting[index] ?? 0) * 2 })
          if (snapshot.game.overlay[index]) blockers.roundRect(x + 5, y + 5, 54, 54, 8).stroke({ color: 0x9deaff, width: (snapshot.game.overlay[index] ?? 0) * 3 })
          if (snapshot.selected?.index === index && snapshot.game.board[index]?.id === snapshot.selected.id) blockers.roundRect(x + 2, y + 2, 60, 60, 8).stroke({ color: 0xffffff, width: 3 })
        })
        snapshot.game.board.forEach((candy, index) => {
          if (!candy) return
          const x = index % size * cellSize + 32, y = Math.floor(index / size) * cellSize + 32
          const appearance = `${candy.color}:${candy.special}:${candy.licorice}:${candy.armed}`
          let sprite = sprites.get(candy.id)
          if (!sprite) {
            const graphic = new Graphics()
            graphic.position.set(x, snapshot.moving.has(candy.id) ? y - cellSize : y)
            sprite = { graphic, appearance: '' }
            sprites.set(candy.id, sprite)
            app.stage.addChild(graphic)
          }
          const graphic = sprite.graphic
          if (sprite.appearance !== appearance) {
            graphic.clear().roundRect(-24, -24, 48, 48, 14).fill(candy.licorice ? 0x24202b : palette[candy.color])
            if (candy.licorice) graphic.circle(0, 0, 15).stroke({ color: 0x777777, width: 5 })
            if (candy.special === 'horizontal' || candy.special === 'vertical') for (const offset of [-12, 0, 12]) { if (candy.special === 'horizontal') graphic.rect(-21, offset - 3, 42, 6).fill(0xffffff); else graphic.rect(offset - 3, -21, 6, 42).fill(0xffffff) }
            if (candy.armed) graphic.circle(0, 0, 20).stroke({ color: 0xffdd44, width: 4 })
            if (candy.special === 'wrapped' || candy.armed) graphic.rect(-5, -24, 10, 48).fill(0xffffff).rect(-24, -5, 48, 10).fill(0xffffff)
            if (candy.special === 'bomb') graphic.circle(0, 0, 23).fill(0x51311e).circle(-8, -8, 4).fill(0xffdd44).circle(9, 6, 4).fill(0x55ccff)
            if (candy.special === 'fish') graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
            sprite.appearance = appearance
          }
        })
        app.stage.setChildIndex(blockers, app.stage.children.length - 1)
        for (const graphic of effectGraphics) app.stage.setChildIndex(graphic, app.stage.children.length - 1)
        render()
      },
      snapOccupant(occupantId, cell) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return
        const { x, y } = center(cell)
        gsap.set(sprite.graphic, { x, y })
        render()
      },
      animateOccupant(occupantId, cell, duration, onComplete) {
        const sprite = sprites.get(occupantId)
        if (!sprite) return null
        const { x, y } = center(cell)
        if (Math.abs(sprite.graphic.x - x) <= 0.5 && Math.abs(sprite.graphic.y - y) <= 0.5) return null
        const tween = gsap.to(sprite.graphic, { x, y, duration, onUpdate: render, onComplete: () => { render(); onComplete() } })
        return animationHandle(tween)
      },
      animateSwap(event: PresentationSwapEvent, onComplete) {
        const first = sprites.get(event.command.first.id)
        const second = sprites.get(event.command.second.id)
        if (!first || !second) return null
        const firstHome = center(event.command.first.index), secondHome = center(event.command.second.index)
        const firstOther = center(event.command.second.index), secondOther = center(event.command.first.index)
        const timeline = gsap.timeline({ onUpdate: render, onComplete: () => { render(); onComplete() } })
        timeline.to(first.graphic, { ...firstOther, duration: 0.12 }, 0).to(second.graphic, { ...secondOther, duration: 0.12 }, 0)
        if (!event.accepted) timeline.to(first.graphic, { ...firstHome, duration: 0.12 }, 0.12).to(second.graphic, { ...secondHome, duration: 0.12 }, 0.12)
        return animationHandle(timeline)
      },
      showEffect(event: PresentationEffectEvent, onComplete) {
        const graphic = new Graphics()
        let duration = 0.22
        let destination: { x: number; y: number } | undefined
        if (event.kind === 'damage') {
          for (const index of event.cells) { const { x, y } = center(index); graphic.circle(x, y, 22).fill({ color: 0xffffff, alpha: 0.65 }) }
          duration = 0.1
        } else {
          const { x, y } = center(event.anchor)
          if (event.special === 'horizontal') graphic.rect(0, y - 9, extent, 18).fill(0xffffff)
          else if (event.special === 'vertical') graphic.rect(x - 9, 0, 18, extent).fill(0xffffff)
          else if (event.special === 'fish') {
            graphic.position.set(x, y)
            graphic.ellipse(0, 0, 17, 10).fill(0xffffff).poly([-13, 0, -23, -10, -23, 10]).fill(0xffffff)
            destination = center(event.target ?? event.anchor)
            duration = 0.45
          } else {
            graphic.circle(x, y, event.special === 'bomb' ? 100 : 86).fill({ color: 0xffdc70, alpha: 0.5 }).stroke({ color: 0xffffff, width: 5 })
            duration = 0.25
          }
        }
        app.stage.addChild(graphic)
        effectGraphics.add(graphic)
        const tween = gsap.to(graphic, { ...destination, alpha: 0, duration, onUpdate: render, onComplete: () => { effectGraphics.delete(graphic); graphic.destroy(); render(); onComplete() } })
        return {
          pause: () => { tween.pause() },
          resume: () => { tween.resume() },
          cancel: () => { tween.kill(); effectGraphics.delete(graphic); graphic.destroy(); render() },
        }
      },
      terminalPresented(attempt, status) {
        latestRef.current.onTerminalPresented(attempt, status)
      },
    }
    function referenceAt(index: number): OccupantReference | null {
      const { game, moving } = latestRef.current
      const candy = game.board[index]
      if (game.status !== 'playing' || !candy || candy.armed || moving.has(candy.id) || game.overlay[index]) return null
      return { index, id: candy.id }
    }
    void (async () => {
      try { await app.init({ width: extent, height: extent, background: 0x79577e, antialias: true, autoStart: false, sharedTicker: false }) } catch (error) { if (!lifecycle.disposed) element.textContent = 'Renderer initialization failed: ' + String(error); return }
      initialized = true
      if (lifecycle.disposed) { app.destroy(true, { children: true }); return }
      element.appendChild(app.canvas); app.canvas.style.width = '100%'; app.canvas.style.touchAction = 'none'; app.canvas.style.display = 'block'
      app.stage.addChild(background, blockers); app.stage.eventMode = 'static'; app.stage.hitArea = new Rectangle(0, 0, extent, extent)
      let origin: { x: number; y: number; reference: OccupantReference; pointerId: number } | null = null
      app.stage.on('pointerdown', event => {
        const { x, y } = event.global
        if (origin || x < 0 || y < 0 || x >= extent || y >= extent) return
        const reference = referenceAt(Math.floor(y / cellSize) * size + Math.floor(x / cellSize))
        if (reference) origin = { x, y, reference, pointerId: event.pointerId }
      })
      app.stage.on('pointerup', event => {
        if (!origin || origin.pointerId !== event.pointerId) return
        const start = origin; origin = null
        const dx = event.global.x - start.x, dy = event.global.y - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < cellSize / 3) { latestRef.current.onPress(start.reference); return }
        const horizontal = Math.abs(dx) >= Math.abs(dy), index = start.reference.index + (horizontal ? Math.sign(dx) : Math.sign(dy) * size)
        if (index < 0 || index >= size * size || (horizontal && Math.floor(index / size) !== Math.floor(start.reference.index / size))) return
        const second = referenceAt(index)
        if (second) latestRef.current.onSwap({ first: start.reference, second })
      })
      app.stage.on('pointerupoutside', () => { origin = null }); app.stage.on('pointercancel', () => { origin = null })
      const created = new PresentationDriver(host)
      driver = created
      setActivePresentationDriver(created)
      updateRef.current = () => {
        const current = latestRef.current
        created.update({ generation: current.attempt, log: current.presentation, snapshot: { game: current.game, moving: current.moving, selected: current.selected } })
      }
      updateRef.current()
    })()
    return () => {
      lifecycle.disposed = true
      if (driver) {
        if (getActivePresentationDriver() === driver) setActivePresentationDriver(null)
        driver.dispose()
      }
      updateRef.current = null
      for (const graphic of effectGraphics) graphic.destroy()
      effectGraphics.clear()
      for (const sprite of sprites.values()) sprite.graphic.destroy()
      sprites.clear()
      if (initialized) app.destroy(true, { children: true })
    }
  }, [])
  return <div ref={hostRef} aria-label="Candy game board" />
}
```

**Validation**

- Run `rg -n "swapTimeline|pendingPresentation|lastPresentation|visibilityChanged" src/PixiBoard.tsx`. Expected: no matches.
- Run `rg -n "PresentationDriver|setActivePresentationDriver|referenceAt|animateOccupant|animateSwap|showEffect|reconcile" src/PixiBoard.tsx`. Expected: matches for driver integration, authoritative reference lookup and host animation callbacks.
- After step 6 supplies the new props, run `pnpm typecheck` and `pnpm build`. Expected: exit code `0` for both commands.
- Run the Verification scenario `Independent swap during animation` in `pnpm dev`. Expected: the swipe submits immediately, the accepted swap resolves and the move count decreases by one.

### 5. Make machine selection and input authority explicit

**Files**

- `Modify: src/machine/game-machine.ts`

**Changes**

- Add `selectable(resolution, reference)` using authoritative board, status, arm state, moving set and overlay. Do not inspect presentation state.
- In `PRESS`, reject terminal status. If the stored `selected` reference is no longer selectable, treat the selection as absent before handling the new press. Preserve special tap submission and toggle-off behavior.
- In `TICK`, clear `selected` when the advanced authoritative state makes the selected reference invalid.
- Keep `submit()` and `SWAP` processing immediate at `resolution.queue.tick`. Keep `RESTART` resetting `resolution`, `selected` and incrementing `generation`.

**Code shape**

`src/machine/game-machine.ts` (complete replacement):

```ts
import { assign, setup } from 'xstate'

import { createGame } from '../domain/core'
import { gameplayRules } from '../domain/gameplay-rules'
import type { OccupantReference, SwapCommand } from '../domain/interaction'
import { advanceResolution, createResolution, enqueueCommand, type Resolution } from '../domain/resolution'
import type { Level } from '../levels/schema'

type Context = { resolution: Resolution; selected: OccupantReference | null; generation: number }
type Event = { type: 'SWAP'; command: SwapCommand } | { type: 'PRESS'; reference: OccupantReference } | { type: 'TICK' } | { type: 'RESTART'; seed: number }

function submit(resolution: Resolution, command: SwapCommand): Resolution {
  return advanceResolution(enqueueCommand(resolution, command), resolution.queue.tick, gameplayRules)
}

function selectable(resolution: Resolution, reference: OccupantReference): boolean {
  const occupant = resolution.game.board[reference.index]
  return resolution.game.status === 'playing' && !!occupant && !occupant.armed && occupant.id === reference.id && !resolution.moving.has(reference.id) && !resolution.game.overlay[reference.index]
}

export const gameMachine = setup({ types: { context: {} as Context, events: {} as Event, input: {} as Level } }).createMachine({
  context: ({ input }) => ({ resolution: createResolution(createGame(Date.now(), input)), selected: null, generation: 0 }),
  on: {
    RESTART: { actions: assign(({ context, event }) => ({ resolution: createResolution(createGame(event.seed, context.resolution.game.level)), selected: null, generation: context.generation + 1 })) },
    TICK: { actions: assign(({ context }) => {
      const resolution = advanceResolution(context.resolution, context.resolution.queue.tick + 1, gameplayRules)
      const selected = context.selected && selectable(resolution, context.selected) ? context.selected : null
      return { resolution, selected }
    }) },
    SWAP: { actions: assign(({ context, event }) => ({ resolution: submit(context.resolution, event.command), selected: null })) },
    PRESS: { actions: assign(({ context, event }) => {
      const { resolution, selected } = context
      const reference = event.reference
      const occupant = resolution.game.board[reference.index]
      if (!selectable(resolution, reference) || !occupant) return {}
      const active = selected && selectable(resolution, selected) ? selected : null
      if (!active) {
        if (occupant.special) return { resolution: submit(resolution, { first: reference, second: reference }), selected: null }
        return { selected: reference }
      }
      if (active.id === reference.id) return { selected: null }
      return { resolution: submit(resolution, { first: active, second: reference }), selected: null }
    }) },
  },
})
```

**Validation**

- Run `rg -n "function selectable|selectable\(" src/machine/game-machine.ts`. Expected: matches for the helper definition and its `PRESS` and `TICK` calls.
- Run `rg -n "status === 'playing'" src/machine/game-machine.ts`. Expected: a match inside `selectable()`.
- After step 6 updates `GameScreen`, run `pnpm typecheck` and `pnpm lint`. Expected: exit code `0` for both commands.
- Run the Verification scenario `Stale press` in `pnpm dev`. Expected: the stale selection does not pair with the new press, the new press selects the new occupant and no move is spent by a rejected stale command.

### 6. Pass the cumulative log and gate terminal presentation in `GameScreen`

**Files**

- `Modify: src/GameScreen.tsx`

**Changes**

- Pass `presentation={resolution.presentation}` which is now `PresentationLog`, plus `attempt={generation}` and `onTerminalPresented`.
- Store the presented terminal marker as `{ attempt, status }`. Match it against the current `generation` and `game.status` before showing the victory overlay or final status text.
- Treat `game.status === 'failed'` as immediately presented so the failure message stays visible even if the renderer fails.
- Keep the 100 ms `TICK` timer, its `!document.hidden` guard and the authoritative `onWin(level.id)` effect.
- Keep the PixiBoard key by `generation` so a restart remounts the scene and driver.
- Show `Resolving...` while a won or lost status is waiting for terminal presentation.

**Code shape**

`src/GameScreen.tsx` (complete replacement):

```tsx
import './game.css'

import { useMachine } from '@xstate/react'
import { useEffect, useState } from 'react'

import type { Game } from './domain/core'
import type { Level } from './levels/schema'
import { gameMachine } from './machine/game-machine'
import { PixiBoard } from './PixiBoard'

export function GameScreen({ level, onWin, onExit, onNext }: { level: Level; onWin: (id: string) => void; onExit: () => void; onNext?: () => void }) {
  const [snapshot, send] = useMachine(gameMachine, { input: level })
  const { resolution, selected, generation } = snapshot.context
  const { game, moving, queue } = resolution
  const busy = moving.size > 0 || queue.pending.length > 0
  const [presented, setPresented] = useState<Readonly<{ attempt: number; status: Game['status'] }> | null>(null)
  const terminalPresented = game.status === 'failed' || (presented !== null && presented.attempt === generation && presented.status === game.status)
  useEffect(() => {
    if (!busy || game.status !== 'playing') return
    const timer = window.setInterval(() => { if (!document.hidden) send({ type: 'TICK' }) }, PRESENTATION_TIMING.domainTickMilliseconds)
    return () => window.clearInterval(timer)
  }, [busy, game.status, send, generation])
  useEffect(() => { if (game.status === 'won') onWin(level.id) }, [game.status, level.id, onWin])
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
    <div className="hud"><span>Moves: {game.moves}</span><span>{level.targetColor} candies left: {game.remaining}</span><span>Jelly: {game.jelly.reduce((sum, layers) => sum + layers, 0)}</span><span>Frosting: {game.frosting.reduce((sum, layers) => sum + layers, 0)}</span></div>
    <div className="board-shell">
      <PixiBoard key={generation} presentation={resolution.presentation} attempt={generation} game={game} moving={moving} selected={game.status === 'playing' ? selected : null} onSwap={command => send({ type: 'SWAP', command })} onPress={reference => send({ type: 'PRESS', reference })} onTerminalPresented={(attempt, presentedStatus) => setPresented({ attempt, status: presentedStatus })} />
      {terminalPresented && game.status === 'won' && <section className="victory" role="status"><h2>Level complete!</h2><p>All objectives completed</p><strong>{game.moves} moves remaining</strong>{onNext && <button className="next-level" onClick={onNext}>Next level</button>}<div><button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Replay</button> <button onClick={onExit}>Campaign</button></div></section>}
    </div>
    <p role="status">{status}</p>
    <button onClick={() => send({ type: 'RESTART', seed: Date.now() })}>Restart</button><p><a href="?evidence">Mechanical evidence workbench</a></p>
  </main>
}
```

**Validation**

- Run `pnpm typecheck`, `pnpm lint` and `pnpm build`. Expected: exit code `0` for all three commands.
- Run `rg -n "key=\{generation\}|attempt=\{generation\}|onTerminalPresented|terminalPresented" src/GameScreen.tsx`. Expected: matches for the remount key, attempt prop, callback wiring and terminal gate.
- Run the Verification scenario `Terminal barrier` in `pnpm dev`. Expected: input stops immediately, the victory overlay appears only after `Resolving...` clears, pending animations finish first and `onWin(level.id)` runs once.
- Run the Verification scenario `Replay during animation` in `pnpm dev`. Expected: old sprites and handles dispose, generation increases by one and no prior-attempt event replays.

## Invariants

- Domain outcomes and logical tick advancement never depend on GSAP callbacks, renderer state, pointer rendering, tab visibility or animation duration.
- Package 01 direct and adjacent damage contracts remain intact. `DamageEffect` keeps `cells` and optional `adjacent`, `matchDamageEffect()` remains the match damage source, `applyDamage()` receives `DamageEffect` values and `executeEffects()` keeps its package 02 `(initial, initialEffects, initialWave)` signature and returned `wave`.
- Package 02 match-wave contracts remain intact. `Resolution` always has `wave: WaveState`. Effect events carry `waveId`, match events carry optional `preferredAnchors`, effect processing calls `activateStoredWave()`, command and match resolution store updated waves, creation IDs stay protected, activation IDs stay deduplicated and `evaluateTerminal()` clears waves. Package 03 changes presentation appends only.
- `Resolution.presentation` events have contiguous sequences `0..nextSequence-1` within one attempt. `events[index].sequence === index` and `events.length === nextSequence` for every stored log.
- `advanceResolution()` never removes presentation events from `resolution.presentation`. Only `createResolution()` creates an empty log.
- `PresentationDriver` consumes each sequence at most once and never skips a sequence. Under reduced motion it consumes sequences without creating visual animations.
- Sprite identity is the domain occupant ID. Cell changes retarget the existing occupant sprite and never create a second sprite for the same occupant.
- At most one active `OwnedOperation` exists per occupant ID. Starting a swap or movement cancels that occupant's prior handle. A shared swap operation is cancelled as a unit for both participants.
- Cancelling or replacing an operation does not cancel animations owned by other occupants.
- `referenceAt()`, `selectable()` and `validateCommand()` read authoritative domain state. They never read sprites, GSAP timelines, `PresentationLog` consumption state or suspended state.
- `suspend()` and `resume()` are idempotent. While suspended, no handle advances, no event is consumed and no terminal notification fires.
- The driver notifies terminal presentation at most once per `{ generation, status }`.
- Every handler produced by an animation is paused during suspension, killed on cancellation or disposal, and removed from `PixiBoard` and GSAP ownership.
- A restart creates a new attempt generation and empty presentation log. No event from a prior attempt reaches the new `PresentationDriver`.

## Edge cases and failure behavior

- **React coalesces a swap and subsequent tick into one render:** the current snapshot carries the full cumulative log. The driver consumes all unseen sequences from its cursor in order.
- **Swap accepted and damage removes a participant in the same tick:** the swap operation starts first from sequence order. Reconciliation sees the participant absent from the authoritative board, cancels the shared swap operation and destroys the sprite. Damage effects still run as independent handles.
- **Swap rejected:** the swap event still animates out and back when both sprites exist. Reconciliation keeps the operation active because its destinations equal the unchanged authoritative cells. The move counter and seed remain unchanged by domain rules.
- **Transport moves an occupant during its swap or movement animation:** reconciliation compares authoritative cell to operation destination. A mismatch cancels the stale handle and starts a per-occupant move or snap.
- **Two occupants move concurrently:** each owns a separate operation and handle. Completion of one does not block or cancel the other.
- **Pointer down on a sprite mid-animation:** `referenceAt()` accepts the authoritative occupant when the occupant is settled logically and not moving. The machine validates at execution. No timeline check rejects the press.
- **Pointer press becomes stale before the second press or swipe release:** `PRESS` treats stale `selected` as absent. `SWAP` and domain `validateCommand()` reject stale ids at execution without spending a move or consuming randomness.
- **Pointer press or swipe after terminal status:** `referenceAt()` returns `null`. The machine also rejects `PRESS` for non-playing status and `validateCommand()` rejects commands. Input stops at authoritative terminal status, not at animation completion.
- **Tab hidden or `suspendActivePresentation()` called during animations:** `suspend()` pauses every operation and effect handle. Updates received while suspended do not consume events or change sprites. `resume()` kills stale handles, snaps to the latest authoritative snapshot, then consumes pending events and checks terminal presentation.
- **Page hidden without package 08 integration yet:** the existing `GameScreen` timer guard prevents new domain ticks while `document.hidden`. Package 08 owns lifecycle calls to the driver.
- **Reduced motion enabled at start:** the driver consumes events and renders authoritative snaps only. Transient effects and swaps do not animate. Terminal notification occurs after the log is consumed and reconciliation completes.
- **Reduced motion toggled during an animation:** the media-query listener cancels active handles, snaps sprites to authoritative cells and may present terminal immediately if handles are now empty.
- **Terminal status reached while animations run:** the victory overlay and final status text wait for `terminalPresented`. The domain stops accepting commands immediately. `onWin(level.id)` fires from authoritative status.
- **Final move resolves to won and loss concurrently:** `evaluateTerminal()` in `src/domain/gameplay-rules.ts` decides win before loss. Presentation receives the single authoritative terminal status.
- **Engine failure (`status === 'failed'`):** the failure message presents immediately. The driver still consumes the log, reconciles and cancels cleanly on restart. Restart creates a fresh attempt.
- **Restart during animations:** `key={generation}` unmounts the old `PixiBoard`. The old driver disposes all handles and unregisters itself if still active. The new board starts with an empty log and `consumedSequence = -1`.
- **Renderer initialization failure:** `PixiBoard` retains the existing visible message `Renderer initialization failed: ...`. No driver is registered. Restart or exit disposes the component.
- **Effect graphic missing or no swap sprites:** the host returns `null`. The driver has no handle to own and reconciliation still updates authoritative sprites. Terminal presentation is not blocked by a missing visual.
- **Log regression within one attempt or sequence gap:** the driver throws `Presentation log regressed within attempt`, `Presentation log length does not match nextSequence` or `Presentation sequence gap`. The failure is explicit instead of silently dropping events. A restart creates a fresh attempt.
- **Two occupant references with the same id in a malformed swap payload:** domain emission excludes same-index swaps. The driver map overwrites with the same operation reference, and reconciliation still uses authoritative occupant IDs. No special branch is required.

## Verification

Run these repository commands after applying the changes:

- `pnpm typecheck` — expected exit code `0`.
- `pnpm lint` — expected exit code `0` with zero warnings.
- `pnpm build` — expected exit code `0`, including `tsc --noEmit` and Vite build.

Manual scenarios with `pnpm dev`:

1. **Cascade event burst:** make a move that starts a multi-step cascade. Observe that every clear flash and special effect appears in order, including cascades whose events arrive between 100 ms ticks. No clear or special effect is missing.
2. **Independent swap during animation:** start a cascade with falling candies, then swipe two settled candies in an unaffected row before the fall completes. Expected: the swipe submits without waiting for the first cascade presentation. Accepted swaps resolve in the domain and the move count decreases by one. Moving occupants do not accept swaps until settled.
3. **Animation cancellation:** trigger a swap that creates a special whose blast or transport moves one participant before the swap timeline finishes. Expected: only that participant's stale animation cancels, both sprites land on authoritative cells, and other sprites continue independently.
4. **Stale press:** select a candy, let a cascade remove or move it, then press another candy. Expected: the stale selection does not pair with the new press. The new press selects the new occupant. No move is spent by a rejected stale command.
5. **Rapid special activation:** swipe a combination that emits multiple special and damage events in one tick. Expected: all effect graphics appear, no sequence is dropped, and the board settles to the final authoritative `game.board`.
6. **Suspend and resume:** while a fall or swap animates, switch away from the tab or call `suspendActivePresentation()` from the browser console through the module integration in package 08. Expected: animations pause. On return or `resumeActivePresentation()`, stale animations cancel, sprites snap to authoritative cells, unseen events are consumed, and terminal presentation follows if applicable.
7. **Reduced motion:** enable the OS reduced-motion preference or emulate `prefers-reduced-motion: reduce`. Make swaps, special activations and cascades. Expected: no movement tweens, no swap tweens and no transient effect graphics. Sprites snap to authoritative cells. The terminal overlay appears after the log is consumed.
8. **Terminal barrier:** make the final winning move with a long cascade. Expected: the board blocks input immediately after the domain status becomes `won`. The victory overlay appears only after `Resolving...` and all pending effect and occupant animations finish. `onWin(level.id)` runs once from the authoritative win. For an out-of-moves loss, the final status text waits for the same barrier.
9. **Terminal with suspended page:** trigger a terminal status and suspend before presentation settles. Expected: no overlay appears while suspended. After resume, pending presentation settles and the overlay appears.
10. **Replay during animation:** press `Replay` or `Restart` while animations run. Expected: old sprites and handles are disposed. The new attempt starts from an empty log with generation plus one. No event from the prior attempt replays.
11. **Reduced motion during animation:** start a move, then toggle reduced motion on. Expected: active handles cancel and sprites snap to authoritative cells.
12. **Headless engine:** open `?editor`, click `Simulate 10 seeds`. Expected: the same deterministic simulation result as before. Presentation logging does not alter seed use or logical outcomes.
13. **Cumulative package 01 and 02 regression:** repeat the adjacent frosting with jelly scenario from package 01 and the creation protection in the current wave scenario from package 02. Expected: adjacent frosting reduces frosting only while jelly stays, and the newly created special survives the same-wave delayed blast. Presentation events for those outcomes appear without gaps and sprites reconcile to the final board.

No new automated tests are added. Repository `AGENTS.md` states that tests are not added unless requested. The manual scenarios above are acceptance evidence for this increment.

## Acceptance criteria

- `pnpm typecheck`, `pnpm lint` and `pnpm build` pass after applying packages 01, 02 and 03 in order.
- Package 01 direct and adjacent fields, `matchDamageEffect()` and `DamageEffect` accounting remain present. Package 02 wave state, `waveId`, `preferredAnchors`, protected creation IDs, activation deduplication, wave storage and `clearWaves()` cleanup remain present and operational. No package 03 replacement reverts package 01 or 02 behavior.
- `Resolution.presentation` is a `PresentationLog` with contiguous, per-attempt, monotonically increasing `sequence` values and logical `tick` values. A `SWAP` followed by multiple rule emissions preserves every event in order.
- `advanceResolution()` does not clear earlier presentation events. Only `createResolution()` creates an empty log.
- `PresentationDriver` consumes every event sequence exactly once and reconciles sprite state to `game.board`.
- `PixiBoard` owns one retained graphic per occupant ID. Per-occupant movement and shared swap operations expose pause, resume and cancel handles. Cancelling an operation affects only its owners.
- No global `swapTimeline` or `pendingPresentation` array comparison remains in `PixiBoard`.
- `referenceAt()` and machine PRESS/SWAP validation read authoritative status, board, moving set, arm state and overlay. They accept settled independent swaps while other animations run.
- The victory overlay and won/lost status text wait for `host.terminalPresented(generation, status)` for the current attempt and status. Input stops immediately at terminal status.
- `PresentationDriver.suspend()` and `resume()` are idempotent. Package 08 can call `suspendActivePresentation()` and `resumeActivePresentation()` without accessing a React ref.
- `prefers-reduced-motion: reduce` suppresses swap, movement and transient effect animations while still consuming event sequences and snapping to authoritative cells.
- The SVG diagram at `docs/diagrams/presentation-flow.svg` is self-contained, has accessible title and description text, and renders with no external resources or scripts.
- The presentation log and terminal contract in Target design matches the final `PixiBoard` props, `GameScreen` gating and authoritative `onWin()` effect. Later package changes can extend terminal content and host callbacks without changing or overriding that contract.

## Known limits and parity evidence

- The mechanical evidence matrix in `docs/research/mechanical-evidence.md` lists C01 concurrent input, C02 cross-region blast and C03 terminal barrier as blocked by controlled King observations. This plan implements the target-contract safety rules as provisional project decisions under the 2026-12-25 maintainer authorization. It does not claim observed King behavior.
- Presentation event ordering is lossless at the event stream and logical tick level. Per-occupant animations use newest-operation-wins cancellation. Visual timings and simultaneous effect overlap are presentation choices, not observed King timing.
- This plan does not define score, stars, `AttemptResult`, reward persistence, boosters or calibration counters. Packages 04, 05 and 06 own those contracts.
- Audio playback is not added here. Package 07 can consume the same sequenced event delivery through a host extension without changing domain state.
- The existing 100 ms tick cadence remains. Package 08 owns page-lifecycle coordination and calls `suspendActivePresentation()` and `resumeActivePresentation()` at visibility and page lifecycle boundaries.
- Renderer initialization failure remains a visible text fallback on the board element rather than a WebGL retry. This preserves current behavior and makes the failure observable.
