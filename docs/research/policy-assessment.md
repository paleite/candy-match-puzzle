# Non-human policy assessment

This guide documents the first three non-human assessors from the [implementation guide](non-human-assessors.md): **random legal moves**, **special-seeking** and **combination-seeking**. They are diagnostic visible-state policies and do not alter the greedy acceptance baseline or make parity claims.

## Run it

```sh
pnpm assess:policies -- --level 16,27,33,36,38,140 --runs 3 --decision-seeds 3 --samples 2 --setup-depth 2 --beam-width 4 --out /tmp/policy-assessment.json
```

Useful selections:

- `--level all`, a comma/range list (`16,27-30` or `level-140`) — default `all`.
- `--policies random,special,combination` — default all three.
- `--split calibration|evaluation` — default `evaluation`; uses the shared `seedForRun` sequence.
- `--start N --runs N` — `start + runs` must stay within the 100-seed split (defaults `0` and `1`).
- `--decision-seeds N` — repeat each opening with independent policy streams (default `1`, max `100`; use several to separate action luck from board luck).
- `--samples N` (1–8, default `2`), `--setup-depth N` (2–3, default `2`), `--beam-width N` (1–8, default `4`) — combination search budget. `setup-depth 2` allows a setup swap plus the activation swap; `3` allows one more setup swap.
- `--max-search-cost N` — optional per-attempt search-cost cap; exceeding it records `timeout`.
- `--out FILE` — atomic JSON report write; otherwise JSON prints to stdout. Progress prints to stderr.

The implementation is a headless runner in [`src/solver/policy-runner.ts`](../../src/solver/policy-runner.ts) (placed under `src/solver/` to match the implementation scope), shared visible scoring in [`src/solver/policy-scoring.ts`](../../src/solver/policy-scoring.ts), policies in [`src/solver/policies.ts`](../../src/solver/policies.ts), and CLI in [`tools/assess-policies.mjs`](../../tools/assess-policies.mjs). `seedForRun`, `levelFingerprint` and the existing attempt/report conventions are reused.

## Policy behaviour

- **Random legal moves** samples uniformly over directed legal commands from `legalCommands` using a separate seeded policy stream. It repeats decision seeds per opening and reports win counts and decision-outcome spread by opening.
- **Special-seeking** uses the shared visible scorer built from production `legalCommands`, `groups`, `creationSpecial`, `matchDamageEffect`, `planColorBombActivation` and Fish candidate scoring. It values special creation above activation, tracks preserved specials separately, and prefers a four-match creation over an ordinary triple even when the triple has more immediate damage. It measures creation, activation, conversion and preservation through actual recorded events rather than verification-tool heuristics.
- **Combination-seeking** uses `planCombination` and both activation origins. Immediate combinations are evaluated from planned footprints, conversions, Fish expectations and temporary wrapped effects. When no immediate combination is legal, it evaluates a bounded setup search over independent hypothetical scenario boards resolved through `resolveSwapTurn`; candidates are scored by expected objective progress, future combination value, setup moves and whether both partners survive adjacent and usable. Setup moves are penalized and never chosen over a better immediate combination.

### Audit of the existing stress strategies

The existing [`src/verification/strategies.ts`](../../src/verification/strategies.ts) selectors remain verification-only. They use the verification local-swap enumerator and static group scores; they do not model combination footprints, actual `creationSpecial` orientation, bomb/Fish target expectations, or recorded creation/activation categories. The new visible scoring module uses production domain APIs and keeps `src/solver` independent of `src/verification`; the production verifier was not modified.

## Report contract

The JSON report records `schemaVersion`, `policyVersion`, `seedAware: false`, git `revision`, `engineFingerprint`, optional `sourceFingerprint`, `split`, `start`, `runs`, `decisionSeeds`, selected `policies`, parameters and per-level reports. Each level report contains:

- **Per-attempt records** with policy, run, opening seed, decision seed/index, opening digest, status (`won`, `lost`, `engineFailure`, `timeout`, `inconclusive`), moves used/left, spare moves on wins, score/stars, remaining/objective state, objective shortfall, shuffles, search cost, accepted swap records (command IDs, indexes, axis, activation origin, combo kind), final state digest and RNG digest, event counts and setup/combo counters.
- **Per-opening records** with opening digest, attempt/valid/win counts, decision outcomes, decision-outcome spread and Wilson 95% interval.
- **Policy summaries** with attempt/valid denominators, outcome counts, win rates, median and mean spare moves on wins, wins with more than half the budget left (share of wins and of all valid attempts), opening win-rate mean/standard deviation/standard error, search cost, creations/conversions/activations by type, and combination setup attempts, setup conversions, combo activations, combo types, moves spent, combo objective progress and progress per combo.
- **Pairwise records** showing paired attempts, valid pairs and both/left-only/right-only/neither wins on matching opening and decision seeds.

All three policies receive `visiblePolicyState` (no `seed`, `itemRng`, `nextId`, `result` or `shuffles`). Combination hypothetical futures use synthetic scenario seeds derived only from the policy stream and turn, with the same scenario set for competing actions. A fixed decision seed produces the same action when only hidden fields change. Seed-aware beam search remains a separate labelled diagnostic.

Event summary definitions: `creationsByType` counts `creation` presentation events by special; `conversionsByType` counts `conversion` events; `activationsByType` counts activation `special` events by type, counting a wrapped activation once (ignoring the delayed `second` blast phase). Combo activation types are counted separately from swaps of two specials. Each in-place creation is counted once even when the occupant ID survives.

## Sample assessment (2027-01-02)

**Command:** `pnpm assess:policies -- --level 16,27,33,36,38,140 --runs 3 --decision-seeds 3 --samples 2 --setup-depth 2 --beam-width 4 --out /tmp/policy-focused-final.json`

**Revision:** `2903ba43fb4094ec63625b0e6602e032e918430d`; `policyVersion 1`; `seedAware false`; engine fingerprint `6e700554ba52fa0dc62c57a6a1a8dc7fb55b4b82d4c5bc9b7f68ccddd4dd5681`; source fingerprint `d7701d7958846afc957422f20a5e29cd544c7dfdf892e6e0c020a092ca4c0e4e`. Size: 6 levels × 3 evaluation seeds × 3 decision seeds = 54 attempts per policy (162 total). Zero engine failures, timeouts or inconclusive attempts. Wall time on the 10-core host: ~70 s.

| Level | Moves | Random wins / 9 (median spare) | Special wins / 9 (median spare) | Combination wins / 9 (median spare) | Combo setup → conversions / activations |
|---:|---:|---:|---:|---:|---:|
| 16 | 25 | 1 (2) | 9 (10) | 8 (6) | 28 → 18 / 22 |
| 27 | 30 | 0 (—) | 6 (9) | 6 (5.5) | 23 → 14 / 18 |
| 33 | 31 | 0 (—) | 9 (1) | 8 (10.5) | 22 → 17 / 17 |
| 36 | 28 | 0 (—) | 9 (8) | 7 (6) | 17 → 10 / 18 |
| 38 | 27 | 2 (2) | 6 (8.5) | 7 (14) | 25 → 20 / 23 |
| 140 | 40 | 0 (—) | 6 (12) | 6 (9.5) | 29 → 17 / 21 |

**Totals:** random 3/54 wins (5.6%), special 45/54 (83.3%), combination 42/54 (77.8%). Mean search cost per attempt: random 717, special 669, combination 10,007 (combination min 3,976, max 15,724). Combination setup attempts 144 → 96 conversions; combo activations 119; moves spent 1,270; combo objective progress 1,233 (10.36 per combo).

These are small-sample heuristic results, not acceptance measurements. **Human evidence is separate:** the [human replay workflow](human-replay-workflow.md#first-same-opening-screen) reports human margins of 17/16/18/14 moves left and greedy-same-opening results on levels 16/33/36/38, plus a last-move win on level 27. The automated sample above shows the same broad picture that level 38 is easy for special/combination policies (and occasionally random), while levels 16/33/36 reward special-seeking; it does not prove a human-like policy or replace human samples. No level budgets were changed.

## Level 140 seed 1000284 (evaluation index 44)

**Command:** `pnpm assess:policies -- --level 140 --start 44 --runs 1 --decision-seeds 1 --samples 2 --setup-depth 2 --beam-width 4 --out /tmp/policy-level140-44.json`

**Revision:** `2903ba43fb4094ec63625b0e6602e032e918430d`; same engine/source fingerprints as above; 40-move budget; zero engine failures. Output is deterministic.

| Policy | Result | Moves used | Spare moves | Score | Search cost |
|---|---:|---:|---:|---:|---:|
| Random | lost | 40 | — | 9,320 | 806 |
| Special-seeking | won | 15 | 25 | 88,010 | 416 |
| Combination-seeking | won | 30 | 10 | 43,880 | 9,368 |

Actual combo sequences (move number, kind, first→second board index, activation origin = second index):

- **Special-seeking:** move 6 `double-wrapped` 62→61 (origin 61); move 8 `wrapped-striped` 42→41 (origin 41). No setup decisions were reported (`setupAttempts 0`); combos were immediate. Score 88,010, 15 moves used.
- **Combination-seeking:** move 8 `double-wrapped` 62→61 (origin 61); move 14 `wrapped-striped` 42→41 (origin 41). Setup attempts 4, setup conversions 2, combo activations 2, combo progress 28 (14 per combo). Score 43,880, 30 moves used.
- **Random:** move 8 `striped-striped` 25→26; move 21 `striped-striped` 62→54; lost after 40 moves.

For reference, the existing greedy/rollout tool (`pnpm assess:budget -- --level 140 --start 44 --runs 1`) still reproduces a win: greedy 7 spare moves (33 used) and four-sample depth-two rollout 34 spare moves (6 used), both zero engine failures. At the pre-correctness reference snapshot `744d5a9`, the same command gave greedy 10 spare and rollout 33 spare (7 moves used); the correctness pass changed rollout to 6 moves used while preserving feasibility. Comparisons are pinned to engine revision 2 and the engine fingerprint above; the new visible policies are a separate diagnostic.

## Limitations and verification

- Small focused samples (3 seeds × 3 decision seeds) and heuristic weights; no calibration on tuning seeds and no held-out campaign claim. Use `--runs 100` where feasible and disclose smaller samples.
- Combination setup search is bounded by `samples`, `setupDepth` and `beamWidth`; it evaluates only the top-ranked beam candidates, so it can miss longer or lower-ranked setups. Search cost is an operation counter, not wall time; `timeout` is a cumulative search-cost cap, not a wall-clock guarantee.
- All policies are visible-only and do not see actual refill RNG or allocation state; hypothetical futures use independent synthetic scenarios. This makes them reproducible but not seed-aware optimizers. Beam search and rollout remain separate diagnostics.
- Event counts distinguish creations, conversions and activations from recorded events; delayed wrapped second blasts are not counted as a second activation. Combo activation counts come from actual swaps of two specials and may differ from event counts for conversions.
- Runner placed under `src/solver/` instead of `src/simulation/` to respect the implementation scope boundary; no production UI/baseline imports it.

**Verification:** `tests/domain/policy-assessors.test.ts` has 20 deterministic tests covering shared openings, replayable command IDs/directions/terminal digests/RNG digests, deterministic reruns, loss/engine-failure/timeout classification, opening uncertainty and paired start offsets, random directed sampling and no-move handling, four-vs-triple and five-with-special creation/activation event counts, all listed immediate combinations and both origins, directional footprints, setup over immediate progress, a cascade that destroys the intended partner, and hidden-stream independence. Full project verification: `pnpm typecheck`, `pnpm lint`, `pnpm test` (35 files / 366 tests), `pnpm build` and `git diff --check` passed after the final code edit. The focused sample was repeated after the final scoring edit with unchanged per-level win counts; deterministic reruns are verified in the tests. Level 140 seed 1000284 was rerun for this report and produced the recorded combo sequences and spare moves.

Known measured limitations: combination mean search cost is about 14–15× the non-combination policies on this sample; special-seeking wins more focused attempts than combination-seeking here despite lower search cost, so weights/search tuning remains a separate decision. No level budgets or baseline manifests were touched.
