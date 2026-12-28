# Presentation architecture acceptance tests

This draft captures the proposed recording → planner → player contract. The production adapter is deliberately unbound. These tests are not yet a passing gate or proof of the architecture.

## Run

```sh
pnpm exec vitest run --config acceptance/presentation/vitest.config.ts
pnpm exec vitest run --config acceptance/presentation/vitest.config.ts negative-controls
```

The normal test discovery excludes the .acceptance.ts files. The first command is expected to fail at the adapter until integration is complete. The second runs the oracle's negative controls independently.

## Bind to production

1. Replace repository-adapter.ts with thin bindings to actual production entry points. Normalize names and time units only. Never infer missing events, repair plans, schedule operations, or reconstruct renderer state in the adapter.
2. Build legal fixtures through the production resolver with explicit seeds, including wrapped reference fixtures. The horizontal excerpt is a hand-authored planner input with an eight-wide topology, not a complete legal game board.
3. Expose actual generation and executed operation IDs. For browser tests inspect the real Pixi scene graph. The renderer test currently requires a browser harness and cannot run in the default Node environment.
4. Demonstrate meaningful failures against baseline after binding. An unbound adapter failure is not a meaningful regression failure. Then implement the production changes and demonstrate green tests.

## Contract details

- Milestones are offsets in seconds from operation start. Dependencies reference start, end or a named milestone plus an offset.
- Normalize the newly created stripe's activation as created-stripe. Preserve all events when normalizing.
- A player must apply the recorded final state once, complete once, and prevent cancelled generations from executing.
- Keep existing gameplay and Flash conformance tests unchanged.

## Remaining coverage before approval

- [ ] Enforce transitive import boundaries and planner purity against production modules.
- [ ] Add independent Color Bomb conversion/beam/stagger and Fish flight/impact assertions.
- [ ] Test pause/resume, terminal dependencies, intermediate real-scene occupancy, sprite lifetimes and destination availability.
- [ ] Generate seeded legal turns and check reconstruction and occupancy properties.
- [ ] Demonstrate intentional production mutations fail and run the existing quality gates.

The included oracle checks final reconstruction, dependency ordering, cycles and overlapping position tracks. It does not yet prove all intermediate occupancy constraints. The browser test checks final scene state only. The adapter and fixtures require production integration.

![Proposed presentation boundaries](../../docs/diagrams/presentation-acceptance-contract.svg)

The diagram shows the proposed ownership boundaries. The production implementation remains unchanged.
