# ESLint Agent Canonical Specification

## Modernization snapshot — 2026-12-26

This is a repository-independent policy. Historical corpus counts remain unchanged; they are evidence of past preferences, not evidence that replacement packages have already been adopted. The current reference profile targets ESLint 10, Node.js 24 LTS and compatible stable package releases. Install only enabled optional integrations; resolve peer dependencies and commit a lockfile. Do not force-install incompatible plugins or use prereleases by default.

| Package / API | Current target or observed release family | Policy |
| --- | --- | --- |
| `eslint`, `@eslint/js` | ESLint 10.17.0; @eslint/js 10.x | Required flat-config baseline |
| `typescript-eslint` | 8.77.0 observed; at least 8.53 for native unused-import autofix | TypeScript baseline; typed rules only in project graph |
| `@eslint-react/eslint-plugin` | 5.30.10 observed | React X, JSX, DOM and browser resource rules; replace `eslint-plugin-react` |
| `eslint-plugin-react-hooks` | 7.1.1 | Retain official Hooks/Compiler diagnostics; disable overlapping ESLint React rules |
| `eslint-plugin-jsx-a11y-x` | 0.2.1 | React DOM accessibility; audit dependency tree before adoption |
| `eslint-plugin-react-refresh` | 0.5.8 | Vite profile, `reactRefresh.configs.vite()` |
| `eslint-plugin-import-x` | 4.20.4 | Import correctness; modern `import-x/resolver-next` interface |
| `eslint-import-resolver-typescript` | Compatible stable release | `createTypeScriptImportResolver` |
| `eslint-plugin-simple-import-sort` | 14.x | Keep import/export sorting ownership |
| `eslint-plugin-promise` | 7.3.0 | Retain `configs["flat/recommended"]`; default on in reference profile, conditional on async usage |
| `eslint-plugin-testing-library` | 7.x | RTL only, `configs["flat/react"]` |
| `@vitest/eslint-plugin` | Compatible stable release | Vitest only, `configs.recommended` |
| `eslint-plugin-playwright` | 2.x | E2E only, `configs["flat/recommended"]` |
| `eslint-plugin-jest-dom` | 5.x | DOM matcher tests only, `configs["flat/recommended"]` |
| `@tanstack/eslint-plugin-query` | 5.x | Query only, `configs["flat/recommended"]` |
| `@next/eslint-plugin-next` | Match installed Next.js | Standalone `flatConfig.coreWebVitals`; no bundled legacy plugins |
| `eslint-plugin-unicorn` | 80.x | Conditional curated recommended preset |
| `eslint-plugin-sonarjs` | 4.x | Conditional cognitive-complexity rule |
| `eslint-plugin-diff` | 2.1.7 stable / 3.x development | Migration-only processor; verify installed API and ESLint peer support |
| `eslint-config-prettier` | 10.x | Final conflict-neutralization config, `/flat` export |
| `globals` | Compatible stable release | Explicit runtime globals |

Legacy `eslint-plugin-unused-imports` is not a TypeScript baseline dependency: native `@typescript-eslint/no-unused-vars` reports unused imports and can remove them via `enableAutofixRemoval.imports`. Enable automatic removal only when module side effects are understood. For JavaScript, core `no-unused-vars` owns diagnostics; do not assume TS autofix is available there. `eslint-plugin-promise` remains complementary to semantic TypeScript Promise rules. Use Knip separately when project-wide unused files, exports or dependencies need checking; it is not a replacement for local unused-symbol linting.

### December 26 release delta

- [ESLint 10.17.0](https://eslint.org/blog/2026/12/eslint-v10.17.0-released/) improves internal performance without requiring config changes. Autofix now respects file-level rule suppressions; review suppression workflows accordingly.
- [typescript-eslint 8.77.0](https://github.com/typescript-eslint/typescript-eslint/releases/tag/v8.77.0) adds `no-unused-destructure-type-properties` and `no-unsafe-operand`. Treat these as evaluation candidates, not new explicit baseline rules; inspect effective presets and test representative fixtures before promotion. Version 8.75 also adds suggestions for removing unused type aliases and interfaces. Keep experimental native TypeScript backends out of the default profile.
- [import-x 4.20.4](https://www.npmjs.com/package/eslint-plugin-import-x?activeTab=versions) includes fixes to duplicate-import autofixes and export-cache invalidation. Retain the current resolver API and simple-import-sort ownership; do not enable import-x order force-fixing. Continue using Knip for project-wide dead-code checks; do not assume no-unused-modules works under ESLint 10 without verification.
- [ESLint React](https://www.npmjs.com/package/@eslint-react/eslint-plugin) 5.30.10 was observed in package metadata; cached version listings differ, so confirm the current stable dist-tag at adoption. Keep official Hooks diagnostic ownership.
- [JSX A11y X 0.2.1](https://github.com/eslint-community/eslint-plugin-jsx-a11y-x/releases) is the observed stable release; retain the dependency audit gate. [Promise 7.3.0](https://github.com/eslint-community/eslint-plugin-promise/releases) and [React Refresh 0.5.8](https://www.npmjs.com/package/eslint-plugin-react-refresh) remain unchanged in the checked sources. Diff v3 stable publication was not established; retain the existing migration-only gate.
- Other version families below/above are carried forward, not newly verified exact latest versions. No dependency lockfile is supplied. The release review does not justify changing established rule severities or feature defaults.

### Compatibility and adoption gates

- Use a compatible stable release set; version families above are a research snapshot, not an installed lockfile or guarantee of peer compatibility. Check current npm dist-tags, engines and peer dependencies at adoption.
- `jsx-a11y-x` migration includes package, rule and settings namespace changes. Review [upstream issue #116](https://github.com/eslint-community/eslint-plugin-jsx-a11y-x/issues/116) and audit the resolved dependency tree before enabling the profile. Do not silently downgrade accessibility coverage.
- Prefer official Hooks rules for overlapping React semantics and compiler diagnostics. React X equivalents are not necessarily identical. Review diagnostic diffs before changing ownership.
- `import-x/resolver-next` means the newer resolver interface, not Next.js. Configure it for all matching TypeScript projects. Do not mix it with legacy resolver settings without a demonstrated need.
- Diff v2 uses `configs["flat/ci"]`; v3 development uses `createProcessor({ mode: "ci" })`. Keep a full lint gate independent of either diff mode; verify peer compatibility before enabling.
- Scope TypeScript, React, tests, browser and Node rules to their respective files. `projectService` must provide actual type information for every typed-linted file. Adapt source globs and revalidation metadata to each repository.
- Verify effective config per representative path and lint real fixtures with each enabled feature. Check both false positives and expected diagnostics, including Hooks in `.ts` files, import resolution and unused-import fixes. Preset activation must fail loudly when the selected API is absent.
- Upstream references: [ESLint configuration](https://eslint.org/docs/latest/use/configure/configuration-files), [ESLint React presets](https://eslint-react.xyz/docs/presets), [Hooks migration comparison](https://eslint-react.xyz/docs/migrating-from-eslint-plugin-react-hooks), [official React Hooks](https://react.dev/reference/eslint-plugin-react-hooks), [JSX accessibility fork](https://github.com/eslint-community/eslint-plugin-jsx-a11y-x), [native unused imports](https://typescript-eslint.io/rules/no-unused-vars/), [import-x](https://github.com/un-ts/eslint-plugin-import-x), [Next plugin](https://github.com/vercel/next.js/tree/canary/packages/eslint-plugin-next), [Promise](https://github.com/eslint-community/eslint-plugin-promise), [React Refresh](https://github.com/ArnaudBarre/eslint-plugin-react-refresh), [Diff](https://github.com/paleite/eslint-plugin-diff).
- Verification status for this snapshot: reference config syntax checked; package installation, dependency audit, effective-config inspection and fixture execution not performed because npm registry DNS resolution failed in the execution environment. Treat this as a reference candidate until those gates pass.

## 1) Purpose (Agent Execution Scope)

Use this document as the normative ESLint policy for coding agents and engineers implementing lint configuration.

This specification is decision-focused:
- what to use
- when to use it
- why it is used operationally

Goals:
- prevent defects and regressions
- preserve readability and maintainability
- improve refactor safety
- keep lint signal high and false positives low

Treat these code zones as distinct policy contexts:
- app code
- library code
- generated code
- tests
- e2e
- framework glue
- scripts/tooling/config files

## 2) Core Principles

- prioritize correctness over style cosmetics
- prefer explicitness over cleverness
- prefer scoped exceptions over broad disablement
- keep defaults strict enough to prevent bugs, but not so noisy that teams bypass lint
- keep overrides local, documented, and revalidated
- treat lint as executable architecture, not style theater

A rule is valuable when it does one or more of:
- prevents a real bug class
- clarifies intent
- reduces hidden coupling
- increases safety of automated refactors
- improves CI signal quality

Anti-goals:
- preserving historical quirks as defaults
- maximizing strict appearance at cost of delivery speed
- accepting noisy settings that train teams to ignore lint

## 3) Decision Contract (Slim)

Use these states:
- `default`: enabled in most matching repos/zones
- `conditional`: enabled only when explicit condition contract is satisfied
- `migration`: temporary adoption exception with expiry/revalidation
- `legacy`: historical pattern, not recommended for new policy

Promotion and override rules:
- do not force a single global severity for high-conflict rules
- promote `conditional` to `default` only after repeated low-friction success in mature repos
- any `off` or migration exception requires explicit reason and revalidation hook
- if certainty is low, classify as `conditional` instead of `default`

### 3.1 Non-`recommended` preset registry contract

Whenever a config uses a preset other than plain `recommended` (`plugin:*/recommended` or `flat/recommended`), document it in the local policy block with:
- preset name
- effect
- use-when condition
- do-not-use-when condition

This applies to presets such as:
- `eslint-plugin-diff` v2 `configs["flat/ci"]` (migration only; v3 processor API after stable adoption)
- `plugin:import-x/typescript`
- `strict-type-checked`
- `stylistic-type-checked`
- framework bundles
- any other named non-`recommended` mode

## 4) Baseline Stack (Modern TS/React)

Baseline for modern TypeScript/React repositories:
- ESLint 10 flat config (Node.js 24 LTS reference runtime)
- `@eslint/js` recommended baseline
- `@typescript-eslint` with typed linting where supported
- ESLint React (`@eslint-react/eslint-plugin`, including React X) + official React Hooks; JSX A11y X for React DOM
- import hygiene via `eslint-plugin-import-x`
- import sorting via `eslint-plugin-simple-import-sort`
- dead import diagnostics via `@typescript-eslint/no-unused-vars` (native import autofix conditional on side-effect safety)
- promise safety via `eslint-plugin-promise` in async-heavy codebases
- Prettier conflict neutralization via `eslint-config-prettier` late in config order
- never run Prettier through ESLint (`eslint-plugin-prettier` is disallowed)

Canonical default recommendation for new repos:
- start flat-config first
- keep hooks correctness enabled
- keep import hygiene + sorting + unused import cleanup enabled
- keep `eslint-config-prettier` as config-only compatibility layer
- keep contextual override blocks explicit and reasoned

## 5) Plugin Matrix (Default vs Conditional)

### 5.1 Default plugins

- `@typescript-eslint`
- `eslint-plugin-import-x`
- `eslint-plugin-simple-import-sort`
- native `@typescript-eslint/no-unused-vars` (import autofix conditional)
- `@eslint-react/eslint-plugin` (React zones)
- `eslint-plugin-jsx-a11y-x` (React DOM zones; dependency audit required)
- `eslint-plugin-react-hooks` (React repos)
- `eslint-plugin-promise` (async-heavy repos)

### 5.2 Conditional plugins and triggers

- `@vitest/eslint-plugin` (Vitest zones)
- `eslint-plugin-testing-library`
  - use when React Testing Library tests exist and API guardrails are desired
- `eslint-plugin-playwright`
  - use when Playwright e2e tests exist and locator/hook discipline is desired
- `eslint-plugin-jest-dom`
  - use when Jest/Vitest DOM matchers are used
- `eslint-plugin-react-refresh`
  - use in Vite/HMR React apps where export shape affects refresh correctness
- `eslint-plugin-unicorn`
  - use when maintainability checks are desired and team accepts curated opt-outs
- `eslint-plugin-diff`
  - use for incremental CI rollout (changed-lines/files); do not use as full-standard replacement
- `@tanstack/eslint-plugin-query`
  - use where TanStack Query patterns need query-specific correctness rules
- maintainability family (Sonar-style)
  - use for complex business logic when team accepts occasional refactor churn

### 5.3 Plugin usage notes

- `import-x` resolver contract for TypeScript repos is mandatory:
  - when TypeScript + `import-x` are enabled, configure TypeScript resolver support
  - flat config baseline: set `settings["import-x/resolver-next"]` to an array containing `createTypeScriptImportResolver(...)`
  - legacy baseline: use `plugin:import-x/typescript` (or equivalent resolver settings)
  - missing resolver setup is a config bug and blocks promotion to default policy
- tune noisy `unicorn` rules aggressively when friction exceeds value (often `unicorn/no-null`, `unicorn/prevent-abbreviations`)
- keep conditional plugins tied to explicit conditions and target globs
- `eslint-plugin-prettier` is disallowed; use `eslint-config-prettier` only

### 5.4 Import plugin migration policy (`import` -> `import-x`)

Policy:
- new or updated configs must use `eslint-plugin-import-x`, not `eslint-plugin-import`
- existing `import` usage is migration debt and should be replaced
- mixed namespace configs are invalid:
  - do not combine `plugin:import-x/*` with `import/*` rule keys
  - do not use `settings[\"import/resolver\"]` in an `import-x` policy config

Mapping guide:
- `plugin:import/recommended` -> `plugin:import-x/recommended`
- `plugin:import/typescript` -> `plugin:import-x/typescript`
- rule prefix `import/*` -> `import-x/*` (validate parity case-by-case)
- resolver settings move to `import-x` resolver key

Migration procedure:
1. replace `import` presets/plugins/rule keys with `import-x` equivalents
2. enable TypeScript resolver contract when TS is present
3. run rule-diff check for diagnostic changes
4. keep temporary compat exceptions only with explicit expiry/revalidation

### 5.5 Type-aware TS preset contract (non-compound invariant)

Policy:
- any use of type-aware TS presets (`recommendedTypeChecked`, `strictTypeChecked`, or legacy `*-type-checked`) must include type-info wiring
- valid wiring is `parserOptions.projectService: true` or explicit `parserOptions.project` with TS parser integration
- this is a hard validity rule, not a contextual compound

Failure mode:
- missing type-info wiring with type-aware presets is invalid config and must fail review

## 6) Rule Matrix (Default vs Contextual + Conflict Handling)

### 6.1 Strong defaults

- `@typescript-eslint/no-unused-vars: error` (native unused-import diagnostics; safe autofix opt-in)
- `simple-import-sort/imports: warn` (promote to `error` only in strict, low-noise repos)
- `simple-import-sort/exports: warn`
- `@typescript-eslint/consistent-type-imports: warn|error`
- `@typescript-eslint/no-unnecessary-condition: error` in typed app/lib or mature typed zones
- `@typescript-eslint/return-await: error` in typed contexts
- `react-hooks/rules-of-hooks: error`

### 6.2 Contextual defaults (must remain contextual)

- `react-hooks/exhaustive-deps`
  - baseline `warn`
  - escalate to `error` in stable/mature domains
- `import-x/no-default-export`
  - baseline `warn` for internal/shared modules
  - `off` where framework/host requires default exports
- `@typescript-eslint/no-explicit-any`
  - strict (`warn|error`) in core domain/app/lib code
  - `off` in generated code, tests, scripts/tooling, migration-heavy files
- `simple-import-sort/imports`
  - baseline `warn`
  - `error` only when strict CI ordering policy is enforced and churn noise is low

### 6.3 High-conflict rules (explicitly contextual)

Keep these rules explicitly contextual; do not flatten to single global severity:
- `import-x/no-default-export`
- `react-hooks/exhaustive-deps`
- `@typescript-eslint/no-explicit-any`
- `simple-import-sort/imports`

Conflict resolution policy:
1. define baseline severity
2. define named override contexts
3. require short reason for each override block
4. require expiry/revalidation note for migration exceptions

### 6.4 Paired strategy for unused symbols

Use this pairing to reduce duplicate diagnostics and improve autofix quality:
- `no-unused-vars: off`
- `@typescript-eslint/no-unused-vars: error` (or `warn` during migration)
- native import-only autofix: `enableAutofixRemoval: { imports: true }` only after verifying side-effect safety
- keep a single unused-symbol diagnostic owner in each zone; no parallel unused-imports plugin in the TS baseline

Rationale:
- `@typescript-eslint/no-unused-vars` is TypeScript-aware and handles type-only syntax correctly
- core `no-unused-vars` can mis-report TypeScript code and should remain off when extension rule is active
- this keeps TS-aware diagnostics while preserving scoped control

Suggested baseline:

```js
{
  "no-unused-vars": "off",
  "@typescript-eslint/no-unused-vars": [
    "error",
    {
      "args": "all",
      "argsIgnorePattern": "^_",
      "caughtErrors": "all",
      "caughtErrorsIgnorePattern": "^_",
      "destructuredArrayIgnorePattern": "^_",
      "varsIgnorePattern": "^_",
      "ignoreRestSiblings": true
    }
  ]
}
```

### 6.5 Context criteria for escalation/exemption

Stable/mature domain criteria (for escalations such as `exhaustive-deps` -> `error`):
- low lint churn for at least 4 weeks
- typed lint green in CI
- no recurring false-positive complaints for the same rule

Framework-required export zones include:
- Next.js route/app entrypoint files
- framework-mandated default export files
- runtime/plugin adapters with fixed host signatures

Migration-heavy zones include:
- recently moved/rewritten modules
- codemod output
- temporary bridge layers

Migration-heavy exemptions must include TODO or issue link for re-tightening.

### 6.6 Extension rule policy (TypeScript-aware replacements)

When a TypeScript extension rule exists, disable the matching core ESLint rule.

Common replacements used in this policy:
- `no-array-constructor` -> `@typescript-eslint/no-array-constructor`
- `no-implied-eval` -> `@typescript-eslint/no-implied-eval`
- `no-unused-vars` -> `@typescript-eslint/no-unused-vars`
- `no-unused-expressions` -> `@typescript-eslint/no-unused-expressions`
- `no-throw-literal` -> `@typescript-eslint/only-throw-error`
- `prefer-promise-reject-errors` -> `@typescript-eslint/prefer-promise-reject-errors`
- `require-await` -> `@typescript-eslint/require-await`
- `no-shadow` -> `@typescript-eslint/no-shadow`
- `no-use-before-define` -> `@typescript-eslint/no-use-before-define`
- `no-redeclare` -> `@typescript-eslint/no-redeclare`

## 7) Condition Contract (Required Metadata)

Every conditional plugin/rule/override block must include:
- condition category: `runtime|zone|tooling|maturity|risk`
- target globs
- owner/team
- reason
- revalidation date or issue link

Condition category meanings:
- runtime/framework: Next.js, Vite HMR, Node-only, browser-only
- zone: app, library, generated, tests, e2e, scripts, config files, UI/vendor wrappers
- tooling: resolver quality, typed lint availability, monorepo path support, CI budget/capacity
- maturity: migration phase, debt phase, stabilized domain
- risk: known recurring bug class (selectors, hook deps, boundary leaks)

## 8) Context Profiles

### 8.1 Library

- prefer named exports
- enforce stronger boundary/import discipline
- keep typed TS strictness on
- typically keep `import-x/no-default-export` at `warn|error` unless explicit exception exists

### 8.2 Application

- keep full correctness baseline
- allow selective framework-required default exports
- keep import hygiene, sorting, and unused cleanup strict

### 8.3 Next.js / framework

- apply framework recommendations
- allow framework-mandated export/file-convention exceptions
- keep hook correctness active:
  - `react-hooks/rules-of-hooks: error`
  - `react-hooks/exhaustive-deps`: `warn` baseline, escalate by maturity criteria

### 8.4 Tests (Vitest/Jest/Testing Library)

- enable dedicated test plugin rules
- relax selected unsafe TS rules where justified
- enforce team-specific testing import boundaries where needed

### 8.5 E2E (Playwright)

- use Playwright recommended profile
- keep selector/hook discipline active
- use warn-first rollout for noisy selector rules when needed

### 8.6 Generated code

- apply explicit relaxed rules for generator-heavy output
- do not let generated-code noise weaken hand-written code standards

### 8.7 Monorepo

- centralize shared baseline in base config
- use package-aware resolver settings
- keep leaf package/app overrides narrowly scoped

### 8.8 Node/CLI/tooling

- disable browser/react assumptions where inapplicable
- keep pragmatic interop allowances for scripts/config tooling

### 8.9 Compound configs (multi-condition policy)

Use a compound config when behavior must change because two or more context conditions are true at the same time.

Compound requirements:
- declare trigger combination (`runtime + zone + tooling + maturity` as applicable)
- declare effect on rules/plugins/presets
- declare rollback condition (when to remove/downgrade)
- compounds are additive overlays, not baseline replacements
- compounds must not silently weaken unrelated zones

Canonical compounds:
- `react-hooks-diagnostic-ownership`:
  - trigger: ESLint React + official Hooks plugin in React source zones (including plain `.ts`/`.js` Hooks)
  - effect: official Hooks/Compiler rules own overlapping diagnostics; disable equivalent ESLint React rule keys only where both exist
  - rollback: restore ESLint React equivalents if official Hooks is removed; compare diagnostic coverage
- `typescript-importx-resolver`:
  - trigger: TypeScript + import-x (independent of Next.js)
  - effect: use `import-x/resolver-next` with `createTypeScriptImportResolver` and the TypeScript import preset
  - rollback: remove only if import-resolution checks are intentionally disabled
- `typescript-unused-import-autofix`:
  - trigger: TypeScript unused-vars baseline + verified module-side-effect contract
  - effect: enable native unused-import autofix; one diagnostic owner, no redundant plugin
  - rollback: turn autofix off if removal might change execution; retain unused-symbol diagnostics
- `typed-baseline-plus-tooling-files-disable-typechecked`
  - trigger: typed baseline active + tooling files outside app TS program
  - effect: keep typed baseline for app/lib files, apply `disableTypeChecked` (or equivalent) for tooling globs
  - rollback: remove exception once tooling files are in valid TS project graph
- `next-app-strict-entrypoint-exception`
  - trigger: Next.js app + strict import boundary policy
  - effect: keep `import-x/no-default-export` strict generally, scoped off for framework-required route/app entrypoints
  - rollback: remove if framework conventions change or project exits Next app router contract
- `test-relaxed-type-boundary`
  - trigger: test/e2e zone + strict app/lib baseline
  - effect: keep test correctness plugins while relaxing selected unsafe TS rules in test-only globs
  - rollback: tighten back after flaky/legacy test migration completes

### 8.10 Compound config code examples

`react-hooks-diagnostic-ownership`:

```js
import react from "@eslint-react/eslint-plugin";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";

// Official Hooks owns overlapping diagnostics. The reference config computes
// the complete overlap from installed rule sets; this shows the classic pair.
export default defineConfig({
  files: ["**/*.{js,jsx,ts,tsx}"],
  extends: [react.configs.recommended, reactHooks.configs.recommended],
  rules: {
    "@eslint-react/rules-of-hooks": "off",
    "@eslint-react/exhaustive-deps": "off",
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",
  },
});
```

`typescript-importx-resolver`:

```js
import { importX } from "eslint-plugin-import-x";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";
import { defineConfig } from "eslint/config";

export default defineConfig({
  files: ["**/*.{ts,tsx,mts,cts}"],
  extends: [importX.flatConfigs.recommended, importX.flatConfigs.typescript],
  settings: {
    "import-x/resolver-next": [createTypeScriptImportResolver({ alwaysTryTypes: true })],
  },
});
```

`typescript-unused-import-autofix`:

```js
import tseslint from "typescript-eslint";
import { defineConfig } from "eslint/config";

export default defineConfig({
  files: ["**/*.{ts,tsx,mts,cts}"],
  extends: [tseslint.configs.recommended],
  rules: {
    // Core rule is replaced by the TS-aware extension.
    "no-unused-vars": "off",
    "@typescript-eslint/no-unused-vars": ["error", {
      args: "all", argsIgnorePattern: "^_", varsIgnorePattern: "^_",
      caughtErrors: "all", caughtErrorsIgnorePattern: "^_",
      destructuredArrayIgnorePattern: "^_", ignoreRestSiblings: true,
      // Only enable after validating module-side-effect safety.
      enableAutofixRemoval: { imports: true },
    }],
  },
});
```

## 9) Migration Policy (`.eslintrc*` -> Flat Config)

Flat config is the directional standard.

Recommended migration order:
1. parser/language baseline
2. base recommended configs
3. framework configs
4. Prettier conflict neutralization
5. project custom rules
6. TS typed-only blocks
7. contextual overrides (tests/generated/scripts/config files)

Migration rules:
- centralize shared base config in monorepos
- migrate overrides intentionally, not mechanically
- use compat wrappers only as temporary bridge
- preserve explicit overrides for tests, generated files, scripts/tooling, and framework entrypoints
- classify legacy rules as: `default`, `conditional`, `migration`, or `legacy`
- every conditional override must include full condition contract metadata

## 10) Enforcement Gates for Future Edits

Reject changes when:
- a new `off` rule is added without a reason comment
- a conditional block is added without condition category + target globs
- a migration exception is added without revalidation date or issue link
- a conditional rule/plugin is promoted to default without maturity and low-friction evidence
- a non-`recommended` preset is introduced without preset/effect/use-when/do-not-use-when metadata
- a compound config is added without trigger/effect/rollback metadata
- a new config introduces `eslint-plugin-import` / `plugin:import/*` usage instead of `import-x` without approved migration exception
- a config mixes `import-x` presets/rules with legacy `import/*` rules or `settings["import/resolver"]`
- a TypeScript + `import-x` config is missing TypeScript resolver wiring
- a config uses type-aware TS presets without type-info wiring (`projectService` or explicit `parserOptions.project`)

## 11) AI Agent Operating Rules

When an AI agent edits or reviews ESLint setup:
1. treat this document as normative source
2. prefer scoped exceptions over global disables
3. optimize for defect prevention and refactor safety
4. classify uncertain decisions as `conditional`, not `default`
5. include trade-off and confidence notes in proposed policy changes
6. preserve explicit context contracts for every exception

## 12) Global Master Config Template (Inline)

The following is the complete companion `eslint.config.mjs`, synchronized with the standalone file.

```js
// Canonical agent-ready ESLint flat config — ESLint 10 / Node.js 24 LTS.
// Modernization snapshot: 2026-12-26. See both companion specifications.
// Reviewed release targets: ESLint 10.17.0, typescript-eslint 8.77.0, import-x 4.20.4.
// Keep new optional rules out of the baseline until diagnostic ownership is validated.
// Adapt feature flags AND source zones to the repository; verify with --print-config.
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import globals from "globals";
import tseslint from "typescript-eslint";
import simpleImportSort from "eslint-plugin-simple-import-sort";

/** Feature matrix: disabled optional plugins are not imported. */
const FEATURES = {
  react: true,
  reactDom: true,
  accessibility: true,
  next: false,
  viteHmr: false,
  nodeOnly: false,
  typeAwareTs: true,
  strictTypeChecked: false,
  stylisticTypeChecked: false,
  importX: true,
  asyncHeavy: true,
  tests: false, // React Testing Library, not all unit tests
  vitest: false,
  e2e: false,
  jestDom: false,
  tanstackQuery: false,
  unicorn: false,
  diffCi: false, // Explicit migration-only config; never the full lint gate
  maintainability: false,
  autofixUnusedImports: false, // Enable only after verifying module side effects
  strictImportBoundary: false,
  relaxedTestTypeBoundary: false,
};
const has = (feature) => FEATURES[feature] === true;
const assert = (condition, message) => {
  if (!condition) throw new Error(`[eslint-policy] ${message}`);
};
assert(!has("reactDom") || has("react"), "reactDom requires react");
assert(!has("accessibility") || has("reactDom"), "accessibility requires reactDom");
assert(!has("next") || has("reactDom"), "next requires reactDom");
assert(!has("viteHmr") || has("react"), "viteHmr requires react");
assert(!has("nodeOnly") || !has("reactDom"), "nodeOnly conflicts with reactDom; define distinct zones for mixed runtimes");
assert(!(has("strictTypeChecked") || has("stylisticTypeChecked")) || has("typeAwareTs"), "typed profiles require typeAwareTs");
assert(!has("strictImportBoundary") || has("importX"), "strictImportBoundary requires importX");
assert(!has("relaxedTestTypeBoundary") || has("typeAwareTs"), "relaxedTestTypeBoundary requires typed linting");

// Source zones are policy inputs, not inferred from installed dependencies.
const TS_SRC = ["**/*.{ts,mts,cts,tsx}"];
const JS_SRC = ["**/*.{js,mjs,cjs,jsx}"];
const ALL_SRC = [...TS_SRC, ...JS_SRC];
const REACT_SRC = ["**/*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}"];
const JSX_SRC = ["**/*.{js,jsx,tsx}"]; // Include .js where the project permits JSX.
const TEST_SRC = ["**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}", "**/__tests__/**/*.{js,jsx,ts,tsx}"];
const E2E_SRC = ["**/e2e/**/*.{js,ts,tsx}", "**/*.e2e.{js,ts,tsx}"];
const GENERATED_SRC = ["**/generated/**", "**/*.gen.*", "**/__generated__/**"];
const TOOLING_SRC = [
  "**/*.config.{js,mjs,cjs,ts,mts,cts}",
  "**/scripts/**/*.{js,mjs,cjs,ts,mts,cts}",
  "**/tools/**/*.{js,mjs,cjs,ts,mts,cts}"
];
const NEXT_ENTRYPOINTS = [
  "**/app/**/{page,layout,template,error,global-error,loading,not-found,default,forbidden,unauthorized}.{js,jsx,ts,tsx}",
  "**/pages/**/*.{js,jsx,ts,tsx}",
  "**/app/{sitemap,robots,manifest,icon,apple-icon,opengraph-image,twitter-image}.{js,jsx,ts,tsx}"
];
// Narrow these to actual runtime boundaries. TypeScript's no-undef is intentionally
// disabled by its preset; TSConfig lib/types must also enforce runtime boundaries.
const BROWSER_SRC = ["**/*.{js,jsx,ts,tsx,mjs,mts}"];
const NODE_SRC = [...TOOLING_SRC, "**/*.{cjs,cts}", "**/server/**/*.{js,mjs,cjs,ts,mts,cts}"];

/** Condition contract store. Revalidation dates are review targets, not proof of review. */
const conditionContracts = [];
const VALID_CONDITION_CATEGORIES = new Set(["runtime", "zone", "tooling", "maturity", "risk"]);
const isOffRule = (value) => ["off", 0].includes(Array.isArray(value) ? value[0] : value);
const withCondition = ({ blockId, category, targets, owner, reason, revalidate, migration = false, inheritOffReason = false, offReasons = {}, rules, ...config }) => {
  assert(VALID_CONDITION_CATEGORIES.has(category), `${blockId}: invalid category`);
  assert(Array.isArray(targets) && targets.length > 0, `${blockId}: missing targets`);
  assert(owner && reason && revalidate, `${blockId}: missing contract metadata`);
  if (migration) assert(/#|\d{4}-\d{2}-\d{2}/.test(revalidate), `${blockId}: migration needs expiry/issue`);
  for (const [ruleName, ruleValue] of Object.entries(rules ?? {})) {
    if (isOffRule(ruleValue)) assert(offReasons[ruleName] || inheritOffReason, `${blockId}: ${ruleName} off without reason`);
  }
  conditionContracts.push({ blockId, category, targets, owner, reason, revalidate, migration });
  return { name: `policy/${blockId}`, files: targets, ...config, ...(rules ? { rules } : {}) };
};
const reviewDate = "2027-03-01"; // Replace at adoption with actual owner review dates/issues.
const overlay = (blockId, category, targets, reason, config, owner = "platform") => withCondition({ blockId, category, targets, owner, reason, revalidate: reviewDate, ...config });

/** Non-recommended preset registry — effect, applicability and exclusion. */
const NON_RECOMMENDED_PRESETS = [
  [
    "typescript-eslint/recommendedTypeChecked",
    "Typed correctness",
    "TS project graph available",
    "Files outside project graph"
  ],
  [
    "typescript-eslint/strictTypeChecked",
    "Stronger typed correctness",
    "Mature typed domains",
    "High-friction migration"
  ],
  [
    "typescript-eslint/stylisticTypeChecked",
    "Typed style semantics",
    "Explicit team choice",
    "Low-noise-only policy"
  ],
  [
    "typescript-eslint/disableTypeChecked",
    "Disable typed rules and project service",
    "Tooling outside TS graph",
    "Typed app/lib files"
  ],
  ["import-x/flatConfigs.typescript", "TS import integration", "TS with import-x", "Pure JS"],
  ["@eslint-react/recommended-typescript", "React correctness for TS", "React TS zones", "Non-React code"],
  ["@eslint-react/disable-rsc", "Remove RSC rules", "Non-RSC runtime", "RSC framework"],
  [
    "@eslint-react/disable-dom + disable-web-api",
    "Remove DOM/web API rules",
    "Non-DOM React runtime",
    "React DOM"
  ],
  ["@next/next/core-web-vitals", "Framework correctness", "Next.js", "Non-Next"],
  ["react-refresh/vite", "Vite fast-refresh export contract", "Vite React", "Non-Vite"],
  ["testing-library/flat/react", "RTL-specific correctness", "RTL tests", "Non-RTL tests"],
  [
    "diff/flat/ci (v2) or createProcessor({mode: ci}) (v3)",
    "Incremental CI filtering",
    "Temporary migration",
    "Full baseline gate"
  ],
];
const RULE_STATE_CLASSIFICATION = {
  "@typescript-eslint/no-unused-vars": "default",
  "simple-import-sort/imports": "conditional",
  "simple-import-sort/exports": "default",
  "@typescript-eslint/consistent-type-imports": "default",
  "@typescript-eslint/no-unnecessary-condition": "default",
  "@typescript-eslint/return-await": "default",
  "react-hooks/rules-of-hooks": "default",
  "react-hooks/exhaustive-deps": "conditional",
  "import-x/no-default-export": "conditional",
  "@typescript-eslint/no-explicit-any": "conditional",
};
const COMPOUND_CONTRACTS = [
  [
    "react-hooks-diagnostic-ownership",
    "React + official Hooks",
    "Official Hooks owns overlapping diagnostics",
    "Restore React equivalents if official plugin removed"
  ],
  [
    "typescript-importx-resolver",
    "TS + import-x",
    "General resolver-next interface",
    "Remove only if import resolution disabled"
  ],
  [
    "typescript-unused-import-autofix",
    "TS + verified side-effect contract",
    "Native unused import autofix; one owner",
    "Disable autofix when side effects uncertain"
  ],
  [
    "typed-baseline-plus-tooling-files-disable-typechecked",
    "Typed baseline + tooling outside graph",
    "Disable typed analysis only in tooling",
    "Restore when graph includes tooling"
  ],
  [
    "next-app-strict-entrypoint-exception",
    "Next + named export policy",
    "Scoped default export exception",
    "Remove when framework contract changes"
  ],
  [
    "test-relaxed-type-boundary",
    "Tests + typed baseline",
    "Scoped fixture relaxations",
    "Tighten after migration"
  ],
];

// Optional dependencies are loaded only when selected. Missing selected packages fail loudly.
const load = async (feature, packageName) => has(feature) ? import(packageName) : undefined;
const importX = (await load("importX", "eslint-plugin-import-x"))?.importX;
const resolver = await load("importX", "eslint-import-resolver-typescript");
const promise = (await load("asyncHeavy", "eslint-plugin-promise"))?.default;
const react = (await load("react", "@eslint-react/eslint-plugin"))?.default;
const reactHooks = (await load("react", "eslint-plugin-react-hooks"))?.default;
const jsxA11y = (await load("accessibility", "eslint-plugin-jsx-a11y-x"))?.default;
const reactRefresh = (await load("viteHmr", "eslint-plugin-react-refresh"))?.reactRefresh;
const next = await load("next", "@next/eslint-plugin-next");
const testingLibrary = (await load("tests", "eslint-plugin-testing-library"))?.default;
const vitest = (await load("vitest", "@vitest/eslint-plugin"))?.default;
const playwright = (await load("e2e", "eslint-plugin-playwright"))?.default;
const jestDom = (await load("jestDom", "eslint-plugin-jest-dom"))?.default;
const tanstackQuery = (await load("tanstackQuery", "@tanstack/eslint-plugin-query"))?.default;
const unicorn = (await load("unicorn", "eslint-plugin-unicorn"))?.default;
const diff = (await load("diffCi", "eslint-plugin-diff"))?.default;
const sonarjs = (await load("maintainability", "eslint-plugin-sonarjs"))?.default;
const unusedOptions = {
  args: "all",
  argsIgnorePattern: "^_",
  caughtErrors: "all",
  caughtErrorsIgnorePattern: "^_",
  destructuredArrayIgnorePattern: "^_",
  varsIgnorePattern: "^_",
  ignoreRestSiblings: true
};
const typedRules = {
  "no-implied-eval": "off", "@typescript-eslint/no-implied-eval": "error",
  "no-throw-literal": "off", "@typescript-eslint/only-throw-error": "error",
  "prefer-promise-reject-errors": "off", "@typescript-eslint/prefer-promise-reject-errors": "error",
  "require-await": "off", "@typescript-eslint/require-await": "error",
  "@typescript-eslint/no-unnecessary-condition": "error",
  "@typescript-eslint/return-await": ["error", "error-handling-correctness-only"],
  "@typescript-eslint/prefer-nullish-coalescing": "error",
};
const baseConfigs = [
  globalIgnores([
    "**/node_modules/**",
    "**/dist/**",
    "**/build/**",
    "**/coverage/**",
    "**/.next/**",
    "**/.turbo/**",
    "**/out/**",
    "**/out-tsc/**"
  ]),
  {
    name: "policy/js-baseline",
    files: ALL_SRC,
    extends: [js.configs.recommended],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "simple-import-sort": simpleImportSort },
    rules: {
      "simple-import-sort/imports": "warn",
      "simple-import-sort/exports": "warn",
      "no-unused-vars": ["error", unusedOptions],
      eqeqeq: "error",
      curly: ["warn", "all"],
      "object-shorthand": "warn"
    }
  },
  {
    name: "policy/ts-baseline", files: TS_SRC, extends: [tseslint.configs.recommended], rules: {
      // Core rules disabled because TS-aware extensions own their diagnostics.
      "no-array-constructor": "off", "@typescript-eslint/no-array-constructor": "error",
      "no-unused-vars": "off", "@typescript-eslint/no-unused-vars": ["error", { ...unusedOptions, enableAutofixRemoval: { imports: has("autofixUnusedImports") } }],
      "no-unused-expressions": "off", "@typescript-eslint/no-unused-expressions": "error",
      "no-shadow": "off", "@typescript-eslint/no-shadow": "error",
      "no-use-before-define": "off", "@typescript-eslint/no-use-before-define": "error",
      "no-redeclare": "off", "@typescript-eslint/no-redeclare": "error",
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/consistent-type-imports": ["warn", { prefer: "type-imports", disallowTypeAnnotations: true, fixStyle: "separate-type-imports" }],
      "@typescript-eslint/no-explicit-any": "warn",
    }
  },
  ...(has("typeAwareTs") ? [overlay("typed-ts", "tooling", TS_SRC, "Type-aware rules require project membership; tooling is excluded", {
    ignores: TOOLING_SRC,
    extends: [
      has("strictTypeChecked") ? tseslint.configs.strictTypeChecked : tseslint.configs.recommendedTypeChecked,
      ...(has("stylisticTypeChecked") ? [tseslint.configs.stylisticTypeChecked] : [])
    ],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      ...typedRules,
      "@typescript-eslint/no-unused-vars": ["error", { ...unusedOptions, enableAutofixRemoval: { imports: has("autofixUnusedImports") } }],
      "@typescript-eslint/no-explicit-any": "warn"
    },
    inheritOffReason: true,
  })] : []),
  ...(has("nodeOnly") ? [
    overlay("node-runtime", "runtime", ALL_SRC, "Node-only runtime", { languageOptions: { globals: globals.node } })
  ] : [
    overlay(
      "browser-runtime",
      "runtime",
      BROWSER_SRC,
      "Browser runtime; narrow globs for mixed applications",
      { ignores: NODE_SRC, languageOptions: { globals: globals.browser } }
    ),
    overlay("node-tooling", "runtime", NODE_SRC, "Node runtime and tooling", { languageOptions: { globals: globals.node } }),
  ]),
  ...(has("importX") ? [
    overlay(
      "import-x",
      "tooling",
      ALL_SRC,
      "Import hygiene and sorting ownership",
      {
        extends: [importX.flatConfigs.recommended],
        settings: { "import-x/resolver-next": [resolver.createTypeScriptImportResolver({ alwaysTryTypes: true })] },
        rules: {
          "import-x/order": "off",
          "import-x/no-duplicates": "error",
          "import-x/extensions": ["error", "never", { json: "always" }],
          "import-x/no-default-export": "warn"
        },
        offReasons: { "import-x/order": "simple-import-sort owns ordering" }
      }
    ),
    overlay(
      "typescript-importx-resolver",
      "tooling",
      TS_SRC,
      "TypeScript import semantics; resolver-next is not Next.js-specific",
      { extends: [importX.flatConfigs.typescript] }
    ),
  ] : []),
  ...(has("asyncHeavy") ? [
    overlay(
      "promise-correctness",
      "risk",
      ALL_SRC,
      "Promise-chain correctness complements typed promise rules",
      { extends: [promise.configs["flat/recommended"]] }
    )
  ] : []),
];

// Prefer official React Hooks / Compiler diagnostics. Disable overlapping rules
// dynamically from the official recommended rule set, only if React defines them.
const hookOverlapRules = react ? Object.fromEntries(Object.keys(reactHooks.configs.recommended.rules)
  .map((ruleName) => ruleName.replace(/^react-hooks\//, "@eslint-react/"))
  .filter((ruleName) => Object.hasOwn(react.rules, ruleName.slice("@eslint-react/".length)))
  .map((ruleName) => [ruleName, "off"])) : {};
const conditionalConfigs = [
  ...(has("react") ? [overlay("react-hooks-diagnostic-ownership", "runtime", REACT_SRC, "React semantic and JSX correctness; official Hooks owns overlapping diagnostics", {
    ignores: TOOLING_SRC,
    extends: [
      react.configs.recommended,
      ...(!has("next") ? [react.configs["disable-rsc"]] : []),
      ...(!has("reactDom") ? [react.configs["disable-dom"], react.configs["disable-web-api"]] : []),
      reactHooks.configs.recommended
    ],
    rules: { ...hookOverlapRules, "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "warn" }, inheritOffReason: true,
  }, "frontend")] : []),
  ...(has("accessibility") ? [
    overlay(
      "jsx-accessibility",
      "runtime",
      JSX_SRC,
      "Static accessibility checks for React DOM",
      { ignores: TOOLING_SRC, extends: [jsxA11y.configs.recommended] },
      "frontend"
    )
  ] : []),
  ...(has("viteHmr") ? [
    overlay(
      "vite-refresh",
      "runtime",
      JSX_SRC,
      "Fast refresh export contract",
      {
        ignores: TOOLING_SRC,
        extends: [reactRefresh.configs.vite()],
        rules: { "react-refresh/only-export-components": "warn" }
      },
      "frontend"
    )
  ] : []),
  ...(has("next") ? [
    overlay(
      "next-core-web-vitals",
      "runtime",
      REACT_SRC,
      "Standalone Next rules avoid bundled legacy React/import plugins",
      { ignores: TOOLING_SRC, extends: [(next.flatConfig ?? next.default.flatConfig).coreWebVitals] },
      "frontend-platform"
    )
  ] : []),
  ...(has("strictImportBoundary") ? [
    overlay(
      "library-boundary-strictness",
      "zone",
      ["packages/**/*.{ts,tsx,js,jsx}"],
      "Library profile prefers named exports",
      { rules: { "import-x/no-default-export": "error" } }
    )
  ] : []),
  ...(has("next") && has("importX") ? [
    overlay(
      "next-app-strict-entrypoint-exception",
      "zone",
      NEXT_ENTRYPOINTS,
      "Framework entrypoints require default exports; narrow to actual routes",
      { rules: { "import-x/no-default-export": "off" }, inheritOffReason: true },
      "frontend-platform"
    )
  ] : []),
  ...(has("tests") ? [
    overlay(
      "testing-library-react",
      "zone",
      TEST_SRC,
      "React Testing Library test API correctness",
      { ignores: E2E_SRC, extends: [testingLibrary.configs["flat/react"]] },
      "qa"
    )
  ] : []),
  ...(has("vitest") ? [
    overlay(
      "vitest",
      "zone",
      TEST_SRC,
      "Vitest-specific correctness",
      { ignores: E2E_SRC, extends: [vitest.configs.recommended] },
      "qa"
    )
  ] : []),
  ...(has("jestDom") ? [
    overlay(
      "jest-dom",
      "zone",
      TEST_SRC,
      "DOM matcher correctness",
      { ignores: E2E_SRC, extends: [jestDom.configs["flat/recommended"]] },
      "qa"
    )
  ] : []),
  ...(has("e2e") ? [
    overlay(
      "playwright-e2e-discipline",
      "zone",
      E2E_SRC,
      "E2E selector and hook discipline",
      { extends: [playwright.configs["flat/recommended"]] },
      "qa"
    )
  ] : []),
  ...(has("tests") || has("vitest") || has("jestDom") || has("e2e") ? [
    overlay(
      "test-relaxed-type-boundary",
      "zone",
      [...TEST_SRC, ...E2E_SRC],
      "Controlled test doubles and fixture shaping",
      {
        rules: { "@typescript-eslint/no-explicit-any": "off", ...(has("importX") ? { "import-x/first": "off" } : {}) },
        inheritOffReason: true
      },
      "qa"
    )
  ] : []),
  ...(has("tanstackQuery") ? [
    overlay(
      "tanstack-query-correctness",
      "risk",
      REACT_SRC,
      "Query lifecycle and cache correctness",
      { ignores: TOOLING_SRC, extends: [tanstackQuery.configs["flat/recommended"]] },
      "frontend"
    )
  ] : []),
  ...(has("unicorn") ? [
    overlay(
      "unicorn-curated-maintainability",
      "maturity",
      ALL_SRC,
      "Curated maintainability; accept null and established names",
      {
        extends: [unicorn.configs.recommended],
        rules: { "unicorn/no-null": "off", "unicorn/prevent-abbreviations": "off" },
        inheritOffReason: true
      }
    )
  ] : []),
  ...(has("maintainability") ? [
    overlay(
      "maintainability-family-sonar",
      "risk",
      TS_SRC,
      "Complex logic maintainability",
      { plugins: { sonarjs }, rules: { "sonarjs/cognitive-complexity": ["warn", 20] } }
    )
  ] : []),
  ...(has("diffCi") ? [
    overlay(
      "diff-ci-migration-gate",
      "tooling",
      ALL_SRC,
      "Temporary changed-line CI filtering; full lint must run independently",
      {
        migration: true,
        ...(typeof diff.createProcessor === "function" ? { processor: diff.createProcessor({ mode: "ci" }) } : { extends: [diff.configs["flat/ci"]] })
      }
    )
  ] : []),
  overlay(
    "generated-code-relaxations",
    "zone",
    GENERATED_SRC,
    "Generated output permits weakly typed serializers and required entrypoints",
    {
      rules: {
        "@typescript-eslint/no-explicit-any": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        ...(has("importX") ? { "import-x/no-default-export": "off" } : {})
      },
      inheritOffReason: true
    }
  ),
  overlay(
    "node-cli-tooling-pragmatic-interop",
    "zone",
    TOOLING_SRC,
    "Tooling CJS interop, weakly typed APIs and required default exports",
    {
      rules: {
        "@typescript-eslint/no-require-imports": "off",
        "@typescript-eslint/no-explicit-any": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        ...(has("importX") ? { "import-x/no-default-export": "off" } : {})
      },
      inheritOffReason: true
    }
  ),
  ...(has("typeAwareTs") ? [
    overlay(
      "typed-baseline-plus-tooling-files-disable-typechecked",
      "tooling",
      TOOLING_SRC,
      "Tooling may be outside the TypeScript project graph",
      { extends: [tseslint.configs.disableTypeChecked] }
    )
  ] : []),
  ...(has("relaxedTestTypeBoundary") ? [
    overlay(
      "test-zone-extra-relaxation-migration",
      "maturity",
      TEST_SRC,
      "Temporary legacy fixture migration",
      { migration: true, rules: { "@typescript-eslint/no-unsafe-member-access": "off" }, inheritOffReason: true },
      "qa"
    )
  ] : []),
];

/** Enforcement gates. Actual effective configs and rule behavior must be tested in CI. */
const finalConfigs = defineConfig([...baseConfigs, ...conditionalConfigs, prettier]);
for (const [preset, effect, useWhen, doNotUseWhen] of NON_RECOMMENDED_PRESETS) assert(preset && effect && useWhen && doNotUseWhen, "incomplete preset registry");
for (const [ruleName, state] of Object.entries(RULE_STATE_CLASSIFICATION)) assert(["default", "conditional", "migration", "legacy"].includes(state), `${ruleName}: invalid state`);
for (const [id, trigger, effect, rollback] of COMPOUND_CONTRACTS) assert(id && trigger && effect && rollback, "incomplete compound contract");
assert(new Set(conditionContracts.map(({ blockId }) => blockId)).size === conditionContracts.length, "duplicate condition contract id");
for (const config of finalConfigs) {
  for (const ruleName of Object.keys(config.rules ?? {})) {
    // eslint-config-prettier may contain legacy off-only keys; no legacy rule may be enabled.
    if (/^(import|react|jsx-a11y)\//.test(ruleName)) assert(isOffRule(config.rules[ruleName]), `legacy rule enabled: ${ruleName}`);
  }
  assert(!("import/resolver" in (config.settings ?? {})), "legacy import/resolver setting");
}
export default finalConfigs;
```

## 13) Practical Adoption Flow

1. Start with the single-file template in this spec.
2. Toggle `FEATURES` per repository context.
3. Add repository-local conditional blocks only with full condition-contract metadata.
4. After stabilization, split into shared presets (`base`, `react`, `next`, `test`, `strict-ui`) as needed.

Result: one canonical policy source with context-aware precision and implementation-ready defaults.
