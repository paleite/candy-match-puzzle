<!--
PR AUTHORING PROTOCOL — applies to human-authored and agent-authored pull requests.

This template is the canonical PR-description specification. Read it before planning,
creating, or updating a PR. The headings below are a scaffold, not a completed
review document. Replace placeholders with concrete, change-specific content.
Keep authoring instructions out of the rendered description. Do not copy generic
checklist items unchanged or present planned work as completed.

PURPOSE
Make the PR a self-contained, evidence-backed review artifact: a reviewer should
understand what changed, why it changed, how it works, what was deliberately not
changed, what has been verified, and how to roll it back without first reading the
entire diff. Scale detail to the scope and risk, not the number of changed files.

WORKFLOW
1. Read applicable repository instructions, acceptance criteria, roadmap/issues,
   current base revision, relevant code/tests, and the proposed diff. Preserve
   repository-specific terminology and scope. Identify the actual change and its
   underlying intent; don't infer unconfirmed requirements.
2. Before implementation, establish a nested, change-specific checklist covering
   implementation, documentation, verification, rollout and rollback. Use actual
   requirement/roadmap IDs where available; otherwise state why none apply.
3. As work progresses, update the PR description and checklist. Preserve earlier
   failed experiments, negative evidence and reasons for decisions. Review the
   latest diff, head/base revisions and acceptance criteria before declaring ready.
4. Check an item only when its completion is supported by observed evidence.
   A checked parent requires all applicable children to be complete. Separate
   authored tests from executed/passing tests; separate code completion from
   verification and release. A running, skipped, failed or unavailable check is
   not a passed check. Use N/A with rationale for genuinely inapplicable checks.
5. Keep the final description accurate for the current PR head. Link prior runs
   with the revision tested; never imply an earlier green run verified later code.
   Do not merge or deploy merely because the description is complete.

STRUCTURE AND QUALITY
- Explain the problem and evidence, then cause, then solution. Distinguish observed
  behavior, source-confirmed facts, measurements, hypotheses and expected effects.
- Explain why the prior implementation existed and which constraints it served.
- Describe actual before/after control flow, data flow, state, ownership, lifecycle,
  invariants, boundary validation, failure behavior and unchanged contracts as
  relevant. Explain causality, not just a list of files or features.
- Compare meaningful alternatives and their costs/risks; state why the chosen
  approach is appropriate. Do not invent alternatives, measurements or approvals.
- Make scope and non-goals explicit. Identify known limitations, deferred work,
  blockers, and decisions made without explicit maintainer guidance.
- For a small PR, keep prose compact but preserve relevant evidence, checklists,
  verification and limitations. Documentation-only PRs explain documentation
  verification and mark runtime-only items N/A. No performance claim without
  relevant measurement; an unrelated performance table is N/A.

VISUAL EVIDENCE AND SVG PROTOCOL
- Include visual explanations wherever they materially improve review: before/after
  architecture, lifecycle or data/control-flow diagrams, state transitions,
  ownership boundaries, UI changes, geometry/animation, or quantitative trade-offs.
  Prefer one meaningful combined before/after SVG or clearly paired diagrams.
- For a substantive flow/architecture change, include a diagram by default unless
  a concrete reason makes it unhelpful. Purely mechanical, dependency-only or
  textual changes need not invent a decorative diagram; explain omission if useful.
- Create actual, valid, self-contained SVG files in a suitable repository-local
  documentation directory (for example docs/diagrams/). Prefer a source-backed
  illustration with readable labels, directional arrows, legends where needed,
  accessible title/description, adequate contrast and a suitable viewBox. Clearly
  label schematic, illustrative or measured content. No remote resources, scripts,
  secrets or fabricated screenshots. Use real screenshots/frames when demonstrating
  actual visual behavior; distinguish illustrative graphics from captured evidence.
- In repository documentation, embed the SVG via a relative Markdown image path.
  In the PR body, use an immutable, full-commit-SHA-pinned image URL so it continues
  to show the reviewed version when the feature branch changes or disappears:

  ![Meaningful description of what the diagram demonstrates](https://raw.githubusercontent.com/OWNER/REPOSITORY/FULL_COMMIT_SHA/docs/diagrams/example.svg)
  [Diagram source](https://github.com/OWNER/REPOSITORY/blob/FULL_COMMIT_SHA/docs/diagrams/example.svg)

  Replace all example fields with actual values. Commit and push assets before
  embedding them; verify the image URL and rendered result where possible. Do not
  paste inline SVG markup into the PR body or use unverified/mutable branch URLs.
  If repository visibility/access prevents raw rendering, use a supported,
  repository-approved image attachment or accessible link and explain the limitation.
  Never upload private material to a public host to make a diagram render.
- Include a short textual explanation/alternative alongside each meaningful visual.
  Place the visual next to the mechanism, solution or measurement it explains.
- For perceptible UI changes, include real before/after screenshots or animation
  frames when available, with conditions and revision identified. If actual-device
  capture is unavailable, state that explicitly rather than claiming visual parity.

EVIDENCE AND VERIFICATION
- Record exact commands, test cases, expected and actual outcomes, relevant commit
  SHA and links to observed CI runs/artifacts/source. For measurements, identify
  workload, environment/configuration, units, sample size and comparable baseline;
  report distributions/limits where relevant. Don't conflate proxy measurements,
  modeled estimates or benchmarks with real-device results or user acceptance.
- Use the repository's existing quality gates. Preserve strict linting, tests and
  build requirements where configured; do not weaken checks to obtain green CI.
  Do not add a workflow, expensive recurring benchmark, browser dependency or
  additional routine CI gate just to satisfy this description template. Run
  specialized verification on demand unless separately authorized or required.
- Explicitly record unexecuted tests, pending CI, device/manual acceptance, and
  unsupported environments. Include observed failures and their disposition.
- Use nested Markdown task lists (two spaces per nesting level). Use specific,
  independently reviewable tasks, concrete outcomes and evidence links. Group
  implementation by requirement/subsystem and verification by check type/scenario.
- Where applicable, record feature flags, defaults, deployment scope, backwards
  compatibility, migrations, storage/cache contracts, rollback and residual risks.
  Update linked roadmap/decision records without erasing negative findings.

PROGRAMMATIC AUTHORS
GitHub's UI may prefill this template; a CLI/API/connector can bypass it. Read this
file explicitly and construct the actual body before creating/updating the PR.
Do not send these instructions as visible prose. Do not assume the tool will apply
this template. Remove placeholder text, example URLs, and irrelevant empty tables.
Never leave claims of completion that conflict with actual tool results.
-->

## Problem and evidence

<!-- User-visible issue or objective; current behavior and rationale; baseline revision,
     source paths, reproduction, observed evidence; roadmap/issue references or N/A. -->

## Cause

<!-- Responsible mechanism and constraints; before diagram if useful; confirmed vs inferred. -->

## Solution

<!-- Actual changes, ownership, invariants, failure handling and preserved contracts;
     after/before-and-after SVG or visual evidence; explicit scope and non-goals. -->

## Alternatives and trade-offs

<!-- Explain meaningful alternatives, benefits, costs, risks, decision and rationale.
     Use a table where it clarifies comparisons; distinguish expected and measured gains. -->

## Implementation checklist

<!-- Replace with concrete nested tasks for this PR, including documentation/decision history.
- [ ] Requirement or subsystem
  - [ ] Specific implementation change
  - [ ] Invariant or failure-handling contract
- [ ] Documentation and decision history
  - [ ] Specific updates and evidence links
-->

## Verification checklist

<!-- Replace with concrete nested checks, exact commands, observed outcomes and links.
- [ ] Automated verification
  - [ ] Specific regression cases and observed outcomes
  - [ ] Existing lint, test, build and other required gates
- [ ] Comparison / measurement (if relevant)
  - [ ] Matched before/after revisions, workload and configuration
  - [ ] Results, units, sample size and limitations
- [ ] Manual / device / visual acceptance (if relevant)
  - [ ] Specific affected environment and scenarios
  - [ ] Pending or unsupported checks explicitly recorded

Where useful, include a table: Metric / scenario | Before | After | Evidence / environment.
Link the exact CI run(s) and tested commit(s). Distinguish authored checks from passed checks.
-->

## Rollout and rollback

<!-- Replace with applicable nested tasks and clear compatibility/rollback instructions.
- [ ] Rollout
  - [ ] Flags, defaults, compatibility, migrations and deployment scope
- [ ] Rollback
  - [ ] Revert/disable plan and retained evidence

List remaining risks, blockers, limitations and follow-up work. Mark N/A with rationale.
-->
