# Campaign rollout assessment

The [screening results](rollout-screen.csv) cover all 200 campaign levels with one shared evaluation seed per level. Greedy won 98/200 runs and rollout won 173/200. Both won 91, rollout alone won 82, greedy alone won 7, and both lost 20. Mean moves left on wins were 4.43 for greedy and 8.63 for rollout.

The rollout policy uses four hypothetical refill samples and a depth of two. Both policies play the same actual seed for each level. The rollout policy uses independent hypothetical streams when choosing moves. Results describe these agents, and do not establish human difficulty. One attempt per level cannot estimate a level's win rate or support a reliable difficulty ranking. Blank moves-left fields indicate losses.

## Reproduce and expand

From the repository root, with the project Node version and dependencies installed:

```sh
node tools/rollout-campaign.mjs /tmp/candy-rollout-screen 1
node tools/rollout-campaign.mjs /tmp/candy-rollout-100 100
```

The runner uses up to six workers and writes each level's attempts atomically. It advances across levels in rounds. Repeating the command resumes matching source fingerprints, including when increasing the run count in the same output directory. The source fingerprint covers the runner tool plus TypeScript under `src/domain`, `src/solver`, `src/simulation` and `src/levels`; each checkpoint also stores a per-level definition fingerprint (including `mode`) and validates the attempt array, so incompatible or partial checkpoints are rerun rather than reused. Only current campaign level IDs are included in `report.json`/`summary.csv`; obsolete checkpoint files are ignored. A reduced run count slices valid checkpoints to the requested attempts. At completion the runner verifies that simulation sources did not change during the run and writes `report.json` and `summary.csv` atomically. Summaries and CSV columns include separate greedy/rollout `engineFailures` counts. Runs are paired using the same evaluation seed sequence as the existing simulator. The full rollout assessment can take many hours. The screening CSV uses the first evaluation seed per level and is a snapshot of the source at the time of this assessment.
