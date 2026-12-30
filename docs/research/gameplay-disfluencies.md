# Gameplay interruptions

Reviewed revision `99b0817` on 2026-12-30. Priorities reflect impact on a player, with lost inventory first. Frequency in live play is unknown.

## Reproduced in Chromium

Two Playwright runs used a fresh browser context, Vite development server, a 390 × 540 CSS pixel viewport and temporary campaign progress through level 49 with three of each booster. Both runs reproduced all three issues. The second allowed 900 ms for the opening layout to settle and included a completed Shuffle for comparison.

### 1. Reload can spend Shuffle and undo its effect · High

Open level 50, record the saved board's ordered occupant IDs, confirm Shuffle and reload during the animation. At approximately 70 ms after confirmation the saved Shuffle count had dropped from three to two. Reload restored the original occupant order with two Shuffles left. A second Shuffle allowed to finish reduced the count to one and changed the saved order.

The machine resolves the turn and issues the receipt together. GameScreen forwards the receipt immediately, while its attempt save exits during playback. Overworld persists inventory separately. The same timing gap can affect Hammer and extra moves. A reload during an ordinary turn or a terminal cascade can also restore a stale attempt. Only Shuffle was exercised with reload.

- Trace through [machine](../../src/machine/game-machine.ts#L103), [receipt forwarding](../../src/GameScreen.tsx#L161), [attempt persistence](../../src/GameScreen.tsx#L200) and [campaign storage](../../src/campaign/Overworld.tsx#L74).
- Verify a fix by reloading before, during and after each booster effect. The saved board and inventory should describe the same turn. Repeat on the winning move and verify that the completed attempt stays closed.

### 2. Hammer moves the target as aiming begins · Medium

Open level 50 and toggle Hammer. The settled canvas moved from (12.34, 149.44) to (22.75, 186.73) and shrank from 365.31 to 344.50 pixels square. A player aiming near the top can miss by most of a cell.

The targeting prompt adds a row above the board. The board scales to the remaining height. Storage warnings and booster errors use the same layout.

- See [targeting prompt](../../src/GameScreen.tsx#L317) and [board sizing](../../src/game.css#L132).
- Verify by measuring all four canvas edges while entering, cancelling and confirming targeting on short screens. Keep the prompt visible and the targets stationary.

### 3. Campaign loses the player's place · Medium

Open level 50, return via Campaign and confirm leaving. Level 50's button was at viewport y ≈ 3,659 px. The viewport ended at 540 px. Returning to the same part of the campaign requires several screens of scrolling.

Opening a level replaces the map. Exiting clears the selection and mounts a new scroll region without restoring the previous node or offset.

- See [navigation](../../src/campaign/Overworld.tsx#L88) and [map rendering](../../src/campaign/Overworld.tsx#L155).
- Verify that leaving mid-level or after defeat restores the played node in view and returns keyboard focus. After victory check the newly available level too.

## Additional findings from code inspection

These paths have reproduction steps for follow-up. Timing and visual impact still need browser checks.

### 4. Final counters and outcome can precede their cause · Medium

Trigger a long chain that finishes the last objective. Compare the first changed score, objective checkmark and completion banner with the frame that clears the final target. The machine installs the resolved game before playback. The HUD reads that game directly and a pending banner exposes the outcome during playback. A long cascade can therefore show completion while the target is still visible.

- See [turn resolution](../../src/machine/game-machine.ts#L68), [HUD](../../src/GameScreen.tsx#L298) and [pending banner](../../src/GameScreen.tsx#L362).
- Verify that visible counter changes follow their corresponding events and the outcome appears after the decisive event. Save progress from the authoritative outcome immediately.

### 5. Tapping a distant candy clears selection · Medium

Tap one candy, then another several cells away, then a neighbor of the second. The second tap attempts a swap, clears selection and enters presentation. Adjacency validation rejects that pair. The third tap starts a fresh selection, so the intended swap needs another tap.

- See [PRESS handler](../../src/machine/game-machine.ts#L82) and [adjacency validation](../../src/domain/interaction.ts#L36).
- Verify that a distant tap transfers selection, a repeated tap deselects and an adjacent invalid swap still gives feedback.

### 6. Cancelling Hammer can revive an old selection · Medium

Select a candy, toggle Hammer on and off, then tap a neighbor of the original candy. Targeting hides the selection by passing null to the renderer. The toggle only updates local targeting state. The original selection can return and the next tap can spend a move.

- See [Hammer toggle](../../src/GameScreen.tsx#L266), [selection display](../../src/GameScreen.tsx#L329) and [tap handling](../../src/machine/game-machine.ts#L82).
- Verify that cancelling targeting leaves a predictable selection state, including after cancelling the spend dialog.

### 7. A failed renderer leaves the board without a recovery action · Medium

Simulate Pixi startup failure. The catch handler writes the raw initialization error into the board host. The game can still have playing status, so the Board unavailable result and its Retry action never appear. The toolbar restart discards the attempt.

- See [initialization failure](../../src/PixiBoard.tsx#L235) and [result gating](../../src/GameScreen.tsx#L134).
- Verify recovery by retrying renderer initialization with the existing board, moves and inventory after a transient failure.

## Resolution (2026-12-30)

All seven findings were addressed and verified in Chromium at 390 × 540 CSS pixels:

1. **Reload consistency:** attempt saves and booster receipts are persisted synchronously from the authoritative turn state (no presentation-busy guard), and wins persist/clear the attempt immediately. Reloading during Shuffle preserved the shuffled board with two Shuffles left; reloading after a winning Hammer kept the level completed and the attempt closed.
2. **Stationary targeting:** all transient prompts, warnings and booster errors share a fixed-height notice slot. Hammer prompt, cancel, target dialog and dialog-cancel kept the canvas at identical coordinates and size.
3. **Campaign place restoration:** `Overworld` records the open level and scroll offset, restores the played node and focus on return, and focuses the newly available next level after victory (including resumed attempts).
4. **Presentation-aligned HUD and outcome:** `GameScreen` renders HUD counters, objectives and stars from the renderer's presented `RecordingState` after `hud` operations. Observed HUD counters stayed unchanged until the decisive event (~1.1 s in the verified Hammer win), and the victory overlay appeared only afterward (~1.35 s).
5. **Distant tap:** tapping a non-adjacent second candy transfers selection; the next neighbor tap starts the swap. Repeated taps still deselect and adjacent invalid swaps still present feedback.
6. **Hammer selection:** entering Hammer targeting clears the machine selection; cancelling targeting or the spend dialog does not revive it.
7. **Renderer recovery:** startup failure exposes `Board unavailable` with a `Retry` action that remounts Pixi without restarting the level. After a simulated transient WebGL failure, Retry restored the same attempt board, 25 moves and three Hammer boosters.
