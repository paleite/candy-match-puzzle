# Project conventions

- Use pnpm, strict TypeScript, React, Vite, PixiJS, GSAP, XState and Zod.
- Keep authoritative game state separate from presentation. Logical events determine outcomes, not animation callbacks.
- Validate imported data at boundaries. Use explicit seeded randomness and bounded resolution.
- Do not implement unapproved mechanical hypotheses as strict parity. See docs/research/mechanical-evidence.md and docs/specification/target-contract.md.
- Run lint, typecheck and build before requesting merge. Report unavailable checks explicitly.
- Do not add tests unless requested. Keep changes incremental and document decisions.

- Read and follow `.github/pull_request_template.md` before planning, creating or updating any PR. It is the canonical PR authoring protocol, including nested checklists, revision-specific evidence and commit-pinned SVG diagrams where relevant.
