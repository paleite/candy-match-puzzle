# Implementation plan — remaining work

## Goal and baseline
Complete the original match-three campaign without replacing the existing engine. The provisional [rule ledger](specification/rule-ledger.md) governs mechanics; controlled King observations remain deferred by maintainer decision. No verified parity claim. ESLint adoption is complete.

## Current state
Implemented in source: playable matches, specials, blockers, seeded refill, logical scheduler, Pixi/GSAP presentation, XState attempt lifecycle, sequential campaign, JSON editor and headless simulation. Implementation does not imply full mechanical or device verification. See [architecture](architecture.md).

## Execution order
| ID | Work | Status |
|---|---|---|
| 01 | [Direct versus adjacent damage](implementation/01-mechanical-correctness.md) | Executable plan — runtime pending |
| 02 | [Match-wave creation protection and special activation](implementation/02-match-wave-protection.md) | Executable plan — runtime pending |
| 03 | [Presentation ownership, lossless event delivery and independent input](implementation/03-presentation-and-input.md) | Executable plan — runtime pending |
| 04 | [Scoring, stars and objective model](implementation/04-scoring-and-objectives.md) | Executable plan — runtime pending |
| 05 | [Graphical level editor and difficulty calibration](implementation/05-editor-and-calibration.md) | Executable plan — runtime pending |
| 06 | [Campaign rewards and boosters](implementation/06-campaign-and-boosters.md) | Executable plan — runtime pending |
| 07 | [Original artwork and audio](implementation/07-artwork-and-audio.md) | Executable plan — runtime pending |
| 08 | [PWA and lifecycle](implementation/08-pwa-and-lifecycle.md) | Executable plan — runtime pending |

Apply the linked plans in numeric order. Each plan assumes earlier plans are already applied. Each package contains exact file paths, symbols, complete implementation code, invariants, failure behavior, verification and acceptance criteria. Do not create parallel engines or replace existing modules merely to match historical proposed paths. Keep documentation-only changes separate from runtime implementation.

## Verification
For each implementation increment run pnpm typecheck, pnpm lint, pnpm build. Preserve existing quality gates. No new automated tests unless requested. Record manual scenario outcomes and exact CI revision in the PR. Keep documentation-only changes separate from gameplay.

## Acceptance
Every remaining increment has an executable specification and is implemented and verified independently. Preserve deterministic logical outcomes independent of animation speed, bounded scheduling, validated imports, idempotent rewards and unlimited retries. Original assets only. No ads or purchases.

## Historical provenance and evidence constraints
- The 2026-12-25 maintainer decision authorizes implementation from published descriptions, prior art and existing repository code. Controlled observations remain deferred. The decision does not establish King parity.
- Every rule in the [rule ledger](specification/rule-ledger.md) remains provisional for King parity. Record rules as documented, adopted from prior art or a provisional project decision. Never label prior art as observed King behavior.
- The original workbench milestone implemented `EvidenceSchema` and `missingRules()` in `src/evidence.ts`. `missingRules()` is a coverage indicator, not an automatic release gate. No approved controlled observations were collected, and `docs/research/observations.json` was never created.
- Earlier selective reference inspection covered Water Sort orchestration and presentation separation (`src/lib/water-sort/machine/game-machine.ts`, `animation/presentation-scheduler.ts`, `animation/timelines.ts`), Cake Slice randomness, placement queue, lifecycle, persistence and Vite PWA update patterns (`src/game/random.ts`, `src/store/placement-queue.ts`, `src/lib/page-lifecycle.ts`, `src/lib/persistence.ts`, `vite.config.ts`), and Match3 Lab/Cocos/Match3Solver/Match3Toolkit/Pixi references recorded in [mechanical evidence](research/mechanical-evidence.md). These are engineering references, not King observations.
- Historical proposed paths in the [target contract](specification/target-contract.md) are not instructions to create duplicate modules. Extend the existing implementation owned in [architecture](architecture.md).
- Exact proprietary RNG, server experiments and hidden difficulty adjustment remain outside observable parity. The project retains original assets, unlimited retries, earned boosters only and no ads or purchases. No new automated tests are requested for these documentation plans.

## Limitations
This is a living index. Every work package has a linked executable plan. The plans specify implementation code but do not claim that runtime code is implemented or verified. Parity evidence remains provisional as recorded in each plan and the rule ledger.
