# Project conventions

- Use pnpm, strict TypeScript, React, Vite, PixiJS, GSAP, XState and Zod.
- Keep authoritative game state separate from presentation. Logical events determine outcomes, not animation callbacks.
- Validate imported data at boundaries. Use explicit seeded randomness and bounded resolution.
- Do not implement unapproved mechanical hypotheses as strict parity. See docs/research/mechanical-evidence.md and docs/specification/target-contract.md.
- Run lint, typecheck and build before requesting merge. Report unavailable checks explicitly.
- Do not add tests unless requested. Keep changes incremental and document decisions.

- Read and follow `.github/pull_request_template.md` before planning, creating or updating any PR. It is the canonical PR authoring protocol, including nested checklists, revision-specific evidence and commit-pinned SVG diagrams where relevant.

## Parallel sub-agent workflow

- For substantial multi-part work, map the slices and shared contracts before delegating. Delegate only slices with non-overlapping file ownership or independent read-only analysis; never let two agents edit the same path concurrently.
- Use **deepseek-flash** sub-agents in parallel with adaptive effort levels: `ds-low` for strictly mechanical updates and data collection, `ds-high` for bounded implementation/refactor slices, and `ds-max` for ambiguous failures, mechanics, integration or higher-risk changes. Choose effort from uncertainty and blast radius, not from task size alone.
- Give each agent the repository context, applicable `AGENTS.md` rules, exact target files/symbols, exclusive ownership, acceptance checks and an explicit instruction not to commit or push. The parent agent owns integration, final checks and commits; workers should not run full project builds or full suites mid-flight.
- Run the project checks (`pnpm typecheck`, `pnpm lint`, `pnpm build`) after integrating each slice or group of slices, plus any named edge-case/manual/browser verification.
- Commit verified increments intermittently with scoped commit messages, and push to `origin/main` so the deployed game updates. Keep unrelated user changes out of commits; do not commit unverified or partial agent work merely to satisfy the cadence.
