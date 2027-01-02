# Difficulty assessors and implementation roadmap

Use this page to choose an assessor or pick up the next implementation. Update it when a command, capability or status changes. Keep measured results in the [assessment guide](difficulty-assessment.md) and [human replay workflow](human-replay-workflow.md).

## Available today

| Question | Command | Implementation and limits |
| --- | --- | --- |
| Can a greedy player clear the campaign? | `pnpm difficulty` | [Simulator](../../src/simulation/simulator.ts) and [report](../../tools/difficulty-report.mjs). Visible-board choices, structural checks, objective pressure and progression. Only this method drives the existing baseline. |
| Can search find a winning path for this seed? | `pnpm solve --level 19 --evaluation` | [Beam search](../../src/solver/beam.ts) knows future refills. A replayed win establishes feasibility. Pruning and budget exhaustion leave failures inconclusive. |
| How much does planning under refill uncertainty help? | `pnpm assess:rollout --level 19` | [Monte Carlo rollout](../../src/solver/rollout.ts) scores moves using hypothetical refills and greedy continuations. [Campaign runner](../../tools/rollout-campaign.mjs) supports checkpoints. |
| How sensitive is difficulty to the move allowance? | `pnpm assess:budget --level 140 --budgets 25,28,30,32` | [Budget sweep](../../tools/assess-budget.mjs) reruns greedy and rollout on paired seeds and optionally checks known human paths with `--replays FILE`. |
| Does real play suggest a level is too easy? | `pnpm assess:human --replays FILE` | [Human assessment](../../tools/assess-human.mjs) compares validated wins with greedy on identical openings and independent evaluation seeds. It flags large margins and close wins. |
| How do random, special-seeking and combination-seeking policies perform? | `pnpm assess:policies --level 16,27,33,36,38,140 --runs 3 --decision-seeds 3` | [Policy assessment](../../tools/assess-policies.mjs) runs visible-only policies on shared openings with deterministic seeds, setup search, event counts, paired metrics and uncertainty. See the [policy assessment guide](policy-assessment.md). Diagnostic only; does not drive acceptance. |
| What do all assessors say about one level at once? | `pnpm assess:level -- --level 57 [--replays FILE] [--budgets 18,20]` | [Single-level runner](../../tools/assess-level.mjs) combines structural and greedy difficulty, beam, rollout, policies and optional human replay and budget sweep in one JSON report. Never edits levels or the baseline. See [single-level report](difficulty-assessment.md#single-level-all-assessor-report). |

The first three rows describe move-selection policies. The human and policy assessment rows combine evidence from existing policies and human play. `assess:level` orchestrates all assessors for one level; `assess:new`, `assess:old` and `assess:all` select campaign subsets for the greedy baseline. The stress runner checks correctness. See [acceptance criteria](difficulty-assessment.md#acceptance-criteria) for the current thresholds.

## Proposed non-human assessors

Use the [OMP implementation guide](non-human-assessors.md) for shared interfaces, code references, metrics, verification scenarios and parallel file ownership.

| Phase | Deliverables in recommended order |
| --- | --- |
| 1. Playable policies | **Random legal moves**, **special-seeking**, **combination-seeking** (delivered via `pnpm assess:policies`; see [policy assessment](policy-assessment.md)); objective-focused (next) |
| 2. Explain difficulty | Skill ladder, seed sensitivity, move criticality, recovery after mistakes |
| 3. Search and board analysis | Monte Carlo Tree Search, structural difficulty, cascade dependency, expectimax, near-optimal seeded search |
| 4. Resources and learning | Booster dependency, reinforcement learning |

The first three Phase 1 deliverables are implemented with shared visible scoring, a deterministic runner and 20 focused tests. Next is objective-focused, followed by the Phase 2 comparison/explanation policies. Existing structural checks provide a starting point for phase 3.

## Proposed human calibration backlog

The order below is a recommendation. These additions need validation before they can influence campaign acceptance.

### 1. Compare individual human decisions with solver choices

**Existing gap.** The human report compares final margins. On level 16 the player had 17 moves left while greedy lost the same opening. Identify where their choices diverged.

- Extend [replay assessment](../../src/simulation/replay-assessment.ts) with an optional observer before each accepted swap. Preserve rejected attempts in sequence. Restore the opening with `gameFromState` and advance through `resolveSwapTurn`.
- At each human position, query greedy and rollout using the visible board. Keep the actual RNG streams private to the resolver. Preserve swap direction. Reuse the rollout scenario generator to compare the human choice with alternatives using common hypothetical refills.
- Report first disagreement, exact directed agreement, objective progress, special creation and delayed benefits. Keep actual outcomes separate from estimated alternatives. Add an opt-in detail mode to `assess:human` to bound runtime.
- Verify identical replay scores, moves, RNG and final state with observation enabled and disabled. Inspect levels 16, 33 and 36 alongside close-win level 27. A different choice alone does not establish a mistake.

### 2. Measure difficulty across human attempts

**Prerequisite.** Current exports contain wins. Estimating retries and first-attempt success requires the other outcomes.

- Extend [campaign replay storage](../../src/campaign/replays.ts) and [game transitions](../../src/machine/game-machine.ts) with a versioned attempt record. Capture a stable attempt ID, opening definition, engine revision, booster use and outcome. Preserve the ID on resume. Keep losses, restarts and abandonment distinguishable. Support legacy winning exports.
- Deduplicate by attempt ID. Report completed-attempt win rates, first-attempt wins, attempts to first clear and abandonment separately. Show denominators and separate booster-assisted runs. Require complete history for first-attempt claims.
- Verify a loss, restart, reload and win sequence. Reimport overlapping exports and confirm the counts stay fixed. Legacy wins remain usable for margin comparisons.

### 3. Calibrate a human-like move policy

**Prerequisite.** Collect representative decision traces and both winning and losing attempts. Wins alone bias the model toward successful strategies.

- Add a policy under `src/solver/` using [legal commands](../../src/domain/legal-commands.ts). Start with interpretable weights for objectives, special creation, combinations and setup moves. Use a separate seeded stream for choice variability.
- Fit on calibration attempts. Reserve unseen levels or later batches for evaluation and keep duplicate attempts together. Compare with greedy and rollout on the same positions and openings.
- Publish held-out move agreement, win-rate error and winning-margin error with sample sizes. Verify reproducibility and independence from future refill RNG. Retain the simpler reference if the new policy fails to improve held-out predictions.

## Delivery checklist

Use nvm and pnpm. Document the command, defaults, input versions, seed split, computational budget and failure behavior. Report engine failures separately. Verify a known opening, a close finish, a losing run and a repeated deterministic run where applicable. Record the revision and sample sizes with each result. Keep proposed budget changes reviewable independently from assessor changes.
