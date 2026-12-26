# Level difficulty assessment

## Purpose

The calibration report answers two practical questions for a level:

1. How often does a representative player solve it?
2. How many plays should it take before a solve?

It also surfaces structural checks that explain why a level is hard. Reports are advisory: they never edit a level, and the thresholds below are product-tuning guidance, not verified King behaviour.

## Run it

- `pnpm difficulty` prints the default campaign report (20 calibration + 20 evaluation attempts per level).
- `pnpm difficulty -- --runs 100` uses 100 attempts per split for stronger estimates.
- `pnpm difficulty -- --out /tmp/difficulty.json` also writes the full structured report.
- In the editor (`?editor`), the **Level structure** section updates with the edited board, and **Run calibration** displays attempts per solve and objective completion for both splits.

The CLI and editor use the same domain engine and visible-state greedy agent. Calibration seeds start at `level.seed`; evaluation seeds start at `level.seed + 1_000_000`, so the two ranges are disjoint.

## Metrics

### Win rate and attempts per solve

For each split, `runs` independent seeded attempts produce `wins` and `winRate = wins / runs`.

- `meanAttemptsPerWin = runs / wins = 1 / winRate` estimates the average number of independent plays per solve, including the winning play. A 25% win rate is about 4 attempts per solve; a 50% win rate is about 2.
- If `wins === 0`, `meanAttemptsPerWin` is `null` and the UI/CLI displays `No win` / `none`. A zero-win sample does not prove impossibility; it only says no solve was observed in that many runs. Increase `--runs` before drawing a hard conclusion.
- Compare calibration and evaluation results. A large disagreement means the estimate is noisy or the policy/level is sensitive to the seeded board; raise the run count.
- Attempts are assumed independent because each simulated attempt starts a fresh seeded board. The estimate is a population average for the greedy policy, not a prediction for a specific skilled human.

### Progress and pressure

- `meanObjectiveCompletion = 1 - meanObjectiveShortfall / objectiveTotal`, where `objectiveTotal = targetCount + jelly layers + frosting layers`. This is comparable across levels with different objective types and sizes.
- `meanObjectiveShortfall` is the raw remaining objective units per attempt.
- `meanMovesUsed`, `meanScore`, and `meanStars` measure efficiency and scoring.
- `meanShuffles` counts deadlock shuffles per attempt. Many shuffles relative to moves (for example, more than one shuffle per three moves) is a warning that the playable geometry has too few legal match regions.

### Structural diagnostics

`analyzeLevelStructure` in `src/simulation/difficulty.ts` inspects the static board before any simulation:

- `components` and `smallestComponent`: 4-connected playable regions and the smallest region size. Swaps and normal matches cannot cross a void gap.
- `lineMatchableCells`: cells in a horizontal or vertical contiguous playable run of at least 3 cells.
- `squareMatchableCells`: cells in a 2x2 playable block.
- `matchableCells`: union of those two sets.
- `jellyCells`, `jellyCellsOnLines`, `jellyCellsRequiringSpecials`: jelly cells on 3-match lines, and jelly cells outside both normal-match sets. Cells requiring specials can only be cleared by stripes, wrapped/bomb blasts, fish, or combinations.
- `frostingCellsRequiringSpecials`: frosting cells that are neither in a normal-match cell nor orthogonally adjacent to one.
- `objectivePerMove` and `colors`: objective density per move and active colour count.

These are geometry warnings, not a solvability proof. They ignore colour availability, blockers and special interactions, and fish can target jelly anywhere. Still, a jelly cell outside every normal-match line and 2x2 square is a strong signal to redesign the shape or objective before trusting a low simulated win rate.

## How to read the results

Use this checklist when tuning:

1. **Structural warnings first.** Disconnected regions or jelly/frosting requiring specials should be explained or removed before tuning move counts. Increasing moves alone often does not fix unreachable cells.
2. **Look at attempts per solve on both splits.** Starting points for early campaign levels are roughly 1-2 attempts per solve; mid/late levels can aim higher, but zero observed wins in 100 runs or an estimate above roughly 10 attempts deserves review. Treat these as starting points, not parity targets.
3. **Use objective completion and shortfall to see how close failures are.** A level where failures consistently leave 40-50% of objectives is a structural problem; failures leaving 1-2 units may only need a small move or density adjustment.
4. **Use shuffles to detect deadlock churn.** High shuffles mean the board is frequently out of moves, which can make a level feel random even if its win rate is not zero.
5. **Protect against overfitting.** Tune with calibration seeds, then check evaluation seeds. A change that helps only one split is not validated.
6. **Keep the agent in mind.** The greedy agent does not plan multi-move setups, predict refills, or deliberately create special combinations. A low estimate identifies a level worth inspecting; it is not proof that no human strategy can solve it.

## Interpretation limits

The simulator uses a visible-state-only greedy policy and the project's provisional shuffle/special rules. `meanAttemptsPerWin` is an empirical estimate from a finite sample of that policy, not a probability model of real players. Difficulty bands and target attempt counts are not verified King behaviour.
