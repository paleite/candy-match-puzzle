# Level difficulty assessment

## Purpose

The calibration report answers two practical questions for a level:

1. How often does a representative player solve it?
2. How many plays should it take before a solve?

It also surfaces structural checks that explain why a level is hard. Reports are advisory: they never edit a level, and the thresholds below are product-tuning guidance, not verified King behaviour.

## Run it

- `pnpm difficulty` prints the default all-level campaign report (20 calibration + 20 evaluation attempts per level).
- `pnpm difficulty -- --runs 100` uses 100 attempts per split for stronger estimates.
- `pnpm difficulty -- --new --runs 100` assesses only levels that are new or changed since the baseline.
- `pnpm difficulty -- --old --runs 100` assesses only unchanged baseline levels.
- `pnpm difficulty -- --all --runs 100` assesses every campaign level (equivalent selection to no selection flag).
- `pnpm difficulty -- --out /tmp/difficulty.json` also writes the full structured report.
- `pnpm difficulty -- --new --runs 100 --update-baseline` records passing selected levels in `docs/research/level-difficulty-baseline.json`.
- Shortcuts: `pnpm assess:new`, `pnpm assess:old`, `pnpm assess:all` default to 100 calibration + 100 evaluation runs.
- In the editor (`?editor`), the **Level structure** section updates with the edited board, and **Run calibration** displays attempts per solve and objective completion for both splits.

The CLI and editor use the same domain engine and visible-state greedy agent. Calibration seeds start at `level.seed`; evaluation seeds start at `level.seed + 1_000_000`, so the two ranges are disjoint.

## Campaign assessment procedure

The current campaign assessment uses **100 calibration + 100 evaluation seeded greedy runs** per level through `assessLevelDifficulty()` in `src/simulation/difficulty.ts`, then applies the structural, solvability and not-too-easy checks in `tools/difficulty-report.mjs`. The report prints a pass summary and lists failures by level.

### Baseline and selecting new vs old levels

`docs/research/level-difficulty-baseline.json` is the assessed-level manifest. Each entry stores a SHA-256 fingerprint of the fields that can change simulation or opening-seed results: `moves`, `topology`, `targetColor`, `targetCount`, `weights`, `jelly`, `frosting`, `turtles`, `chocolate`, `licorice`, `overlay`, `seed` and `version` (title/star thresholds are not difficulty inputs).

The CLI classifies each campaign level against that manifest:

- **new or changed (`--new`)**: id absent from the manifest, or its difficulty fingerprint differs from the recorded one;
- **old (`--old`)**: id present and fingerprint unchanged;
- **all (`--all`)**: every level, including both groups (default when no selection flag is supplied).

Typical workflow after adding or tuning levels:

```sh
# Assess newly added or edited levels; tune until they pass.
# (assess:new already defaults to 100 calibration + 100 evaluation runs.)
pnpm assess:new

# Explicitly recheck old levels, or run the whole campaign audit.
pnpm assess:old
pnpm assess:all

# After reviewing passing results, record selected levels as assessed.
pnpm difficulty -- --new --runs 100 --update-baseline
```

If the baseline file is absent, `--new` treats every campaign level as new. `--old` requires an existing baseline.

`--update-baseline` refuses to record a selection if any selected level fails structural, solvability or not-too-easy checks. The default `pnpm difficulty` remains all levels with 20 runs per split for quick screening; use 100 runs for an acceptance decision.

### Pass criteria used for the 2026-12-30 campaign

1. **Structural:** `components === 1`; every playable cell is on a normal 3+ line (`lineMatchableCells === playableCells` and `matchableCells === playableCells`); all jelly cells are on normal lines (`jellyCellsOnLines === jellyCells`); `jellyCellsRequiringSpecials === 0`; `frostingCellsRequiringSpecials === 0`.
2. **Solvable:** at least one win in **both** calibration and evaluation splits (`wins > 0`). We also reviewed low estimates rather than stopping at a single win; the final campaign minimum was 23% (Level 19 evaluation).
3. **Not too easy:** win rate is **at most 90%** in **both** calibration and evaluation splits (`1 / winRate` at least ~1.1 attempts per solve). The final campaign maximum was 89% (Level 30 evaluation); no level is a 100% win.
4. **Diagnostics:** objective completion/shortfall and mean shuffles were inspected to distinguish near-misses from structural problems and deadlock churn.

### Tuning method

- Fix structural warnings first; increasing moves does not repair unreachable cells.
- For levels above 90% on either split, reduce the move limit or increase objective density, then recheck both splits. Move reduction was the primary lever in the campaign pass; objective layers/colors were adjusted where a level remained trivial.
- For zero-win or very hard levels, inspect objective completion and shortfall. Level 58 initially scored `0%/0%` with 44 frosting layers; its side-rampart frosting was simplified to 8 layers with a 30 target count, yielding `69%/79%`.
- Use 50-run screening while iterating, then validate selected changes with 100 runs on both calibration and evaluation seeds. Preserve each level's shape and objective family where practical.
- Tuning results are advisory measurements of the visible-state greedy agent, not proof of human difficulty or King parity.

### Current campaign baseline

At baseline creation, all **60** campaign levels pass all three checks with 100/100 runs: 60/60 structural, 60/60 solvable, 60/60 not too easy. Overall observed win rates span 23%–89% across the two splits. This baseline is recorded in `docs/research/level-difficulty-baseline.json`.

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
