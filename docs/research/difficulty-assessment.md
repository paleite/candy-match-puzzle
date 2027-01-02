# Level difficulty assessment

See the [assessor inventory and implementation roadmap](assessor-roadmap.md) for available commands, proposed additions and verification criteria.

## Purpose

The calibration report answers two practical questions for a level:

1. How often does the visible-state greedy agent solve it?
2. How many attempts does that win rate imply per solve?

It also surfaces structural checks that explain why a level is hard. Reports never edit levels. The CLI enforces project tuning thresholds. Human difficulty and reference-game parity remain unverified.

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

## Single-level all-assessor report

Use `pnpm assess:level -- --level 57` to run every available assessor for one level in a single Vite process instead of invoking the individual CLIs or writing a level-specific temporary script. It never edits level definitions or the difficulty baseline.

```sh
pnpm assess:level -- --level 57
pnpm assess:level -- --level 57 --replays /tmp/human-replays-23.json --budgets 16,18,20,22,24,27 --out /tmp/level57.json
# Full all-assessor sample matching the Level 57 reassessment:
pnpm assess:level -- --level 57 --runs 100 --rollout-runs 20 --policy-runs 10 --decision-seeds 3 --replays /tmp/human-replays-23.json --budgets 16,18,20,22,24,27 --out /tmp/level57.json
```

**Defaults and options**

- `--level N` is required and accepts `57` or `level-57`. The report includes structure, greedy calibration/evaluation difficulty with acceptance checks, beam summary, rollout summary, policy report, and optional `human` and `budget` sections (`null` when not requested).
- `--runs N` defaults to 20. It sets calibration and evaluation greedy runs, beam seeds, human seeded greedy checks and budget-sweep seeds per budget. `--start N` defaults to 0 and shifts beam, rollout, policies and budget sweeps; difficulty and human seeded checks always use indices `0..runs-1`.
- `--split evaluation|calibration` defaults to `evaluation` and applies to beam, rollout, policies, human seeded checks and budget sweeps. Difficulty always evaluates both splits.
- Rollout defaults: `--rollout-runs 1 --rollout-samples 4 --rollout-depth 2`; `--rollout-runs 0` skips rollout.
- Policy defaults: `--policy-runs 3 --decision-seeds 2 --policies random,special,combination --policy-samples 2 --setup-depth 2 --beam-width 4`; `--policy-runs 0` skips policies.
- Beam defaults: `--beam-width 4 --beam-budget 2000`; width also configures the combination policy. Width is limited to 8 when policies run.
- `--replays FILE` is repeatable and enables the human replay assessor and budget human checks. Replay exports are validated with `ReplayExportSchema`; invalid files or exports with no records for the selected level exit nonzero. Findings such as excluded replays, structural warnings, win-rate bounds or engine failures are reported in JSON without aborting.
- `--budgets A,B,C` adds a greedy budget sweep; the current budget is always included. This sweep is greedy-only and optionally checks supplied human replays for each budget; use `pnpm assess:budget` when a paired rollout sweep is needed.
- `--out FILE` writes the report atomically; otherwise JSON goes to stdout and progress goes to stderr. `--full` includes per-seed beam/rollout/budget attempts and full policy attempts; the default omits them.
- The report carries `engineRevision`, the level fingerprint, policy version and all selected options. The baseline manifest is untouched; refresh it separately with `pnpm difficulty -- --new --runs 100 --update-baseline` after reviewing a full campaign assessment.

**Computational budget and failure behavior.** There is no fixed wall-clock timeout: cost is bounded by `2 × runs` greedy difficulty attempts, `runs` beam searches of at most `beam-budget` expansions, `rollout-runs × rollout-samples × rollout-depth` rollout work, and `policy-runs × decision-seeds` policy attempts across the selected policies with combination setup search bounded by its parameters. The defaults are a quick screen; use the full example above for acceptance-strength samples. Invalid arguments, unknown levels, malformed replay exports, missing replay records for the level, or thrown assessor errors exit nonzero without writing a partial report. Structural warnings, engine failures, win-rate bound failures and replay exclusions are recorded in the report and do not abort the remaining assessors.

## Campaign assessment procedure

For acceptance, run **100 calibration and 100 evaluation attempts per level**. Up to six worker threads run independent batches with the same seeded simulator as the editor. Progress appears on stderr. The report keeps campaign order. A failed structural or win-rate check sets exit code 1, including during shorter screening runs. The CLI still writes any requested JSON report.

### Baseline and selection

The version 2 [manifest](level-difficulty-baseline.json) stores exact win counts for both splits, attempts per split, acceptance limits, a simulation source hash and per-level hashes. Git history preserves earlier accepted results. The CLI compares each selected level to the last recorded counts by ID. Positive deltas mean more wins. Interpret changes cautiously when comparing different sample sizes or engine versions.

The worker and report classify bounded-engine failures explicitly: `SimulationReport.engineFailures` counts attempts whose terminal status is `failed` separately from ordinary losses, `greedyReference`/`rolloutAttempt` return `engineFailed`, and `tools/difficulty-report.mjs` includes `engineFailures` per split and lists any failing seeds. A level passes acceptance only when it has zero engine failures in addition to the structural and win-rate checks; an ordinary zero-win sample is not an engine failure. `tools/rollout-campaign.mjs` uses a source fingerprint covering the tool plus `src/domain`, `src/solver`, `src/simulation` and `src/levels`, validates resumable per-level checkpoints (source, tool and per-level definition fingerprints, attempt slices and engine failures), excludes obsolete level files not in the current campaign, and writes reports/CSV atomically. `--out` in `difficulty-report.mjs` also writes atomically via a temporary file and rename.

- `--new` selects missing IDs and changed levels. Each SHA-256 level hash covers version, moves, topology, target color and count, weights, jelly, frosting, turtles, chocolate, licorice, overlay and seed. Title and star thresholds do not affect wins.
- Changing any TypeScript source in `src/domain` or `src/simulation`, the level schema, the worker, or the acceptance limits requires a full reassessment. Source hashing includes comments. A missing or hash-only version 1 baseline also selects every level.
- `--old` requires a current engine and limits. It selects only unchanged levels.
- `--all` runs the entire campaign.

The progression report groups consecutive levels by tens and flags adjacent evaluation win rates differing by at least 30 percentage points. This provisional review threshold lets designers inspect spikes and relief levels without failing the assessment. With 100 evaluation runs the CLI fills gaps from unchanged baseline levels and records reused IDs in JSON. Smaller runs compare only selected neighbors. Incomplete groups with missing scores are skipped.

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

`--update-baseline` requires 100 runs per split and replaces the manifest atomically only when all selected levels pass. Empty selections leave the file untouched. Use `--out` for full diagnostic reports.

### Acceptance criteria

1. **Structural:** `components === 1`; every playable cell is on a normal 3+ line (`lineMatchableCells === playableCells` and `matchableCells === playableCells`); all jelly cells are on normal lines (`jellyCellsOnLines === jellyCells`); `jellyCellsRequiringSpecials === 0`; `frostingCellsRequiringSpecials === 0`.
2. **Lower bound.** Both splits must reach 20% wins. This provisional floor limits estimated attempts per solve to five. A lower rate alone cannot prove a level impossible.
3. **Upper bound.** Both splits must stay at or below 90% wins.
4. **Diagnostics:** objective completion/shortfall and mean shuffles were inspected to distinguish near-misses from structural problems and deadlock churn.

### Tuning method

- Fix structural warnings first; increasing moves does not repair unreachable cells.
- For levels above 90% on either split, reduce the move limit or increase objective density, then recheck both splits. Move reduction was the primary lever in the campaign pass; objective layers/colors were adjusted where a level remained trivial.
- For zero-win or very hard levels, inspect objective completion and shortfall. Level 58 initially scored `0%/0%` with 44 frosting layers; its side-rampart frosting was simplified to 8 layers with a 30 target count, yielding `69%/79%`.
- Use 50-run screening while iterating, then validate selected changes with 100 runs on both calibration and evaluation seeds. Preserve each level's shape and objective family where practical.
- Tuning results are advisory measurements of the visible-state greedy agent, not proof of human difficulty or King parity.

### Current campaign baseline

The version 2 [manifest](level-difficulty-baseline.json) still records the original 60-level pass at an older engine hash. A full current-source assessment of all 100 levels with 100 calibration and 100 evaluation seeded runs (20,000 attempts) found structural checks passing for 100/100 levels and the 20% floor passing for 100/100 levels. Levels 61–100 all pass both win-rate bounds, with observed wins from 22% to 65% and no adjacent evaluation pair differing by 30 percentage points.

| Levels | Mean evaluation win rate |
| --- | ---: |
| 1–10 | 75.0% |
| 11–20 | 63.5% |
| 21–30 | 71.7% |
| 31–40 | 68.2% |
| 41–50 | 66.2% |
| 51–60 | 77.6% |
| 61–70 | 46.2% |
| 71–80 | 50.7% |
| 81–90 | 44.3% |
| 91–100 | 46.1% |

One pre-existing level exceeds the upper bound: Level 39 reached 91.0% calibration wins (87.0% evaluation), compared with 88%/87% recorded in the manifest. The manifest was not refreshed because `--update-baseline` requires every selected level to pass, and the stale engine hash selects all 100 levels. Existing levels 1–60 were left unchanged as required. The older 1–60 curve retains twelve adjacent evaluation warnings of at least 30 percentage points (Levels 9–11, 17–20, 24–27, 39–40, 47–49 and 50–51); levels 61–100 add none. Playtesting can determine whether these swings are desirable.

### Fresh 200-level campaign assessment after the correctness pass (2027-01-01)

After the gameplay, presentation, concurrent-matching and replay fixes were integrated (commit `3052e1f`), all 200 campaign levels were assessed with 100 calibration and 100 evaluation runs (40,000 attempts, 6 workers). A matching 100/100 run of the pre-fix reference snapshot `744d5a9` provided a like-for-like baseline without changing repository files.

| Metric (200 levels, 100/100) | Pre-fix `744d5a9` | Post-fix | Change |
|---|---:|---:|---:|
| Mean calibration win rate | 51.58% | 58.68% | +7.10 pp |
| Mean evaluation win rate | 50.99% | 59.15% | +8.16 pp |
| Structural pass | 200/200 | 200/200 | 0 |
| Engine-failure-free levels | not reported | 200/200 (0 failures) | all clean |
| Above 20% floor (both splits) | 192/200 | 195/200 | +3 |
| Not too easy (≤90%, both splits) | 194/200 | 177/200 | −17 |
| Acceptance `passed` | false | false | unchanged (pre-existing failures) |

- **Post-fix failures:** 5 levels miss the 20% floor in at least one split: Level 146 (13% calibration / 20% evaluation), Level 160 (18%/27%), Level 166 (14%/23%), Level 186 (15%/7%), Level 190 (18%/14%). 23 levels exceed 90% in at least one split: Levels 2, 5, 6, 7, 9, 15, 18, 20, 21, 22, 24, 29, 30, 35, 36, 38, 39, 41, 43, 45, 51, 57, 59 (Level 39: 95%/92%). Before fixes 8 levels failed the floor (135, 146, 160, 166, 170, 179, 186, 190) and 6 exceeded 90% (5, 9, 21, 35, 39, 41), a union of 14 failing levels; after fixes the union is 28. Newly passing floor levels: 135, 170, 179. Newly too easy: 2, 6, 7, 15, 18, 20, 22, 24, 29, 30, 36, 38, 43, 45, 51, 57, 59.
- **Material changes:** 80 levels changed by at least 10 evaluation percentage points and 14 by at least 20. Largest increases: Level 169 43→67, Level 122 43→66, Level 185 31→54, Level 74 36→59, Level 102 46→68, Level 108 32→54, Level 132 45→67, Level 150 28→50, Level 145 41→62, Level 195 44→65, Level 134 39→60, Level 182 20→41, Level 118 48→68, Level 68 32→52. Largest decreases were small: Level 90 47→37, Level 85 68→61, Level 129 62→55, Level 56 90→85. Level 1 moved 75%/71% → 81%/72%; Level 10 31%/25% → 24%/23%; Level 140 38%/49% → 53%/54%.
- **Evaluation group means post-fix:** 1–10 79.4%, 11–20 71.6%, 21–30 79.3%, 31–40 79.5%, 41–50 75.9%, 51–60 86.3%, 61–70 55.8%, 71–80 64.1%, 81–90 52.3%, 91–100 57.8%, 101–110 52.4%, 111–120 52.6%, 121–130 51.4%, 131–140 50.0%, 141–150 43.0%, 151–160 47.6%, 161–170 45.9%, 171–180 44.8%, 181–190 43.4%, 191–200 49.9%. The progression report flags 23 adjacent evaluation pairs differing by at least 30 pp; the largest are 9→10 −71, 10→11 +53, 17→18 +63, 18→19 −61, 19→20 +57, 24→25 −49, 145→146 −42, 151→152 +40, 185→186 −47 and 190→191 +39.
- **Decision:** level tuning is a separate decision. No levels were changed and `level-difficulty-baseline.json` was not refreshed; the stale baseline and this report document the increased ease and newly >90% early levels for a future tuning pass. Raw reports are `/tmp/candy-difficulty-before.json` and `/tmp/candy-difficulty-after.json` in the working environment.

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

## Human winning replays

Follow the [human replay workflow](human-replay-workflow.md) for each new export, including deduplication, decision analysis and budget comparisons.

Campaign play tracks human commands on the current attempt and stores each winning run in browser `localStorage` (`candy-match-puzzle:replays:v1`, capped at the 200 most recent wins). On the campaign map, **Export replays** copies a versioned JSON payload to the clipboard; if clipboard access is unavailable, a dialog shows the same JSON for manual copying. The payload contains:

- `levels`: current campaign level definitions for the levels present in the replays.
- `replays`: each winning run with `levelId`, `wonAt`, `initialGame` (the complete opening game snapshot: board, jelly, frosting, chocolate, overlay, seed, item RNG state, `lastSwap`, `nextId`, moves, remaining, score and shuffles), ordered `moves`, and the win `result`.
- `moves`: recorded human commands in order, either `{ "kind": "swap", "command": { "first": …, "second": … } }` or `{ "kind": "booster", "command": … }`, using the same index/occupant-ID references as the authoritative engine.

Replay a run by restoring `initialGame` with its level and applying `moves` through `resolveSwapTurn` / `resolveBoosterTurn` (provide a non-empty booster inventory for booster-assisted runs). Active attempts include this tracking in their resumable snapshot, so reloading mid-level preserves the opening board and moves already played. Debug and editor playtests are not tracked. Use exported human wins alongside the simulated calibration report to inspect levels where humans solve much more easily than the visible-state agent predicts.

### Replay/engine compatibility and validation statuses (2027-01-01)

Winning replays, exported replay payloads and active attempts now carry optional `engineRevision` (currently `2`, from `src/campaign/replays.ts` `REPLAY_ENGINE_REVISION`). Legacy unversioned stored/exported replays remain parseable and are checked against their exported historical level definition; active stored attempts with an explicit mismatched revision are rejected on load. `src/simulation/replay-assessment.ts` exposes `sameGameplayDefinition` and `checkHumanReplay` with these statuses:

- `fits`: replay validates against the exported historical definition and wins within the candidate budget;
- `overBudget`: valid historical win whose accepted moves exceed the candidate budget;
- `replayMismatch`: the historical commands do not reproduce the exported result;
- `levelChanged`: the exported historical level and current candidate differ in gameplay-defining fields (everything except moves, title and star thresholds), or the export lacks its historical level definition;
- `boosterExcluded`: the replay used boosters and is excluded from booster-free summary accounting;
- `engineChanged`: an explicit per-replay engine revision is incompatible with the current engine;
- `engineFailed`: a bounded simulated replay attempt ended in engine failure.

Human replay validation replays with the historical level's moves/thresholds first, accepts historical failed swap attempts (they only update `lastSwap` metadata), counts accepted moves rather than raw command count, and then evaluates candidate move budgets using gameplay definitions only (moves, title and star thresholds may change without making a replay incompatible). Booster-free and booster-assisted replays are reported separately.

### First human-replay calibration (2027-01-01)

The first exported human replay was a booster-free Level 1 win: six swaps, score 47,250, three stars and four moves remaining from an opening board that reproduced exactly from its exported snapshot. Level 1's current-engine greedy calibration was 95 calibration / 93 evaluation wins out of 100, above the 90% upper bound (the stale baseline manifest recorded an older 85/81). Reducing Level 1's move allowance from 10 to 7 brought the current-engine calibration to 75/71 wins per 100 while keeping the human replay a win (score 37,950, three stars, one move remaining). The baseline manifest was not refreshed because a full current-source all-level reassessment is still required.

### Paste 21 human-replay batch (2027-01-02)

The third export (`paste-21.md`, exported `2027-01-02T01:22:23.137Z`, engine revision 2, analyzed at revision `79dd22f`) contains **56 booster-free winning replays**, all validated `fits` against the current campaign definitions with zero exclusions. Canonical record digests show all 45 paste-20 records unchanged and **11 new records on levels 46–56**; no duplicates exist. The batch contains 829 recorded commands (809 accepted moves, 20 failed attempts); all new records are levels 46–56 (141 commands, 133 accepted, 8 failed).

A 20-seed `assess:human` screen across all 56 levels (zero engine failures) followed by 100-seed confirmation on levels 38, 48, 51, 53, 55 and 56 found:

- **Human over half left:** existing levels 11, 16, 21, 24, 33, 34, 36, 38, 41, 44 plus new levels **51, 55, 56**.
- **Same opening also over half:** levels 38 and 51. Level 51's human won with 7/12 left while same-opening greedy left 8; 100-run independent greedy won 89/100 (17 wins with over half left).
- **Level 38 remains the strongest ease candidate:** 100-run greedy 94/100, 16 wins with over half left, and same-opening greedy equaled the human's 14 moves left.
- **Level 55:** human won in 8 moves with 21/29 left while same-opening greedy left 1 and 100-run greedy won 89/100 (20-run sample was 95%, clearing the >90% prompt at 100 runs).
- **Level 56:** one swap (indices 28↔20, no initial specials) cleared target and frosting for 48,300 points, leaving 7/8 moves; same-opening greedy left 4 and 100-run greedy won 85/100 (19 over half). A favorable-opening outlier, not enough to tune alone.
- **Close wins:** existing levels 1, 10, 27 plus new level 53 (1/22 left; 100-run greedy 83/100, same-opening left 5).
- **Cleared at 100 runs:** level 48's 20-run 95% prompt resolved to 90/100 (same-opening greedy lost, human 3/10 left); level 55's 95% prompt resolved to 89/100.

Calibration/evaluation 100-seed greedy budget sweeps with known human solutions retained produced candidate ranges: level 38 budget 20 (calibration 54, evaluation 53; current 27: 87/94), level 51 budget 8–10 (8: 54/53; 10: 78/69; current 12: 91/89), level 55 budget 22 (calibration 55, evaluation 53; 18: 28/28; current 29: 88/89), and level 56 budget 4 (calibration 36, evaluation 32; current 8: 85/85). All tested budgets kept the human replays as `fits`; zero engine failures. No level definition or baseline was changed; these are recommendations for a separate tuning review. Full sample tables, one-move outlier notes and unresolved questions are in the [human replay workflow](human-replay-workflow.md#paste-21-batch-2027-01-02).

### Paste 23 human-replay batch (2027-01-02)

`paste-23.md` exported `2027-01-02T01:46:44.386Z` (engine revision 2, analyzed at `97b109c`) is a **non-cumulative batch** with 8 new booster-free wins on levels 57–63 and no overlap with paste 21; combined deduplication gives 64 unique wins across levels 1–63 (level 57 has two). All 8 replays validated `fits` (154 commands, 151 accepted, 3 failed) with zero exclusions and zero engine failures in validation, 100-seed greedy scoring of every represented level, and same-opening checks.

- **Review flags:** level 60 (`close-human-win`, 0/28 left; same-opening greedy left 6) and level 61 (`close-human-win`, 1/8 left; same-opening greedy left 1). No human-over-half, same-opening-over-half, repeated-human-over-half or >90% greedy flags appeared.
- **Level 57 watch item:** two distinct human wins (19 used / 8 left and 14 used / 13 left; the latter is 48.1%, just under half), second win's same-opening greedy lost; 100-run greedy won 90/100 with 17 over half left. Not flagged by thresholds, but a candidate for decision comparison.
- **Other levels:** 100-run greedy wins were 80/100 (level 58), 88/100 (59), 84/100 (60), 69/100 (61), 51/100 (62) and 47/100 (63), all zero failures.

No candidate budget sweep or level/baseline change was made for this batch. Full table and observations are in the [human replay workflow](human-replay-workflow.md#paste-23-batch-2027-01-02).

### Level 57 budget reduction (2027-01-02)

Level 57 was reduced from **27 to 20 moves** after the all-assessor review found it too generous at 27. Fresh current-source results:

| Assessor | At 27 moves | At 20 moves |
|---|---|---|
| Greedy difficulty (100 calibration / 100 evaluation) | 92/100, 90/100; 0 failures | **63/100, 59/100**; 0 failures; attempts/win 1.59/1.69 |
| Beam search (width 4, budget 2000, 100 eval seeds) | 100/100 wins; median 20 left (range 16–25) | 100/100 wins; median 13 left (range 9–18) |
| Rollout (4 samples, depth 2, 20 eval seeds) | Greedy 20/20, rollout 20/20; mean left 9.1 vs 14.45 | **Greedy 13/20, rollout 19/20**; mean left on wins 4.62 vs 7.89; rollout-only 7, greedy-only 1 |
| Random policy (30 attempts) | 5/30 (16.7%); median 2 spare | 1/30 (3.3%); median 12 spare on sole win |
| Special-seeking policy (30 attempts) | 30/30 (100%); median 9 spare | **18/30 (60%)**; median 3.5 spare |
| Combination-seeking policy (30 attempts) | 30/30 (100%); median 9 spare | **21/30 (70%)**; median 2 spare; setup 81→47, 65 combos |
| Human replays (paste 23, two wins) | Both fit; left 8 and 13; same-opening greedy left 6 / lost | **Both fit**; left **1** and **6**; same-opening greedy lost both; seeded greedy 59/100, 4 over half |

All reassessment runs had zero engine failures, timeouts or excluded replays. Structural diagnostics are unchanged: one connected component, 64 playable cells, 5 colors, 40 jelly layers over 32 cells + 12 frosting layers over 8 cells (52 objective units; **2.6 per move** at budget 20), no special-required objective cells.

The 100-seed calibration/evaluation greedy budget sweep at the new state:

| Budget | Calibration wins | Evaluation wins | Evaluation median left | Evaluation >half left | Human replays |
|---:|---:|---:|---:|---:|---|
| 16 | 30/100 | 33/100 | 3 | 3/100 | first overBudget, second fits |
| 18 | 48/100 | 47/100 | 3 | 3/100 | first overBudget, second fits |
| **20 (current)** | **63/100** | **59/100** | **4** | **4/100** | **both fit** |
| 22 | 76/100 | 72/100 | 5 | 7/100 | both fit |
| 24 | 82/100 | 83/100 | 7 | 10/100 | both fit |
| 27 (previous) | 92/100 | 90/100 | 9 | 17/100 | both fit |

Budget 20 is the lowest tested budget that preserves both known human wins (first uses 19 moves; second uses 14) while bringing greedy into a mid-range 59–63% and reducing special/combination policy wins from 100% to 60–70%. Under budget 20, the 19-move human win is flagged `close-human-win` (1 left); both human replays still validate as `fits`. No baseline manifest refresh was performed; the stored Level 57 fingerprint and 83/84 wins are from an older campaign snapshot and a full 200-level reassessment is still required before updating the baseline.

### Focused Level 140 budget assessment (2027-01-01)

Level 140 (`jelly-order`, seed 240, 40 current moves) was assessed after the correctness pass at budgets 25, 28, 30, 32 and 40 with no engine failures in any run. The 100-seed greedy sweep (`--budgets 25,28,30,32,40 --greedy --runs 100`, evaluation seeds 1000240–1000339) gave:

| Budget | Wins/100 | Win rate | Median left on wins | Mean left on wins | Max left | Wins > half budget left | Engine failures |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 25 | 10 | 10% | 3.5 | 4.00 | 12 | 0 | 0 |
| 28 | 17 | 17% | 3 | 4.53 | 15 | 1 | 0 |
| 30 | 19 | 19% | 5 | 5.84 | 17 | 1 | 0 |
| 32 | 25 | 25% | 5 | 6.16 | 19 | 1 | 0 |
| 40 | 54 | 54% | 7 | 8.52 | 27 | 4 | 0 |

The paired 5-seed rollout sweep (`--runs 5`, evaluation seeds 1000240–1000244, four samples, depth two) gave greedy/rollout wins of 1/1 at budget 25, 1/2 at 28, 1/3 at 30, 2/3 at 32 and 4/3 at 40; rollout median moves left on wins were 10, 9, 7, 9 and 17 respectively, versus greedy medians 0, 3, 5, 4 and 5.5. Seed 1000284 (`--start 44 --runs 1`) remains a win for both policies after fixes: greedy 7 moves left, rollout 34 moves left (6 moves used; the pre-fix snapshot gave greedy 10 and rollout 33 left). Rollout improves win counts on this small sample at 28–32 but not at 40; evidence is seed-limited. No level tuning or budget change was applied.

## Non-human policy assessment

The first three Phase 1 non-human policies (random legal moves, special-seeking and combination-seeking) are available through `pnpm assess:policies`. They run on shared openings with deterministic seeds, visible-state-only scoring, bounded combination setup search, replayable command records, paired metrics and opening-seed uncertainty. The focused sample on levels 16, 27, 33, 36, 38 and 140 and the Level 140 evaluation-index-44 combo sequence are documented in the [policy assessment guide](policy-assessment.md). These are separate diagnostics and do not change the greedy baseline or acceptance criteria.

## Interpretation limits

The simulator uses a visible-state-only greedy policy and the project's provisional shuffle/special rules. `meanAttemptsPerWin` is an empirical estimate from a finite sample of that policy, not a probability model of real players. Difficulty bands and target attempt counts are not verified King behaviour.

## Seed-aware beam search

Run `pnpm solve --level 19 --evaluation --runs 100` to compare beam search and the greedy agent on the same seeds. Defaults are level 19, one calibration seed, `--width 4` and `--budget 2000`. Use a width from 1 to 64 and a budget from 1 to 100,000 directed swaps per seed. Redirect stdout to save JSON. Progress goes to stderr.

The solver tries both directions of each legal swap and resolves cascades through the game engine. At each depth it merges equivalent positions, including both random streams, then keeps the branches with the least objective shortfall. More specials and higher score break ties. Every returned path is replayed from its seed. Pairs in the path are zero-based board indices in row-major order. On a win, `movesLeft` is the unused move allowance for that solution.

The solver can see future refills. A win establishes a feasible path for the seed. Pruning can discard shorter paths or all winning paths. Both `budget` and `no-path` are inconclusive and return the best partial path found. This diagnostic runs separately from the visible-state campaign baseline.

## Monte Carlo rollout assessment

Run `pnpm assess:rollout --level 19 --runs 3` for a paired evaluation against greedy. Use `--level all` for the campaign or `--calibration` for the tuning split. Redirect stdout to save JSON. The default is one evaluation attempt on level 19. Runs range from 1 to 100. Start small because each decision simulates many turns.

For each legal directed swap, the agent simulates four alternative futures using the same sample seeds for every candidate at that move number. Each simulation includes the candidate and one greedy follow-up. Adjust `--samples` (1–128) and `--depth` (1–10, including the candidate). Both random streams are replaced before planning. Only the chosen move uses the actual streams, then the agent replans. The final path is replayed from the opening seed.

Each sample scores the fraction of current objective shortfall cleared. Wins receive one plus the fraction of the current move allowance left. Engine failures in hypothetical branches score −1. The highest total wins ties by enumeration order. This heuristic can miss longer setups. It measures the benefit of planning under uncertainty and has no calibrated human difficulty thresholds.

Compare rollout-only and greedy-only wins on identical seeds. Moves remaining are averaged over wins for each policy. Zero observed wins produce null attempts per win and null mean winning allowance. This diagnostic leaves the greedy acceptance baseline unchanged.

## Move-budget assessment

Run `pnpm assess:budget --level 140 --budgets 25,28,30,32 --runs 100 --greedy` for a fast sweep. Omit `--greedy` to pair greedy with four-sample, depth-two rollout. Each budget gets a fresh simulation on the same seeds, including the current budget. Defaults are level 140, one evaluation seed, and both policies. Use `--calibration` for tuning, `--level all` for the campaign or `--start 44 --runs 1` to reproduce the level 140 seven-swap rollout on seed 1000284. Redirect stdout to JSON. Progress goes to stderr.

Compare the median, mean and maximum moves left on wins. The report counts wins with strictly more than half the budget unused as a share of wins and of all seeds. Winning statistics are null when there are no wins. The win-rate gap is rollout minus greedy. A single chosen seed demonstrates a possible outcome. Use independent evaluation seeds to measure prevalence.

Pass `--replays path/to/export.json` to validate human winning paths. Each replay is validated through the shared replay assessment against its exported historical level definition, score, stars and moves left, then replayed under each candidate budget. The report gives one status per matching replay in export order and a `humanSummary` counts object (`total`, `boosterAssisted`, `boosterFree`, `fits`, `overBudget`, `levelChanged`, `replayMismatch`, `engineChanged`, `engineFailed`). Review `levelChanged`, `replayMismatch`, `engineChanged` and `engineFailed` separately from `overBudget`. Winning exports measure whether known solutions survive a change; estimating human win rates also requires losses. Greedy/rollout attempts also report `engineFailures` separately from ordinary losses.
