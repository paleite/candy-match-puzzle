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

## 3. Compare human decisions with solver decisions

The budget CLI uses independent seeded solver boards. A paired human comparison requires a separate snapshot analysis. Never substitute the stored RNG state for the original board-generation seed.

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
