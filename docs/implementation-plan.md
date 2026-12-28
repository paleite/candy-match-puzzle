# Implementation plan — work packages

## Goal and baseline
Complete the original match-three campaign without replacing the existing engine. The provisional [rule ledger](specification/rule-ledger.md) governs mechanics; controlled King observations remain deferred by maintainer decision. No verified parity claim. ESLint adoption is complete.

## Implementation status
Packages 01–09 are implemented in committed source: direct versus adjacent damage, match-wave protection, lossless sequenced presentation with presentation ownership and independent input, scoring and objectives, graphical level editor and calibration, campaign rewards and boosters, original artwork and audio, PWA/lifecycle support, preloaded resolution-aware artwork, jelly controls and hard-coded confirmations, persisted attempt state, compact viewport-prioritized HUD/campaign UI, board/effect choreography and vertical campaign gravity. Package 11 implements the approved Flash wrapped-four contract and replaces provisional armed/protection mechanics with explicit eligibility, Flash pattern-order matching, seeded MT anchor selection, persisted lastSwap and stability-gated temporary wrapped lifecycle; see [flash-reference-implementation-plan.md](research/flash-reference-implementation-plan.md) section 8 and `tests/domain/flash-reference.test.ts`. Package 10 is deferred: a future full-Pixi application shell replacing HTML presentation for unrestricted scene transitions. Source presence does not imply full mechanical, visual or device verification or device parity. See [architecture](architecture.md), the [implemented architecture schematic](diagrams/implemented-architecture.svg), and the [work-package plans](implementation/01-mechanical-correctness.md) for the implementation record.

The linked plans under `docs/implementation/` remain the implementation record. They document the target design, file paths, symbols, invariants and acceptance criteria that were applied. Verification results (typecheck, lint, build, manual scenarios) and exact commit revisions belong in PR #13 rather than being claimed here; they do not establish King parity.

## Work packages
| ID | Work | Status |
|---|---|---|
| 01 | [Direct versus adjacent damage](implementation/01-mechanical-correctness.md) | Implemented in source |
| 02 | [Match-wave creation protection and special activation](implementation/02-match-wave-protection.md) | Implemented in source |
| 03 | [Presentation ownership, lossless event delivery and independent input](implementation/03-presentation-and-input.md) | Implemented in source |
| 04 | [Scoring, stars and objective model](implementation/04-scoring-and-objectives.md) | Implemented in source |
| 05 | [Graphical level editor and difficulty calibration](implementation/05-editor-and-calibration.md) | Implemented in source |
| 06 | [Campaign rewards and boosters](implementation/06-campaign-and-boosters.md) | Implemented in source |
| 07 | [Original artwork and audio](implementation/07-artwork-and-audio.md) | Implemented in source |
| 08 | [PWA and lifecycle](implementation/08-pwa-and-lifecycle.md) | Implemented in source |
| 09 | [Presentation polish and direct-input parity](implementation/09-presentation-polish-and-input.md) | Implemented in source, including preload/UI/persistence polish and vertical campaign gravity correction |
| 10 | [Full-Pixi game application](implementation/10-pixi-full-application.md) | Deferred — future replacement of HTML presentation with a persistent Pixi scene graph |
| 11 | [Flash wrapped-four parity implementation](research/flash-reference-implementation-plan.md) | Implemented and tested (version-specific Flash contract; modern-client and unresolved static-probe limits documented) |

The linked plans were applied in numeric order, each assuming earlier packages. Each package contains exact file paths, symbols, implementation code, invariants, failure behavior, verification and acceptance criteria. Do not create parallel engines or replace existing modules merely to match historical proposed paths. Keep documentation-only changes separate from runtime implementation.

## Verification
For each work package run pnpm typecheck, pnpm lint and pnpm build at its implementation revision; record the results, manual scenario outcomes and exact CI or commit revision in PR #13. Preserve existing quality gates. No new automated tests unless requested. Keep documentation-only changes separate from gameplay.

## Acceptance
Every work package is implemented in source and verified independently. Preserve deterministic logical outcomes independent of animation speed, bounded scheduling, validated imports, idempotent rewards and unlimited retries. Original assets only. No ads or purchases. Acceptance evidence is tracked in PR #13 and does not establish parity.

## Historical provenance and evidence constraints
- The 2026-12-25 maintainer decision authorizes implementation from published descriptions, prior art and existing repository code. Controlled observations remain deferred. The decision does not establish King parity.
- Every rule in the [rule ledger](specification/rule-ledger.md) remains provisional for King parity. Record rules as documented, adopted from prior art or a provisional project decision. Never label prior art as observed King behavior.
- The original workbench milestone implemented `EvidenceSchema` and `missingRules()` in `src/evidence.ts`. `missingRules()` is a coverage indicator, not an automatic release gate. No approved controlled observations were collected, and `docs/research/observations.json` was never created.
- Earlier selective reference inspection covered Water Sort orchestration and presentation separation (`src/lib/water-sort/machine/game-machine.ts`, `animation/presentation-scheduler.ts`, `animation/timelines.ts`), Cake Slice randomness, placement queue, lifecycle, persistence and Vite PWA update patterns (`src/game/random.ts`, `src/store/placement-queue.ts`, `src/lib/page-lifecycle.ts`, `src/lib/persistence.ts`, `vite.config.ts`), and Match3 Lab/Cocos/Match3Solver/Match3Toolkit/Pixi references recorded in [mechanical evidence](research/mechanical-evidence.md). These are engineering references, not King observations.
- Historical proposed paths in the [target contract](specification/target-contract.md) are not instructions to create duplicate modules. Extend the existing implementation owned in [architecture](architecture.md).
- Exact proprietary RNG, server experiments and hidden difficulty adjustment remain outside observable parity. The project retains original assets, unlimited retries, earned boosters only and no ads or purchases. No new automated tests are requested for these documentation plans.

## Limitations
This is a living index. Every work package has a linked plan that remains the implementation record, and packages 01–08 are implemented in source. Implementation and verification records do not claim full mechanical, visual or device verification or King parity. Parity evidence remains provisional as recorded in each plan and the rule ledger. Verification and commit evidence belongs in PR #13.
