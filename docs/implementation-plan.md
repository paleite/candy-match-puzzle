# Implementation plan — remaining work

## Goal and baseline
Complete the original match-three campaign without replacing the existing engine. The provisional [rule ledger](specification/rule-ledger.md) governs mechanics; controlled King observations remain deferred by maintainer decision. No verified parity claim. ESLint adoption is complete.

## Current state
Implemented in source: playable matches, specials, blockers, seeded refill, logical scheduler, Pixi/GSAP presentation, XState attempt lifecycle, sequential campaign, JSON editor and headless simulation. Implementation does not imply full mechanical or device verification. See [architecture](architecture.md).

## Execution order
| ID | Work | Status |
|---|---|---|
| 01 | [Direct versus adjacent damage](implementation/01-mechanical-correctness.md) | Concrete patch specified |
| 02 | Match-wave creation protection and special activation | Detailed plan pending |
| 03 | Presentation ownership, lossless event delivery and independent input | Detailed plan pending |
| 04 | Scoring, stars and objective model | Detailed plan pending |
| 05 | Graphical level editor and difficulty calibration | Detailed plan pending |
| 06 | Campaign rewards and boosters | Detailed plan pending |
| 07 | Original artwork and audio | Detailed plan pending |
| 08 | PWA and lifecycle | Detailed plan pending |

Do not treat pending rows as executable instructions. Expand each against current main with exact code, file paths, symbols, invariants, failure behavior and acceptance checks before delegating. Do not create parallel engines or replace existing modules merely to match historical proposed paths.

## Verification
For each implementation increment run pnpm typecheck, pnpm lint, pnpm build. Preserve existing quality gates. No new automated tests unless requested. Record manual scenario outcomes and exact CI revision in the PR. Keep documentation-only changes separate from gameplay.

## Acceptance
Every remaining increment has an executable specification and is implemented and verified independently. Preserve deterministic logical outcomes independent of animation speed, bounded scheduling, validated imports, idempotent rewards and unlimited retries. Original assets only. No ads or purchases.

## Limitations
This is a living index, not a complete implementation package. Only linked concrete patches are ready for delegation; pending plans must be authored first.
