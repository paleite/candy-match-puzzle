# Implementation Plan: Mechanical fidelity regression audit

## Goal

Correct confirmed domain-mechanics defects against the current Candy Crush Saga reference direction while preserving the existing deterministic resolution architecture. The work establishes a real domain test runner, deterministic board fixtures, regression coverage for the P0 and P1 cases in the audit brief, and executable fixes for every confirmed implementation defect.

## Audit baseline

- Repository: `/Users/patrickeriksson/dev/candy-match-puzzle`
- Audited revision: `d1c09a01aade3b43b94884bc068db464c0e2d9b7`
- Inspected current `main`: `d1c09a0` (no commits since the audited revision at the start of this pass)
- `AGENTS.md`, `docs/specification/rule-ledger.md`, `docs/research/mechanical-evidence.md`, `docs/implementation/01-mechanical-correctness.md`, `docs/architecture.md`, `docs/specification/target-contract.md`, `docs/implementation-plan.md`, `src/domain/**`, `src/levels/schema.ts`, `eslint.config.mjs`, `tsconfig.json`, `vite.config.ts`, `package.json` and the PR template were inspected.
- `ste-implementation-plans.md` exists at `/Users/patrickeriksson/dev/skills/ste-implementation-plans.md`; its rules are applied to this plan.

## Reference evidence used

- King official “Learn all about the Fish” (`25385670407709`): Fish is created by a 2x2 square and activates when swapped with an adjacent candy, clearing obstacles and candies. Classification: **verified documented reference behavior** for creation and activation.
- King official “Creating and combining Special Candies” (`211939685`): 4-line Striped, T/L Wrapped, 5-line Color Bomb, 2x2 Fish; Wrapped clears a 3x3 area; Fish swaps with an adjacent candy. Classification: **verified documented reference behavior** for formation shapes and basic activation.
- King official “Which Blockers can I find in the game?” (`360000754717`): Licorice Swirls can drop and move around the board, are resistant to blasts and stop blasts, and are cleared by adjacent matches; Licorice Locks prevent a candy from dropping or switching. Classification: **verified documented reference behavior** for movement, blast blocking and Lock behavior; direct swap eligibility for Swirls is established by the Fandom Liquorice Swirl page (“first blockers that can be selected and switched with candies”, not with Color Bomb) as **corroborated observation**, not King documentation.
- Fandom Striped Candy: 4 in a row creates a vertically striped candy, 4 in a column creates a horizontally striped candy. Historical guides describe swipe-direction orientation. Classification: **contradictory evidence**; retain the current matched-line rule as a provisional project decision and document the conflict.
- Fandom Colour Bomb combinations: Color Bomb + Striped converts same-color candies into a horizontal-vertical alternating pattern from top-left; mentions platform-dependent activation of existing converted specials. Classification: **corroborated observation**.
- Fandom Wrapped Candy / King Community: second blast waits until candies finish dropping. Classification: **corroborated observation**.
- King Community (2025): Fish + Fish creates 3 fish; early March 2025 reports said Fish + wrapped / Fish + striped “no longer works,” but King Community announcements and the April/May 2025 Fish rework updates clarified that Fish+Striped and Fish+Wrapped work with one fish (striped row/column or 5×5 blast). Current behavior was implemented in the later pass 9; this audit section is historical.

No live controlled modern-client recordings were captured in this pass. Expectations derived from the brief and documentation are labelled provisional where noted.

## Confirmed source-backed findings

### P0-1 Premature cascade matching

**Source:** `src/domain/resolution.ts` `advanceResolution` arrival case removes the occupant from `moving` and schedules `match` at the same tick; `src/domain/match-resolution.ts` `resolveMatches` filters only `state.moving`; `src/domain/transport.ts` `applyTransport` commits logical destinations immediately; `src/domain/event-queue.ts` phase order is effect, arrival, match, transport, input, terminal.

**Current behavior:** An arrival releases match eligibility before the transport phase has decided whether the occupant will move again. A settled triple or four-match can resolve before a committed incoming candy lands adjacent in the same row or column, changing the classification to a four-match or five-match, or before a moving candy completes its gravity path. All pending arrivals are not considered by match resolution.

**Target behavior:**

- Add a `settling: ReadonlySet<number>` to `Resolution` (or an equivalent minimal arrival-settlement set).
- The arrival handler removes the occupant from `moving`, adds it to `settling`, schedules `transport`, and does not schedule `match`.
- The transport handler plans transport using `moving` only, applies transfers, moves transferred occupants back into `moving` and removes them from `settling`, then clears `settling`. If any arrival was processed this tick, the transport handler schedules one `match` event at the current tick. Earlier-phase selection runs that match after transport planning.
- `resolveMatches` excludes both `moving` and `settling` occupants.
- When a settled pattern exists and a pending arrival in `state.queue.pending` is a committed moving occupant with the same color as the pattern and a destination orthogonally adjacent to any pattern cell, `resolveMatches` defers resolution. It schedules a retry `match` at the earliest pending arrival tick; the transport handler also schedules match after the final arrival.
- Unrelated falling activity in another column or far from the pattern must not defer the match.
- Existing command-triggered match scheduling remains immediate: `acceptCommand` schedules match at the swap tick before transport.
- Preserve stable identities, integer logical ticks, explicit event phases, same-tick arrival grouping, and bounded resolution.

**Tests:** `tests/domain/cascade-settlement.test.ts` plus fixture helpers in `tests/domain/fixtures.ts`.

**Acceptance:** Three settled blue plus one incoming adjacent blue resolves as a four-match (one stripe), not a triple. Four settled plus fifth resolves as a five-match (Color Bomb). Two incoming candies across ticks wait and combine as five. Intermediate transport arrivals do not resolve premature matches. Unrelated falling in another column does not delay an independent match. Diagonal and portal arrivals respect the same localized wait. Gravity-generated T, L and square formations classify correctly.

### P0-2 Fish swap validation

**Source:** `src/domain/interaction.ts` `validateCommand`; `src/domain/shuffle.ts` `hasLegalCommand`.

**Current behavior:** Fish + ordinary candy is valid only when the swap creates a match, because only Color Bomb + ordinary has a no-match exception. Modern official Fish documentation says swapping a Fish with an adjacent candy activates it.

**Target behavior:** `validateCommand` accepts a swap of Fish with an adjacent ordinary (non-licorice, non-armed, no overlay) candy without requiring a match. Two specials continue to combine. Overlay/locked occupants, armed occupants and moving/stale identities remain invalid. Fish + licorice without a match remains invalid because licorice is not a color candy. `hasLegalCommand` automatically stays consistent by calling `validateCommand`.

**Tests:** `tests/domain/interaction-validation.test.ts`.

**Acceptance:** Fish + ordinary no match accepted; Fish + ordinary creating a match accepted; Fish + special accepted via combination; Fish + overlay rejected; Fish + licorice no-match rejected; board whose only legal action is a Fish activation reports a legal command and validates the swap.

### P0-3 Incorrect special activation during ordinary swaps

**Source:** `src/domain/command-resolution.ts` `acceptCommand`; `src/domain/interaction.ts` `validateCommand`; `src/domain/specials.ts` `groups`.

**Current behavior:** Any single-special swap accepted by `validateCommand` enters `else if (left.special || right.special)` and pushes `{ cells: [anchor] }`, activating the special even when the resulting match contains only the ordinary partner endpoint and does not include the special's destination.

**Target behavior:** In the single-special branch, compute the swapped board and `groups` membership. Activate the special only when the special's destination anchor belongs to at least one resulting match group. If only the ordinary endpoint matches, skip the special effect and continue to `resolveMatches`; the special remains at its destination. Keep two-special combinations and Color Bomb explicit targeting paths unchanged. Activation is never inferred solely from endpoint presence.

**Tests:** `tests/domain/interaction-validation.test.ts` and `tests/domain/command-resolution.test.ts`.

**Acceptance:** Ordinary completes a match at its destination while special does not belong to a match: swap accepted, special not activated, match resolved; both swap directions tested. Inverse where special belongs to the match: special activates. Two independent matches with one containing the special: only the matching special activates. Specials consumed by a match and explicit special combinations retain their behavior.

### P0-4 Licorice swap eligibility

**Source:** `src/domain/interaction.ts`, `src/domain/command-resolution.ts`, `src/domain/transport.ts`, `src/domain/damage.ts`, `src/domain/effects.ts`.

**Evidence:** Official blockers page says Licorice Swirls drop and move; Fandom says they can be selected and switched with candies but not Color Bomb. Current implementation accepts match-making licorice swaps, rejects Color Bomb + licorice, does not let licorice be matched, stops stripes at licorice, removes licorice on adjacent match/hit, and transports licorice as an occupant.

**Decision:** Do not reject licorice swaps generally. Add tests for both swap directions with a match, no-match rejection, Color Bomb + licorice rejection, hasLegalCommand consistency, stripe stopping, adjacent clearing, transport movement and blast resistance. Update the rule ledger from “movable” to the corroborated swap/blast contract. If a later controlled recording shows Swirls cannot be swapped directly, the authoritative change point is `validateCommand`.

### P1-5 Match classification and overlapping formations

**Source:** `src/domain/specials.ts` `groups`.

**Current behavior:** Builds maximal horizontal/vertical runs and 2x2 squares, unions patterns through shared cells, and applies precedence: 5+ line Color Bomb, intersection Wrapped, horizontal 4 vertical stripe, vertical 4 horizontal stripe, square Fish. One special per connected group.

**Action:** Add `tests/domain/special-groups.test.ts` covering 6-line, plus, 4x3 intersection, 5x3 intersection, square with 3/4/5-line, multiple overlapping squares, 2x3, 3x3, multiple squares linked through a shared candidate, and disjoint adjacent triples. Do not replace union-through-shared-cells with flood fill. Record any case whose reference outcome is unresolved rather than asserting King parity.

### P1-6 Special creation anchors

**Source:** `src/domain/match-wave.ts` `chooseCreationAnchor`; `src/domain/match-resolution.ts` `resolveMatches` `preferredAnchors`.

**Current behavior:** Preferred swap destinations, then intersections row-major, then remaining matched cells row-major; excludes specials, armed, licorice and overlay. Player swaps pass `[second, first]`; cascade matches pass no preference and get top-left bias.

**Action:** Add `tests/domain/creation-anchor.test.ts` verifying player destination preference, source fallback, intersection fallback and skipped ineligible cells. Classify cascade top-left/anchor selection as provisional implementation behavior, not verified King behavior. Do not infer reference behavior from deterministic implementation.

### P1-7 Stripe orientation

**Source:** `src/domain/specials.ts` `groups`; `src/domain/match-resolution.ts`; `src/domain/interaction.ts`.

**Current behavior:** Horizontal 4 creates `'vertical'` stripe; vertical 4 creates `'horizontal'` stripe. This matches modern Fandom wording but contradicts historical swipe-direction guides when the swipe is perpendicular to the matched line.

**Action:** Add tests for the complete swap/match orientation matrix and gravity/diagonal/portal generated matches under the current matched-line contract. Document contradictory historical evidence as unresolved. Do not change orientation without a controlled modern observation.

### P1-8 Wrapped Candy second-blast timing

**Source:** `src/domain/delayed-effects.ts` `scheduleWrappedEffect`, `resolveWrappedEffect`; `src/domain/execute-effects.ts`; `src/domain/transport.ts`.

**Current behavior:** Delays while `state.moving.has(occupantId)`. Event phase effect runs before arrival; an occupant can become logically stationary at an intermediate transport destination only if settlement state is not carried across the transport decision.

**Target behavior:** Keep stable-identity tracking and wave-scoped delayed effect. Extend the guard to `state.moving.has(occupantId) || state.settling.has(occupantId)` and verify the second blast runs only after the armed occupant reaches its final settled destination. Preserve the first blast and delayed scheduling when gravity paths are multi-cell, diagonal or portal.

**Tests:** `tests/domain/wrapped-timing.test.ts`.

**Acceptance:** One-cell, multi-cell, intermediate destination, diagonal, portal, multiple armed Wrapped Candies, and another effect hitting an armed Wrapped Candy all produce the second blast only after final settlement.

### P1-9 Special Candy combinations

**Source:** `src/domain/combinations.ts` `planCombination`; `src/domain/command-resolution.ts` `acceptCommand`; `src/domain/execute-effects.ts`.

**Action:** Add `tests/domain/combinations.test.ts` covering all 15 unordered special pairs in both swap directions using stable fixture identities. Verify the existing provisional matrix, 3 Fish for Fish+Fish, alternating horizontal/vertical Color Bomb+Stripe conversions, Color Bomb conversions of eligible same-color candies, protected/converted activation ordering, and both Fish+Stripe/Fish+Wrapped execution paths. Record modern community reports that Fish+Stripe and Fish+Wrapped “no longer work” as contradictory evidence; do not replace the project matrix without a controlled recording.

### P1-10 Effect execution and protection

**Source:** `src/domain/match-wave.ts`, `src/domain/match-resolution.ts`, `src/domain/execute-effects.ts`.

**Action:** Add `tests/domain/protection.test.ts` for newly created special at a cell also hit by another match group, new special hit by delayed effect from same originating wave, new special hit by independent subsequent wave, existing special hit by multiple simultaneous effects, multiple delayed effects same wave, activation after movement and an anchor whose original occupant survives damage. Preserve wave-scoped deduplication and protection; correct only if a test confirms over/under-protection.

### P1-11 Blocker damage semantics

**Source:** `src/domain/damage.ts` `applyDamage`; `src/domain/special-effects.ts` `matchDamageEffect`; `src/domain/effects.ts`.

**Action:** Add `tests/domain/blocker-damage.test.ts` for overlay/jelly combinations (single/multi overlay, single/double jelly, ordinary matches, direct effects, repeated effects), multilayer frosting hit by one match from multiple directions, multiple independent match groups in one wave, multiple specials, repeated Wrapped pulses, licorice stripe stop/propagation/destruction/adjacent damage/transport. Documentation must mark unverified King layer interactions as provisional project decisions. Do not add universal per-wave deduplication.

### P1-12 Gravity topology consistency

**Source:** `src/domain/transport.ts` `planTransport`; `src/domain/spawn.ts` `spawnDispensers`; `src/domain/topology.ts`.

**Current defect:** Explicit edges do not check `hasVerticalSupply` for diagonal edges, and explicit edges/spawn allow destination overlay while dynamic fallback rejects destination overlay. `hasVerticalSupply` treats an overlay-locked occupied cell as potential supply.

**Target contract:**

- Export `canReceiveCandy(game, index)` from `src/domain/transport.ts`: playable, empty, no frosting, no chocolate. Overlay is allowed as a destination because the cell must be fillable and overlay locks the occupant when present.
- Use `canReceiveCandy` for explicit edges, dynamic fallback destinations and `spawnDispensers`.
- Source movement still requires a non-moving, non-overlay occupant on playable terrain.
- Explicit `diagonal` edges apply `hasVerticalSupply` like dynamic diagonal fallback. `vertical` and `portal` retain their explicit priorities.
- `hasVerticalSupply` treats an occupied overlay cell as blocking path and supply.
- Preserve immutable snapshots, disjoint endpoint reservations and occupant identity.

**Tests:** `tests/domain/transport.test.ts`.

### P2-13 Chocolate spread causality

**Source:** `src/domain/gameplay-rules.ts` `completeCommands`; `src/domain/causality.ts` `recordDamage`.

**Current defect:** The vacancy loop adds causes for every vacant cell whenever `state.moving.size > 0`, so unrelated transport activity anywhere on the board delays command completion and chocolate spread.

**Target:** Remove the global `state.moving.size` vacancy suppression. Keep `pendingCauses` derived from pending effects and pending arrivals whose destination carries the command cause. Preserve per-command `chocolateCommands` attribution, chocolate-removal suppression and seeded spread selection. Add tests for two independent actions, independent cascades, chocolate destroyed by one action but not another, delayed Wrapped effect, and vacancy in one region while another region falls.

## Test infrastructure

- Add `vitest` as a dev dependency and `"test": "vitest run"` to `package.json`.
- Add `tests` to `tsconfig.json` include so typecheck and typed ESLint cover tests.
- No duplicate rules implementation in tests. Tests import domain exports directly.
- `tests/domain/fixtures.ts` provides:
  - whitespace-token ASCII board layouts with `.` empty, `R/B/G/Y/P/O` colors and suffixes `:v`, `:h`, `:w`, `:f`, `:b`, `:a`, `:l`, `:oN` for specials, armed, licorice and overlay;
  - stable row-major occupant IDs and an ID lookup helper;
  - explicit blocker/overlay layer grids;
  - level/topology construction through `LevelSchema.parse` and `TopologySchema.parse`;
  - seeded randomness and deterministic refill seed lookup for short color sequences;
  - explicit `Resolution` construction and pending event scheduling using `createResolution`, `schedule`, `advanceResolution` and `gameplayRules`.
- Separate pattern-detector tests from full resolution integration tests.

## File map

| Action | Path | Symbols | Purpose |
|---|---|---|---|
| Create | `docs/implementation/11-mechanical-fidelity-regression-audit.md` | audit plan | This plan and finding record |
| Modify | `package.json` | scripts, devDependencies | Add Vitest and `pnpm test` |
| Modify | `tsconfig.json` | include | Include `tests` in typecheck |
| Create | `tests/domain/fixtures.ts` | board/level/resolution fixtures | Deterministic domain fixtures |
| Create | `tests/domain/special-groups.test.ts` | groups | Pattern precedence coverage |
| Create | `tests/domain/interaction-validation.test.ts` | validateCommand, hasLegalCommand | Fish, licorice, special swap rules |
| Create | `tests/domain/command-resolution.test.ts` | acceptCommand | Special activation on matched endpoints |
| Create | `tests/domain/cascade-settlement.test.ts` | advanceResolution, resolveMatches | Staggered/intermediate arrival settlement |
| Create | `tests/domain/wrapped-timing.test.ts` | resolveWrappedEffect | Second-blast settlement |
| Create | `tests/domain/combinations.test.ts` | planCombination, acceptCommand | 15-combination matrix |
| Create | `tests/domain/protection.test.ts` | executeEffects, resolveMatches | Wave protection lifecycle |
| Create | `tests/domain/blocker-damage.test.ts` | applyDamage, matchDamageEffect | Overlay/jelly/frosting/licorice |
| Create | `tests/domain/transport.test.ts` | planTransport, spawnDispensers | Topology/destination consistency |
| Create | `tests/domain/chocolate-causality.test.ts` | completeCommands, recordDamage | Chocolate spread attribution |
| Modify | `src/domain/resolution.ts` | Resolution, advanceResolution | Add settling set; transport-phase match schedule |
| Modify | `src/domain/match-resolution.ts` | resolveMatches | Localized pending-arrival deferral |
| Modify | `src/domain/interaction.ts` | validateCommand | Fish activation swap validity |
| Modify | `src/domain/command-resolution.ts` | acceptCommand | Match-membership special activation |
| Modify | `src/domain/delayed-effects.ts` | resolveWrappedEffect | Settling guard |
| Modify | `src/domain/transport.ts` | planTransport, canReceiveCandy | Shared destination contract, explicit diagonal vertical supply |
| Modify | `src/domain/spawn.ts` | spawnDispensers | Shared destination eligibility |
| Modify | `src/domain/gameplay-rules.ts` | completeCommands | Scope chocolate causality |
| Modify | `docs/specification/rule-ledger.md` | M/S/B/G sections | Update verified/provisional rules |
| Modify | `docs/research/mechanical-evidence.md` | evidence matrix, sources | Record findings and classifications |
| Modify | `docs/architecture.md` | contracts | Reflect settlement and transport contracts |

## Implementation order

1. Write this plan and create Vitest/fixtures.
2. Add failing regression tests and reproduce P0 cascade, Fish, special-activation and licorice behavior.
3. Correct confirmed P0 defects; keep tests green after each vertical slice.
4. Add P1/P2 reproduction tests; correct confirmed defects in Wrapped settlement, transport consistency and chocolate causality.
5. Add remaining pattern, anchor, orientation, combination, protection and blocker coverage. Record unresolved reference questions without inventing parity.
6. Update rule ledger, mechanical evidence, architecture and the audit record.
7. Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`.

## Validation commands

```sh
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

## Open questions

- Exact modern-client stripe orientation for swaps where swipe direction and matched-line orientation differ (historical guides vs modern Fandom conflict).
- Current Fish 3.0 targeting/retargeting weighting and exact per-platform Color Bomb converted-special ordering remain unresolved; 2025 Fish+Striped/Wrapped combo structure is documented and implemented in the later pass 9.
- Reference creation-anchor selection for cascade-generated specials and occupied preferred anchors.
- Exact overlay/jelly damage interaction and multilayer frosting repeated-hit behavior (no controlled observations).
- Whether Licorice Swirls can be swapped with special candies in all modern clients (official page confirms movement/blocks; Fandom says swap with candies except Color Bomb; no recording).

## Implementation outcome (2026-12-27)

- Added Vitest 5.1.2 (`pnpm test` -> `vitest run`) and included `tests` in `tsconfig.json`. Deterministic fixtures live in `tests/domain/fixtures.ts`.
- P0 cascade settlement: `Resolution` now carries `settling`; arrival adds to `settling` and schedules transport; transport settles eligibility and schedules a post-transport match when arrivals occurred. `resolveMatches` excludes moving/settling occupants and defers a pattern when a committed same-color pending arrival falls in the pattern's expanded nearby-column region (`row <= maxRow + 1`, columns `minColumn - 1 .. maxColumn + 1`), retrying at the pending arrival tick plus one. This is slightly broader than strict orthogonal adjacency so multi-cell/diagonal/portal paths do not resolve prematurely; unrelated far-column activity still does not defer.
- P0 Fish validation: `validateCommand` accepts Fish + adjacent ordinary non-licorice/non-armed/non-overlay candy without requiring a match; `acceptCommand` explicitly activates Fish on such swaps. Fish + special still combines; overlay, licorice no-match and Color Bomb + licorice stay rejected.
- P0 special activation: `acceptCommand` activates a single wrapped/stripe/Fish special only when its swapped destination anchor belongs to a resulting `groups` match (Fish explicit swap activation retained). Two-special combinations and Color Bomb targeting paths remain unchanged.
- P0 licorice: no production rejection was added; tests pin match-making licorice swaps in both directions, no-match rejection, Color Bomb + licorice rejection, `hasLegalCommand` consistency, movement, stripe stopping, adjacent clearing and Color Bomb exclusion.
- P1 wrapped timing: `resolveWrappedEffect` defers while the armed occupant is in `moving` or `settling`. Tests cover one-cell, multi-cell/intermediate, diagonal, portal and two wrapped pulses.
- P1 transport: exported `canReceiveCandy` (playable, empty, no frosting/chocolate; overlay destination allowed) and used it for explicit edges, dynamic fallback and `spawnDispensers`. Explicit diagonal edges respect `hasVerticalSupply`; overlay cells block vertical supply; source overlay remains locked.
- P2 chocolate causality: removed the global `state.moving.size` vacancy loop from `completeCommands`; pending effect causes and pending arrival destination causes remain the gating contract.
- Added regression coverage for groups/precedence, creation anchors/stripe orientation, all 15 combination pairs in both directions plus Color Bomb conversion ordering, wave protection lifecycle, blocker layers/licorice, transport and chocolate causality.
- No additional confirmed defects were found in group classification, creation-anchor eligibility, the provisional combination matrix, wave protection, or blocker damage; those tests pin current project behavior and explicitly label reference uncertainty.
- Validation: `pnpm test` (11 files, 111 tests passing), `pnpm typecheck`, `pnpm lint` and `pnpm build` passed after the final edits.

## Follow-up re-evaluation

The `a9bbe14` re-evaluation findings are addressed in `docs/implementation/12-mechanical-fidelity-reevaluation.md`: causal transport dependencies, ready/deferred match partitioning, shared validation/activation snapshots, deferred match anchor/cause context, match-wave special classification, deferred chocolate causality and explicit test-category labels. The `7f6a242` causal settlement and ownership contract work is recorded in `docs/implementation/13-causal-settlement-contracts.md`.

## Acceptance criteria

- `pnpm test` runs real domain tests through Vitest.
- P0 cascade, Fish validation and special activation reproductions fail before their fixes and pass after.
- Licorice behavior is backed by tests and documented evidence.
- P1/P2 required scenarios have deterministic fixtures and tests, with unresolved reference outcomes classified explicitly.
- `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm build` pass.
- Rule ledger, mechanical evidence, architecture and audit record match the implemented behavior and uncertainty.
