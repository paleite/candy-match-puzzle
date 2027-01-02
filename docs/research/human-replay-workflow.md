# How to use human gameplay replays

When someone pastes a replay export, validate it, identify new attempts, and explain what the player did that the solvers missed. Use the results to test candidate move budgets and investigate gameplay regressions. Record a recommendation and its evidence before changing a level.

## 1. Preserve and compare exports

On the campaign map use **Export replays**. Save the complete JSON locally outside Git. Keep each original with its export time and source reference. The browser retains the latest 200 wins, so consecutive exports overlap and older wins eventually drop out.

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
