# How to use human gameplay replays

When someone pastes a replay export, validate it, identify new attempts, and explain what the player did that the solvers missed. Use the results to test candidate move budgets and investigate gameplay regressions. Record a recommendation and its evidence before changing a level.

## 1. Preserve and compare exports

On the campaign map use **Export replays**. It downloads a minified timestamped JSON file; keep each original outside Git with its export time and source reference. The browser retains the latest 200 wins, so consecutive exports overlap and older wins eventually drop out.

- Record the Git revision used for analysis, export time, archive revision, per-replay engine revisions, level IDs and record counts. Label absent revisions as legacy.
- Compare individual records across batches. For exact duplicates use a SHA-256 digest of the complete replay object serialized with sorted keys, preserving array order. Exclude the archive envelope. Retain all source references for each unique record.
- If the same level, win time and opening snapshot have different commands or results, inspect both versions before counting. Keep distinct wins on the same level. Keep older unique records when the 200-win window rolls forward.
- Validate each archive with its own level definitions. Combine deduplicated observations after validation. The exporter includes the campaign definitions available **at export time**. A later export can describe a different budget or layout for the same historical win. Preserve the earliest available matching definition and flag conflicts.

## 2. Verify the commands

From the repository root, set `archive` to the saved file. Use a fresh output directory for each assessment.

```sh
nvm use
archive=/path/to/export.json
out=$(mktemp -d)
git rev-parse HEAD > "$out/revision.txt"
node tools/assess-budget.mjs --level all --greedy --runs 1 --replays "$archive" > "$out/check.json"
```

The one run is a solver smoke check. The tool checks every matching human record independently of the seed count. Each level's first row uses its current budget. Summarize those rows once, even if the report also contains candidate budgets.

```sh
python3 - "$archive" "$out/check.json" <<'PY'
import collections, json, sys
with open(sys.argv[1]) as source, open(sys.argv[2]) as output:
    archive, report = json.load(source), json.load(output)
by_level = collections.defaultdict(list)
for replay in archive['replays']:
    by_level[replay['levelId']].append(replay)
counts = collections.Counter()
for level in report['reports']:
    row = level['rows'][0]
    records = by_level.pop(level['level'], [])
    assert len(records) == len(row['humanWins'])
    for replay, status in zip(records, row['humanWins']):
        counts[status] += 1
        if status == 'fits':
            used = replay['initialGame']['moves'] - replay['result']['movesRemaining']
            print(level['level'], replay['wonAt'], 'used', used, 'current spare', row['moves'] - used)
        else:
            print(level['level'], replay['wonAt'], status)
print(dict(counts))
if by_level:
    raise SystemExit('Unassessed level IDs: ' + ', '.join(by_level))
PY
```

Use [the status definitions](difficulty-assessment.md#replayengine-compatibility-and-validation-statuses-2027-01-01) for triage. The validator restores both RNG streams and checks the original score, stars and moves left before trying the candidate. Keep failed swap attempts in sequence because they can change swap metadata. Count accepted swaps by the move-budget delta for validated booster-free wins.

- **fits / overBudget** — report which known solutions survive each budget and how many accepted swaps the others need. A shorter alternative solution may exist.
- **boosterExcluded** — report separately. Inspect booster use with the original inventory context when available.
- **engineChanged / levelChanged** — recover the matching revision or level definition before comparing gameplay. The CLI checks individual replay revisions. Review the archive revision separately.
- **replayMismatch / engineFailed** — preserve the opening snapshot and commands. Compare the same run on both revisions. Find the first divergence in command acceptance, occupant IDs, objectives, RNG, score or terminal state. Record the command index and both outcomes. Treat the affected attempt as unresolved.

## 3. Check whether a level gives players too many moves

Use the human assessor on one or more original exports. It defaults to 20 evaluation seeds per represented level. Add `--level 16` to focus on one level. Save stdout as JSON and watch stderr for review flags.

```sh
pnpm assess:human --replays first.json --replays latest.json --runs 100 > human.json
```

The assessor validates each source against its own exported level. It counts identical parsed replay records once, retains all source checks and includes a record if at least one source validates. Source and record indices start at zero. Inspect conflicting statuses and the excluded list before tuning.

Read three pieces of evidence together.

1. **Human margin.** A verified booster-free win with more than half the current budget left flags the level for review. Two or more distinct such wins add a repeat flag. Distinct wins may come from the same person. Two or fewer moves left flag a close win. Check both extremes before reducing the budget.
2. **Same opening.** Greedy plays the exact saved board and RNG state under the current budget. A large margin for both suggests the opening itself offered an easy route. If only the human finishes early, inspect their combinations and choices. Positive `humanAdvantage` means the player used fewer moves. It is null when greedy did not win.
3. **Independent openings.** Compare seeded wins, failures and the number of wins with over half left. A greedy win rate above 90% on a failure-free sample flags possible broader ease. Use a full sample and check the calibration split before changing a level. The rate excludes engine failures.

The flags are review prompts. A single seven-move win can expose an unusually favorable opening even when the average board is challenging. Preserve that observation as a separate datapoint. Never pool human wins with solver attempts to estimate a win rate.

### Investigate individual decisions

The human assessor compares whole games from identical openings. To explain individual decisions, use the following deeper analysis. Never substitute the stored RNG state for the original board-generation seed.

1. Restore the exact opening with `gameFromState`. Replay commands through `resolveSwapTurn`. Capture the state immediately before each accepted swap, including both endpoint IDs and direction.
2. On each human state, ask greedy and rollout for their preferred moves using visible information only. Compare exact direction and equivalent outcomes separately. Record the first disagreement, objective progress, special creation, combinations, blocker damage and the next setup. Inspect delayed benefits across subsequent turns.
3. Independently let each policy play from the same opening with the same initial RNG state and budget. Record wins, accepted turns, spare moves and shortfall on losses. After paths diverge, compare outcomes from the opening. Use seed-aware beam search as a separate planning benchmark.
4. Report per-policy move agreement, paired wins and losses, and median move difference on shared wins with denominators. Review large gaps for missed directional effects, setup moves or unusual cascades. Tune on one set of attempts and evaluate on held-out levels or later exports. Keep duplicate attempts together across splits.

## 4. Evaluate a possible budget change

Flag wins with **more than half** the budget unused and wins with **two or fewer** moves left. Inspect neighboring levels and repeat observations. A single exceptional board warrants investigation. Estimate prevalence across seeds before choosing a budget.

```sh
node tools/assess-budget.mjs --level 16 --budgets 18,20,22 --runs 100 --greedy --calibration --replays "$archive" > "$out/calibration.json"
node tools/assess-budget.mjs --level 16 --budgets 18,20,22 --runs 100 --replays "$archive" > "$out/evaluation.json"
```

The budgets above illustrate a sweep. Choose candidates on calibration data and reserve evaluation seeds for confirmation. The second command runs both policies and can take substantial time. Compare win rates, median spare moves, frequency of large margins, engine failures and known human solutions lost. Report seeded estimates separately from observed human margins. Preserve the previous baseline until the [campaign assessment procedure](difficulty-assessment.md#campaign-assessment-procedure) passes.

Winning exports alone cannot estimate human win rate, retries or first-attempt success. Future attempt tracking should include a stable attempt ID, level definition and engine revision at play time, opening state, ordered commands, booster use and outcome. Distinguish losses, restarts and abandonment. Link resumed sessions to the same attempt.

## Worked example and handoff

At revision `a695e8a`, OMP paste 19 contained 23 wins. Paste 20 contained those same 23 records plus 22 new ones. The combined sample was **45 distinct booster-free wins** on levels 1–45. All 45 fit. Level 1 used six swaps from an original ten-move budget, leaving one under the current seven. Level 27 logged 31 commands and spent 30 moves.

- More than half the current budget remained on levels 11, 16, 21, 24, 33, 34, 36, 38, 41 and 44.
- Two or fewer moves remained on levels 1, 10 and 27.
- Start paired decision analysis with levels 11, 16 and 36 and use level 27 as a close-win comparison.

For each new batch, report the source and revision, total and new unique attempts, exclusions by reason, current and historical margins, solver comparisons performed, representative decision differences, candidate budgets and unresolved questions. Identify which results came from actual replays and which came from independent simulations.

### First same-opening screen

The first human assessment used the two exports above, engine revision 2 and ten evaluation seeds per level (450 independent runs, zero engine failures). All 45 unique wins validated. The table shows every win with more than half the current budget left and the three close finishes. Each row represents one human win.

| Level | Budget | Human left | Greedy left on same opening | Greedy wins / 10 other seeds | Other seeds with over half left |
| --- | ---: | ---: | ---: | ---: | ---: |
| 11 | 13 | 9 | 6 | 9 | 1 |
| 16 | 25 | 17 | Lost | 6 | 0 |
| 21 | 19 | 10 | 6 | 8 | 2 |
| 24 | 22 | 12 | 0 | 9 | 0 |
| 33 | 31 | 16 | 0 | 4 | 0 |
| 34 | 28 | 16 | 6 | 8 | 1 |
| 36 | 28 | 18 | 3 | 9 | 1 |
| 38 | 27 | 14 | 14 | 10 | 3 |
| 41 | 12 | 7 | 0 | 8 | 2 |
| 44 | 23 | 12 | 11 | 8 | 2 |
| 1 | 7 | 1 | 3 | 8 | 4 |
| 10 | 27 | 2 | 2 | 3 | 0 |
| 27 | 30 | 0 | Lost | 8 | 0 |

Prioritize level 38 for a larger budget sweep. Inspect decisions on levels 16 and 33 for opportunities missed by greedy. Level 27 illustrates how a high seeded win count can coexist with a last-move human win. Repeat with larger independent samples before tuning.

### Paste 21 batch (2027-01-02)

Source `paste-21.md` exported `2027-01-02T01:22:23.137Z`, engine revision 2, archive 56 wins, analyzed at repository revision `79dd22f`. Canonical replay-object digest comparison against the earlier exports (sorted keys, array order preserved) found no duplicates: paste 19 had 23 records, paste 20 had 45, and all 45 paste-20 records appear unchanged in paste 21. The **11 new records are levels 46–56**. All 56 replays are booster-free swaps: 829 recorded commands, 809 accepted moves and 20 failed attempts, all status `fits` with no exclusions. The 11 new records contain 141 commands, 133 accepted moves and 8 failed attempts.

`paste-22.md` is byte-identical to `paste-21.md` (SHA-256 `4b602b2a8641a0dc2325424ea6998eb7a1dd99d9333f5718097387a609035e41`, same export time and 56 records). It adds no new attempts and requires no reassessment; the paste-21 results below remain the combined 56-record assessment.

All 56 records were validated with `node tools/assess-budget.mjs --level all --greedy --runs 1 --replays /tmp/human-replays-21.json`, and screened with `node tools/assess-human.mjs --replays /tmp/human-replays-21.json --runs 20`. Levels 38, 48, 51, 53, 55 and 56 were then confirmed with `--runs 100`. Every run had zero engine failures. One win per level was recorded, so no level has a repeated-human-over-half flag yet.

| Level | Budget | Used | Human left | Greedy same opening left | Greedy seeded sample | Greedy >half left | Review flags |
|---:|---:|---:|---:|---:|---:|---:|---|
| 46 | 24 | 13 | 11 | 1 | 80% (20 runs) | 0/20 | — |
| 47 | 28 | 17 | 11 | 2 | 55% (20 runs) | 0/20 | — |
| 48 | 10 | 7 | 3 | Lost | 90% (100 runs) | 13/100 | — (20-run sample was 95%; 100-run is 90%, not >90) |
| 49 | 30 | 18 | 12 | 1 | 45% (20 runs) | 0/20 | — |
| 50 | 25 | 17 | 8 | Lost | 55% (20 runs) | 1/20 | — |
| 51 | 12 | 5 | 7 | 8 | 89% (100 runs) | 17/100 | human-over-half, same-opening-over-half |
| 52 | 28 | 16 | 12 | 13 | 90% (20 runs) | 4/20 | — |
| 53 | 22 | 21 | 1 | 5 | 83% (100 runs) | 7/100 | close-human-win |
| 54 | 16 | 10 | 6 | 10 | 90% (20 runs) | 5/20 | — |
| 55 | 29 | 8 | 21 | 1 | 89% (100 runs) | 17/100 | human-over-half (20-run sample was 95%; 100-run is 89%) |
| 56 | 8 | 1 | 7 | 4 | 85% (100 runs) | 19/100 | human-over-half (one-move win) |

The existing 45 records are unchanged. Across all 56 at 20 evaluation seeds, `human-over-half` flagged levels 11, 16, 21, 24, 33, 34, 36, 38, 41, 44, 51, 55 and 56; `same-opening-over-half` flagged 38 and 51; `close-human-win` flagged 1, 10, 27 and 53. Level 38 remained the strongest confirmed candidate: 100-run greedy 94/100, 16 wins with over half left, same-opening greedy 14 left (equal to human 14 left). The 100-run confirmations showed that the 20-run above-90% prompts on levels 48 and 55 were borderline (90 and 89).

Representative new-batch observations:

- **Level 55** — human won in 8 moves with 21/29 left; same-opening greedy needed 28 moves (1 left), while 100-run independent greedy won 89/100 with 17 over half. The large same-opening gap points to skilled setup/combinations, not a >90% broad seeded failure.
- **Level 51** — human won in 5 moves with 7/12 left; same-opening greedy won with 8 left, and independent greedy won 89/100 with 17 over half. The opening itself offers a large margin.
- **Level 56** — a single swap (indices 28↔20, occupant IDs 462/470, ordinary green/red; no initial specials) cleared target and frosting for 48,300 points, leaving 7/8 moves. Same-opening greedy left 4; 100-run greedy won 85/100 with 19 over half. This is a one-move outlier on a favorable opening.
- **Level 53** — 22 commands, 21 accepted swaps, 1 move left; same-opening greedy left 5 and 100-run greedy won 83/100. Close finish, not an ease flag.

### Candidate budgets tested on paste 21

The workflow's calibration/evaluation split was run at 100 greedy seeds per budget with the human replay checked at each budget. All tested budgets fit the known human solutions, and no engine failures occurred.

| Level (human used) | Budget | Calibration wins/100 | Evaluation wins/100 |
|---:|---:|---:|---:|
| 38 (13) | 14 | 17 | — |
| 38 | 16 | 30 | — |
| 38 | 18 | 44 | 42 |
| 38 | 20 | 54 | 53 |
| 38 | 22 | 65 | — |
| 38 | 24 | 74 | — |
| 38 | 27 (current) | 87 | 94 |
| 51 (5) | 6 | 29 | — |
| 51 | 8 | 54 | 53 |
| 51 | 10 | 78 | 69 |
| 51 | 12 (current) | 91 | 89 |
| 55 (8) | 10 | 0 | — |
| 55 | 12 | 1 | — |
| 55 | 15 | 13 | — |
| 55 | 18 | 28 | 28 |
| 55 | 22 | 55 | 53 |
| 55 | 25 | 74 | — |
| 55 | 29 (current) | 88 | 89 |
| 56 (1) | 2 | 8 | 5 |
| 56 | 3 | 21 | 19 |
| 56 | 4 | 36 | 32 |
| 56 | 5 | 51 | 55 |
| 56 | 6 | 60 | — |
| 56 | 8 (current) | 85 | 85 |

Recommendations for a separate tuning review (not applied here): level 38 budget 20 is backed by both splits (budget 22 was calibrated at 65/100 and not evaluation-confirmed); level 51 budget 8 or 10; level 55 budget 22 (or 18); level 56 budget 4 if reducing, noting that the one-move human outlier remains over half for any budget ≥3, while budget 2 removes the flag but leaves greedy at 5% evaluation wins (below the 20% floor). Level 38 also remains the priority for the deeper decision-comparison gap: per-decision greedy/rollout analysis is still unimplemented, winning exports cannot estimate human win rates, and no level definition or baseline was changed.

### Paste 23 batch (2027-01-02)

Source `paste-23.md` exported `2027-01-02T01:46:44.386Z`, engine revision 2, archive 8 wins, analyzed at repository revision `97b109c`. Unlike pastes 19–21, this export is **not cumulative**: it contains only levels **57–63**, with no overlap with the paste-21 records. The 8 records are booster-free swaps with **two distinct wins on level 57** and one win on each of levels 58–63: 154 recorded commands, 151 accepted moves and 3 failed attempts (level 59 one, level 63 two). Canonical record digests confirm all 8 are new; combined deduplication with paste 21 gives **64 unique wins across levels 1–63** (level 57 has two).

All 8 records validated as `fits` with no exclusions and zero engine failures (`node tools/assess-budget.mjs --level all --greedy --runs 1 --replays /tmp/human-replays-23.json`). A 100-seed `assess:human` run on all 7 represented levels also had zero engine failures.

| Level | Budget | Wins | Human used / left | Same-opening greedy left | Greedy 100-seed wins | Greedy >half left | Review flags |
|---:|---:|---:|---|---:|---:|---:|---|
| 57 | 27 | 2 | 19 / 8; 14 / 13 | 6; Lost | 90/100 | 17/100 | — (13/27 is just under half) |
| 58 | 30 | 1 | 17 / 13 | 8 | 80/100 | 6/100 | — |
| 59 | 27 | 1 | 15 / 12 | 8 | 88/100 | 10/100 | — |
| 60 | 28 | 1 | 28 / 0 | 6 | 84/100 | 4/100 | close-human-win |
| 61 | 8 | 1 | 7 / 1 | 1 | 69/100 | 8/100 | close-human-win |
| 62 | 31 | 1 | 25 / 6 | 7 | 51/100 | 1/100 | — |
| 63 | 30 | 1 | 26 / 4 | 3 | 47/100 | 3/100 | — |

No new level has a human-over-half, same-opening-over-half, repeated-human-over-half or above-90% greedy flag. Level 57 is worth watching despite no flag: it has two distinct human wins, one with 13/27 left (48.1%, just short of half), the second win's same-opening greedy lost, and 100-run greedy wins 90/100 with 17 over half left. Level 60 and 61 are close finishes (0 and 1 left), not too-easy flags; their same-opening greedy left 6 and 1 respectively. No candidate budget sweep or level change was made for this batch.

**Level 57 follow-up (2027-01-02):** after the all-assessor review, Level 57's budget was reduced from **27 to 20 moves**. Both paste-23 human replays still validate as `fits` against the new budget, leaving **1** (now flagged `close-human-win`) and **6** moves; same-opening greedy lost both at 20 moves. The 100-seed current-budget greedy check is 59/100 wins with 4 over half left, and the first human replay now requires 19 of 20 moves. Full before/after all-assessor evidence and the budget sweep are in the [assessment guide](difficulty-assessment.md#level-57-budget-reduction-2027-01-02).

### Paste 24 batch intake (2027-01-02)

Source `Clara-Candy-replays.json` exported `2027-01-02T20:03:59.417Z`, archive engine revision 2, 44 wins, analyzed at repository revision `dcc355f`. Stored as `/tmp/human-replays-24.json` and `~/.local/share/candy-match-puzzle/replays/Clara-Candy-replays-2027-01-02T20-03-59-417Z.json` (SHA-256 `56462a78486f756d496b54f9208fb698706363031da3e722439548e64c8cd01a`). This is a **non-cumulative** export covering levels **158–200**: 43 levels and 44 unique wins, with **two wins on level 190** and none on other repeated levels. Canonical record digests show no duplicates within the archive or against combined pastes 19–23 (64 prior unique records; **108 combined unique wins**). Two records are legacy without `engineRevision` (`level-158` and `level-159`); the other 42 are revision 2. All 952 commands are swaps: 942 accepted moves and 10 failed attempts, with no booster use.

The one-run all-level smoke check (`node tools/assess-budget.mjs --level all --greedy --runs 1 --replays /tmp/human-replays-24.json`) validated all **44 `fits`** with zero exclusions or engine failures. Current-budget review prompts from that check: `human-over-half` on levels **194** (11/18 left) and **195** (17/23 left); `close-human-win` on levels 160, 161, 163, 167, 171, 172, 175, 179, 180, 184 and 187. The two level-190 wins used 36 and 33 moves (6 and 9 left of 42). Deeper same-opening/100-seed assessment and any budget sweeps are deferred for later checks; no level definitions or baseline were changed.
