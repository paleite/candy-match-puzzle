# Non-human difficulty assessors — OMP implementation guide

Start with the [available methods](assessor-roadmap.md#available-today). All 15 entries below are **proposals for difficulty assessment**. The first release should deliver the random and special-seeking baselines on the same openings as production greedy. Add the combination and objective policies next, then the comparison report. Each section gives an implementation approach, report fields and a check for completion.

**Status (2027-01-02):** Phase 1 items 1–3 (random legal moves, special-seeking, combination-seeking) are implemented in `pnpm assess:policies`; see the [policy assessment guide](policy-assessment.md) for commands, report schema, sample results and verification. Item 4 (objective-focused) and later phases remain proposed.

## Shared contract

- Build one headless runner under `src/simulation/` with a proposed `pnpm assess:policies` entry point. Support level selection, policy selection, split, start index, run count and a JSON report. Reuse [seedForRun](../../src/simulation/simulator.ts), [level fingerprints](../../src/verification/fingerprint.ts) and existing attempt/report conventions. Keep existing CLI defaults stable.
- Generate each opening once per level and seed. Give every policy the same starting snapshot. Enumerate both directions through [legalCommands](../../src/domain/legal-commands.ts). Resolve actual commands through [the domain recorder](../../src/domain/recording.ts). Capture command IDs, directions and terminal state for replay. Compare deterministic reruns, including score, objectives and both RNG states.
- Visible policies receive a projection without live RNG streams or seed-derived shortcuts. Use independent seeded randomness for policy choices and hypothetical futures. Give competing actions the same scenario set at each decision. Verify that changing hidden streams alone leaves the chosen action unchanged for a fixed decision seed. Label seed-aware search separately.
- Record revision, engine and level fingerprints, policy version, parameters, split, seed, decision seed, search cost, status, moves used, spare moves on wins, objective shortfall and shuffle count. Distinguish loss, engine failure, timeout and inconclusive search. Report denominators, paired wins, median spare moves, share of all valid attempts winning with over half left, and uncertainty by opening seed. Preserve individual attempts for later analysis.
- Tune on calibration seeds. Confirm on held-out evaluation seeds. Start with a small deterministic smoke run. Use the same 100 seeds per split for campaign comparisons where feasible and disclose smaller samples. Compare policies at stated computation budgets. Keep the existing greedy acceptance rules until independently calibrated.

## Phase 1 — playable policies

### 1. Random legal moves

Adapt the random selector in [verification strategies](../../src/verification/strategies.ts). Sample uniformly over legal directed commands with a separate reproducible policy stream. Repeat several decision seeds per opening to separate action luck from board luck. Report wins by opening and spread across random choices. Check a single legal pair, both orientations and repeatability. A board with no legal command must follow normal terminal or shuffle handling.

### 2. Special-seeking solver

Audit the existing stress strategy against production legality and scoring. Extract reusable scoring into a shared module so production code stays independent of verification tools. Prefer creating specials and distinguish creation, activation and preservation. Count actual creations and activations by type from recorded events. Check a choice between an ordinary triple and a four, plus a five containing an existing special. Count an in-place transformation once even when the ID survives.

### 3. Combination-seeking solver

Use [combination semantics](../../src/domain/combinations.ts) and the [rollout scenario approach](../../src/solver/rollout.ts). Evaluate immediate combinations and bounded two- or three-swap setups. Score expected objective progress, setup cost and the chance that both partners survive adjacent and usable. Compare both activation origins. Cover bomb + wrapped, bomb + striped, striped + wrapped, double wrapped, double bomb and Fish combinations. Report setup attempts, conversions to actual combos, moves spent and progress per combo. Check a board where the best setup sacrifices immediate progress and a board where a cascade destroys the intended partner.

### 4. Objective-focused solver

Use [objectiveState and objectiveShortfall](../../src/domain/scoring.ts) to score expected reduction in outstanding orders, jelly and frosting. Normalize by initial requirements and cap credit at the remaining amount. Allow bounded credit for opening blocked access. Compare with greedy on boards where high score conflicts with clearing the last objective. Report progress by objective, stalled turns and the final unmet requirement. Verify completed orders earn no additional objective credit.

## Phase 2 — explain difficulty

### 5. Skill-ladder assessment

Join policy results by level fingerprint, split, seed and opening digest. Begin with random, greedy, special, combination, objective and rollout. Add MCTS when available. Report paired win/loss counts, common-win margin differences and ranking reversals across levels. Require matching openings and expose missing pairs. Measure the ordering empirically. Seed-aware policies belong in a separate feasibility column.

### 6. Seed sensitivity

Cross several fixed openings with several independent hypothetical refill streams per opening. Hold policy randomness fixed for each paired comparison. Retain the original seeded run as a control. Report between-opening variation, within-opening variation, extreme easy wins and frequently losing openings. Verify identical opening digests within each group. Cluster uncertainty by opening. A hard sample alone cannot prove impossibility.

### 7. Move criticality

Sample opening, middle and late decision states. For each legal directed action, estimate win probability using matched hypothetical continuations and a fixed follow-up policy. Report the gap between the top two choices, the fraction within a declared tolerance of the best and sample uncertainty. Group equivalent outcomes when measuring meaningful choice count. Check symmetric moves, a forced choice and a direction-sensitive stripe combination. Leave unresolved comparisons tied when sampling noise dominates.

### 8. Recovery after mistakes

Reuse the criticality snapshots. Compare an unperturbed policy with versions forced to take one or several weaker legal choices before resuming the same policy. Choose mistakes on a separate scenario set from the evaluation set. Report paired win-rate loss, extra moves on common wins and recoveries by mistake depth. Check that zero perturbations reproduce the control and that an early terminal state ends the trial.

## Phase 3 — deeper search and board analysis

### 9. Monte Carlo Tree Search (MCTS)

Extend rollout with a tree of visible decision states and sampled chance outcomes. Start with UCT selection, bounded expansion, greedy playouts and win-probability backup. Key nodes by visible state including moves and objectives. Track action visits, estimated values, simulated transitions and depth. Choose by visits with deterministic ties. Check a forced win and reproducibility at a fixed simulation count. Compare against flat rollout at equal transition budgets.

### 10. Structural difficulty analysis

Extend [existing structural diagnostics](../../src/simulation/difficulty.ts) using [transport](../../src/domain/transport.ts) and level topology. Identify narrow supply paths, isolated target regions, mandatory blocker layers and dependence on special reach. Distinguish a geometric bottleneck from a proven lower bound. Check open, split, portal and blocked layouts. Compare predictions against held-out residual shortfall by objective.

### 11. Cascade dependency

Trace each accepted swap through resolution waves. Attribute direct, chain-reaction and refill progress using event causes and occupant history. Report ambiguous attribution separately. Exclude post-win bonuses. Resample refills for the same action to estimate outcome sensitivity. Compare direct-only progress with total progress and win variation. Verify progress reconciles with objective deltas on a simple triple, a chained blast and a refill cascade.

### 12. Expectimax search

Alternate visible action maximization with probability-weighted refill outcomes. Enumerate tiny tractable cases exactly. Use documented sampling or pruning for larger trees and report approximation limits. Reuse the rollout value function initially. Check a hand-computable two-outcome position, probability normalization and convergence as samples grow. Compare cost and action choices against rollout and MCTS.

### 13. Near-optimal seeded search

Extend [beam search](../../src/solver/beam.ts) with iterative depth limits or branch-and-bound on complete seeded states. Use replayed beam paths as upper bounds. Prune only with justified lower bounds when claiming optimality. Include RNG, remaining resources, mutable layers and relevant lifecycle state in dominance checks. Report best verified move count, proven lower bound, gap and exhausted budget. Cross-check tiny boards by exhaustive enumeration. Reserve “minimum” for completed proofs.

## Phase 4 — resource and learned policies

### 14. Booster dependency

Pair booster-free runs with fixed inventories using [booster commands](../../src/domain/boosters.ts) and `resolveBoosterTurn`. Compare hammer, shuffle, extra moves and selected combinations separately. Document when the policy spends each resource. Report paired wins gained and lost, inventory consumed, extra moves granted and normalized remaining budget. Check rejected actions, ineffective shuffles and zero-inventory equivalence. A measured benefit is policy-specific.

### 15. Reinforcement learning agent

After the deterministic runner and held-out comparisons are stable, expose a headless training adapter with visible observations, a legal-action mask and step/reset methods. Start with win reward and bounded objective shaping. Keep training levels and seeds separate from evaluation. Version the checkpoint, training data split, policy RNG and inference budget. Check illegal-action rate, deterministic inference and performance on unseen layouts against greedy, rollout and MCTS. Require evidence of generalization before using predictions for tuning.

## OMP integration and verification

Follow [AGENTS.md](../../AGENTS.md). The parent owns shared types, runner, package scripts, aggregation and integration. Freeze those interfaces first. Assign independent policy files or read-only investigations to parallel deepseek-flash workers with exclusive writable paths. Use ds-low for data collection, ds-high for bounded policies and ds-max for search, RNG isolation and ambiguous mechanics. Workers run focused checks and return evidence. The parent runs project checks and commits verified increments.

- Revisit level 140, evaluation index 44 (seed 1000284). Record the actual combo sequence and spare moves. The [correctness pass](difficulty-assessment.md#focused-level-140-budget-assessment-2027-01-01) changed the recorded rollout from seven moves used to six. Pin comparisons to the engine revision.
- Compare automated findings with [human margins](human-replay-workflow.md#first-same-opening-screen) on levels 16, 33, 36 and 38 and the last-move win on 27. Keep human evidence separate from simulated win rates.
- For each delivered item update the [inventory](assessor-roadmap.md), document the runnable command, sample report, measured costs, limitations and verification revision. Make tuning recommendations separately from implementation.
