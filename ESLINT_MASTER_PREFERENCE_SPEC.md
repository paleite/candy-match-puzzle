# ESLint Master Preference Specification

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

## 1) Purpose and Scope

This specification defines the present-tense ESLint standard and operating policy for modern repositories. It is a preference model, not a forensic archive of every historical lint choice ever tolerated.

The standard is designed to optimize:

- readability
- maintainability
- refactor safety
- defect prevention over style bikeshedding
- explicit imports and predictable module boundaries
- low false-positive rates required for real adoption

The standard treats contexts as first-class:

- app code
- library code
- generated code
- tests
- e2e
- framework glue
- scripts/tooling/config zones

## 2) Evidence Model and Method

Primary evidence inputs:

- `eslint-candidates.tsv`
- `eslint-config-evidence.tsv`
- current config snapshots under `eslint-review/` (source of truth for plugin/rule presence)

Non-authoritative inputs:

- `eslint-analysis/*.imports.txt`
- `eslint-analysis/*.plugins.txt`
- `eslint-analysis/*.rule-keys.txt`

These generated text artifacts were useful for rough triage, but are not reliable enough for canonical frequency claims. They are now deprecated as evidence sources.

Dataset snapshot (2026-04-23):

- 114 candidate ESLint config files
- 56 flat configs
- 58 legacy `.eslintrc*`
- top 25 by commit count: 16 flat, 9 legacy
- candidates with `>=8` commits: 13 total, 9 flat, 4 legacy

### 2.1 Config taxonomy and why

- flat config (`eslint.config.*`, `eslint.base.*`):
  - directional modern baseline for new and actively maintained repos.
- legacy config (`.eslintrc*`):
  - historical evidence and migration input; not auto-authority for current defaults.
- CI/diff mode (`plugin:diff/ci`, `eslint-plugin-diff`):
  - rollout mechanism for changed-lines gates in CI; not a full-standard replacement.

### 2.2 Canonical detection patterns

Approved plugin detection patterns in raw config files:

- ESM/CJS package references:
  - `import ... from "eslint-plugin-*"`
  - `require("eslint-plugin-*")`
- legacy preset references:
  - `extends: ["plugin:<key>/<preset>"]` (for example `plugin:diff/ci`)
- plugin declaration blocks:
  - `plugins: [...]`
  - `plugins: { ... }`
- flat-config preset spreads:
  - `<plugin>.configs[...]`
  - `<plugin>.flatConfigs...`

### 2.3 Canonical plugin normalization

Normalize each raw token to one canonical plugin key before counting:

| canonical_plugin_key | raw token examples |
| --- | --- |
| `diff` | `eslint-plugin-diff`, `plugin:diff/ci` |
| `typescript-eslint` | `typescript-eslint`, `@typescript-eslint/*`, `plugin:@typescript-eslint/*` |
| `react-hooks` | `eslint-plugin-react-hooks`, `react-hooks/*`, `plugin:react-hooks/*` |
| `react-refresh` | `eslint-plugin-react-refresh`, `react-refresh/*`, `plugin:react-refresh/*` |
| `import-x` | `eslint-plugin-import-x`, `import-x/*`, `plugin:import-x/*` |
| `import` | `eslint-plugin-import`, `import/*`, `plugin:import/*` |
| `testing-library` | `eslint-plugin-testing-library`, `testing-library/*`, `plugin:testing-library/*` |
| `playwright` | `eslint-plugin-playwright`, `playwright/*`, `plugin:playwright/*` |
| `jest-dom` | `eslint-plugin-jest-dom`, `jest-dom/*`, `plugin:jest-dom/*` |
| `unicorn` | `eslint-plugin-unicorn`, `unicorn/*`, `plugin:unicorn/*` |
| `tanstack-query` | `@tanstack/eslint-plugin-query`, `plugin:@tanstack/eslint-plugin-query/*`, `@tanstack/query/*` |

### 2.4 Reproducible search + manual verification workflow

1. Search raw config corpus (`eslint-review/`) for approved patterns.
2. Aggregate to canonical plugin key, with two metrics:
   - config count (file-level unique usage)
   - weighted signal (sum of `commit_count` from copied filename format: `<rank>__<commit_count>__...`)
3. Split metrics by config format:
   - flat count
   - legacy count
   - combined count
4. Manually inspect ambiguous/high-impact hits before publishing counts.

Minimal command workflow:

```bash
# 1) locate candidate hits for one plugin key
rg -n 'eslint-plugin-diff|plugin:diff/' eslint-review

# 2) aggregate by file with commit-weight from filename
rg -l 'eslint-plugin-diff|plugin:diff/' eslint-review \
| awk -F'/' '
  function base(p, n,a){n=split(p,a,"/"); return a[n]}
  { b=base($0); split(b, p, "__"); w+=p[2];
    if (b ~ /\.eslintrc/) legacy++; else flat++; }
  END { printf "flat=%d legacy=%d total=%d weighted=%d\n", flat, legacy, flat+legacy, w }
'
```

### 2.5 Non-`recommended` preset registry (mandatory)

Rule:

- whenever a config uses a preset other than plain `recommended` (`plugin:*/recommended` or `flat/recommended`), that preset must be documented in this section with explicit rationale, effect, when-to-use, and when-not-to-use.
- this includes presets such as `diff/ci`, `*/typescript`, `strict-type-checked`, `stylistic-type-checked`, framework bundles, and any other named mode.

Historical documented non-`recommended` presets (April 2026 corpus snapshot; not the current implementation registry):

| preset | config_count | weighted_signal | effect | use_when | do_not_use_when |
| --- | --- | --- | --- | --- | --- |
| `plugin:diff/ci` | 2 | 103 | limits lint gate to changed lines/files in CI | incremental rollout, high legacy debt, need staged enforcement without blocking all repos | as long-term replacement for full-project lint baseline |
| `plugin:import/typescript` | 3 | 15 | enables TS-aware behavior for `eslint-plugin-import` | legacy stacks still on `import` plugin | modern stacks already standardized on `import-x` or without import plugin |
| `plugin:import-x/typescript` | 3 | 29 | enables TS-aware behavior for `eslint-plugin-import-x` | TS repos using path aliases/resolver-dependent import checks | pure JS repos without TS module-resolution needs |
| `plugin:react/jsx-runtime` | 7 | 46 | adapts React lint expectations for automatic JSX runtime | React repos on modern JSX transform/runtime | non-React repos or classic runtime-only setups that intentionally differ |
| `plugin:testing-library/react` | 2 | 29 | adds React Testing Library-specific correctness and ergonomics rules | RTL-based component test suites | repos not using RTL patterns |
| `plugin:@typescript-eslint/recommended-type-checked` | 5 | 64 | enables typed TS rules requiring type information | mature TS repos with reliable `project`/`projectService` setup | migration-heavy repos with unstable type graph/performance budget |
| `plugin:@typescript-eslint/strict-type-checked` | 5 | 34 | tightens typed TS correctness beyond recommended-type-checked | high-maturity domains with low lint churn and team readiness for stricter rules | early migration phases or high-friction code zones |
| `plugin:@typescript-eslint/stylistic-type-checked` | 4 | 6 | adds stylistic typed rules on top of typed baseline | teams explicitly opting into stylistic TS consistency | teams prioritizing minimal rule surface/noise |
| `plugin:@typescript-eslint/eslint-recommended` | 2 | 29 | compatibility bridge between ESLint core defaults and TS parsing | legacy `.eslintrc` compatibility scenarios | modern flat configs where direct TS presets already cover needs |
| `plugin:@tanstack/eslint-plugin-query/recommended` | 3 | 32 | adds React Query/TanStack Query correctness checks | repos using TanStack Query heavily | repos without TanStack Query |
| `eslint-config-next/core-web-vitals` | 3 | 10 | applies Next.js core-web-vitals lint policy | Next.js apps targeting web-vitals alignment | non-Next.js repos |
| `eslint-config-next/typescript` | 3 | 10 | applies Next.js TypeScript preset integration | Next.js + TS apps | non-Next.js repos |
| `testingLibrary.configs[\"flat/react\"]` | 2 | 28 | flat-config RTL rule set tailored to React test files | flat-config repos with RTL in React tests | non-RTL test stacks |
| `plugin:prettier/recommended` | 1 | 1 | runs Prettier through ESLint (`eslint-plugin-prettier`) | never for this policy | always disallowed; use `eslint-config-prettier` only |

Documented `diff/ci` usage locations:

- `eslint-review/1__76__...xxl-monorepo...eslintrc.js`
- `eslint-review/2__27__...capchap-frontend...eslintrc.cjs`

Method:

1. Use current content from top-signal configs as primary evidence.
2. Use commit metadata as rationale/provenance support.
3. Treat old/high-count legacy files as evidence, not authority.

## 3) Philosophy and Anti-Goals

Core philosophy:

- correctness over cosmetics
- explicitness over cleverness
- consistency over improvisation
- scoped exceptions over broad disablement
- lint as executable architecture, not style theater
- strict enough to prevent defects, not strict enough to cause chronic bypass

A good rule should do at least one of:

- prevent a real bug class
- improve intent clarity
- reduce hidden coupling
- make automated refactors safer
- increase CI signal quality

Anti-goals:

- preserving every historical quirk
- treating inherited template choices as immutable conviction
- optimizing strict appearance over practical quality
- creating noisy lint that teams learn to ignore

## 4) Decision States, Taxonomy, and Scoring

### 4.1 Decision states

Use these states when classifying rules/plugins:

- `default` / `preference`: actively endorsed baseline in most matching repos
- `contextual` / `conditional`: endorsed only when explicit condition contract is satisfied
- `adaptation` / `migration`: temporary exception due to tooling or adoption constraints
- `uncertain`: conflicting severities and weak rationale signal
- `drop`: low recurrence, high friction, poor portability
- `legacy`: historical usage not re-endorsed in recent flat-config direction

For controversial rules, additionally classify rationale intent as:

- default preference
- contextual preference
- team/framework-driven exception
- migration aid
- legacy leftover

A rule without rationale must not auto-promote to default.

### 4.2 Scoring model (0-3 each)

Score dimensions:

- recurrence
- recency
- authorship intent
- explicit rationale
- portability
- friction (inverse; higher friction lowers keep confidence)

Classification guidance:

- keep by default: high recurrence + recency + portability, low friction
- keep conditionally: medium recurrence/portability or clear context coupling
- uncertain: conflicting severities + weak rationale
- drop: low recurrence + high friction + low portability
- legacy: old usage not re-endorsed in recent flat configs

Promotion rule:

- promote `conditional` to `default` only after at least two mature repos use it with low friction.

## 5) Baseline Standard (Modern TS/React)

Default stack for modern TS/React repositories:

- ESLint 10 flat config (Node.js 24 LTS reference runtime)
- `@eslint/js` recommended baseline
- `@typescript-eslint` (typed linting where project graph supports it)
- ESLint React (`@eslint-react/eslint-plugin`, including React X) + official React Hooks; JSX A11y X for React DOM
- import hygiene via `eslint-plugin-import-x`
- import sorting via `eslint-plugin-simple-import-sort`
- dead import diagnostics via `@typescript-eslint/no-unused-vars` (native import autofix conditional on side-effect safety)
- promise safety via `eslint-plugin-promise` where async-heavy code exists
- Prettier conflict neutralization via `eslint-config-prettier` late in config order
- never run Prettier through ESLint (`eslint-plugin-prettier` is disallowed)

Canonical default recommendation for new TS/React repos:

- flat config baseline
- typed TS linting where feasible
- hooks correctness enabled
- import hygiene + sorting + unused import cleanup
- `eslint-config-prettier` compatibility layer (config only)
- explicit contextual override blocks with reasons

## 6) Plugin Policy Matrix

### 6.1 Keep by default

- `@typescript-eslint`
- `eslint-plugin-import-x`
- `eslint-plugin-simple-import-sort`
- native `@typescript-eslint/no-unused-vars` (import autofix conditional)
- `@eslint-react/eslint-plugin` (React zones)
- `eslint-plugin-jsx-a11y-x` (React DOM zones; dependency audit required)
- `eslint-plugin-react-hooks`
- `eslint-plugin-promise` for async-heavy repositories

### 6.2 Keep conditionally

- `@vitest/eslint-plugin` (Vitest zones)
- `eslint-plugin-testing-library`
- `eslint-plugin-playwright`
- `eslint-plugin-jest-dom`
- `eslint-plugin-react-refresh`
- `eslint-plugin-unicorn`
- `eslint-plugin-diff`
- `@tanstack/eslint-plugin-query`
- maintainability family (Sonar-style complexity checks)

### 6.3 Conditional plugin conditions and usage notes

- `eslint-plugin-testing-library`
  - condition: React Testing Library tests exist (for example `**/*.test.*`, `**/__tests__/**`) and team wants test API guardrails.
- `eslint-plugin-playwright`
  - condition: Playwright e2e tests exist (`tests/e2e/**`, `playwright/**`) and team wants locator/hook discipline.
- `eslint-plugin-jest-dom`
  - condition: Jest/Vitest DOM matchers are used.
- `eslint-plugin-react-refresh`
  - condition: Vite/HMR React apps where export shape affects fast-refresh correctness.
- `eslint-plugin-unicorn`
  - condition: team wants extra maintainability checks and accepts curated opt-outs for noisy rules.
- `eslint-plugin-diff`
  - condition: incremental adoption needed (lint changed lines/files first in CI; full lint later).
- maintainability family (`sonarjs`-style)
  - condition: complex business logic and team accepts occasional refactor-driven churn.
- `@tanstack/eslint-plugin-query`
  - condition: React Query/TanStack Query usage where query-specific correctness rules are valuable.

Plugin caveats:

- `import-x` resolver contract for TypeScript repos is mandatory:
  - if TypeScript + `import-x` are enabled, configure TypeScript resolver support.
  - flat config baseline: set `settings["import-x/resolver-next"]` to an array containing `createTypeScriptImportResolver(...)`.
  - legacy baseline: use `plugin:import-x/typescript` (or equivalent resolver settings).
  - missing resolver setup is a config bug and should block promotion to default policy.
- `unicorn` should be tuned aggressively where noise exceeds value (commonly `unicorn/no-null`, `unicorn/prevent-abbreviations`).
- `diff` is a rollout aid, not replacement for full standards.
- `eslint-plugin-prettier` is disallowed:
  - use `eslint-config-prettier` to disable formatting rules.
  - rationale: this avoids formatting-in-lint overhead; typed linting is already expensive, and running Prettier inside ESLint adds significant per-file cost.

### 6.5 Import plugin migration policy (`import` -> `import-x`)

Policy:

- new or updated configs must use `eslint-plugin-import-x`, not `eslint-plugin-import`.
- existing `import` usage is treated as migration debt and should be replaced.
- mixed namespace configs are invalid:
  - do not combine `plugin:import-x/*` with `import/*` rule keys or `settings["import/resolver"]`.
  - migrate all presets/rules/settings to `import-x` namespace in the same change.

Mapping guide:

- `plugin:import/recommended` -> `plugin:import-x/recommended`
- `plugin:import/typescript` -> `plugin:import-x/typescript`
- rule prefix `import/*` -> `import-x/*` (with targeted validation for rule parity)
- resolver settings should move to `import-x` resolver key

Migration procedure:

1. replace `import` presets/plugins/rule keys with `import-x` equivalents
2. enable TypeScript resolver contract when TS is present
3. run rule-diff check for changed diagnostics
4. keep temporary compat exceptions only with explicit expiry/revalidation

### 6.6 Type-aware TS preset contract (non-compound invariant)

Policy:

- any use of type-aware TS presets (`recommendedTypeChecked`, `strictTypeChecked`, or legacy `*-type-checked`) must include type-info wiring.
- valid wiring is `parserOptions.projectService: true` or explicit `parserOptions.project` with TS parser integration.
- this is a hard validity rule, not a compound profile.

Failure mode:

- missing type-info wiring with type-aware presets is an invalid config and must fail review.

### 6.4 Conditional plugin evidence (dual metric, corpus-wide)

Metric definition:

- `*_config_count`: unique config files in `eslint-review/` matching canonical plugin key.
- `weighted_signal`: sum of commit-count weights from copied filename metadata (`<rank>__<commit_count>__...`).

| plugin_key | flat_config_count | legacy_config_count | combined_config_count | weighted_signal | notes/manual_checks |
| --- | --- | --- | --- | --- | --- |
| `diff` | 1 | 2 | 3 | 111 | manually verified both forms: `eslint-plugin-diff` and legacy `plugin:diff/ci` |
| `react-refresh` | 17 | 10 | 27 | 128 | mixed flat + legacy usage; mostly React/Vite contexts |
| `testing-library` | 2 | 3 | 5 | 84 | mostly test-zone scoped usage |
| `playwright` | 3 | 0 | 3 | 30 | flat-only in this corpus snapshot |
| `jest-dom` | 2 | 0 | 2 | 28 | flat-only in this corpus snapshot |
| `unicorn` | 4 | 1 | 5 | 21 | present but still conditional due friction profile |
| `tanstack-query` | 12 | 3 | 15 | 121 | common in stronger React Query repos, still contextual not universal baseline |

## 7) Rule Policy Matrix

### 7.1 Strong defaults

- `@typescript-eslint/no-unused-vars: error` (native unused-import diagnostics; safe autofix opt-in)
- `simple-import-sort/imports: warn` (sometimes `error` in strict repos)
- `simple-import-sort/exports: warn`
- `@typescript-eslint/consistent-type-imports: warn|error`
- `@typescript-eslint/no-unnecessary-condition: error` in typed app/lib or mature typed zones
- `@typescript-eslint/return-await: error` in typed contexts
- `react-hooks/rules-of-hooks: error`

### 7.2 Contextual defaults (must remain contextual)

- `react-hooks/exhaustive-deps`
  - baseline: `warn`
  - escalate: `error` in stable/mature domains
- `import-x/no-default-export`
  - baseline: `warn` for internal libraries/shared modules
  - `off` where framework/host requires default exports
- `@typescript-eslint/no-explicit-any`
  - strict (`warn|error`) in core app/lib/domain logic
  - `off` in generated code, tests, scripts/tooling, migration-heavy files
- `simple-import-sort/imports`
  - baseline: `warn`
  - `error` only in strict CI ordering repos with low churn noise

### 7.3 High-conflict rules (explicit conflict retention)

Observed recurring severity conflicts:

- `import-x/no-default-export`: both `warn` and `off`
- `react-hooks/exhaustive-deps`: `warn`, `error`, and legacy `off`
- `@typescript-eslint/no-explicit-any`: `off`, `warn`, and `error`
- `simple-import-sort/imports`: mostly `warn`, sometimes `error`

Resolution policy:

1. Never force one global severity for high-conflict rules.
2. Define baseline severity plus named override contexts.
3. Require short reason for each override block.
4. Require expiry or revalidation note for migration exceptions.

### 7.4 Common paired strategy

- `no-unused-vars: off`
- `@typescript-eslint/no-unused-vars: error` (or `warn` during migration)
- native import-only autofix: `enableAutofixRemoval: { imports: true }` only after verifying side-effect safety
- keep a single unused-symbol diagnostic owner in each zone; no parallel unused-imports plugin in the TS baseline

Rationale:

- `@typescript-eslint/no-unused-vars` is an extension rule that correctly handles TypeScript syntax and type-only constructs.
- core `no-unused-vars` can mis-report TypeScript code and must be disabled when extension rule is used.
- enabling the TS extension rule preserves configurability and scoped control while keeping TypeScript-aware diagnostics.

Suggested baseline when using TS extension rule:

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

### 7.5 Condition details for contextual rule changes

Stable/mature domain criteria (for escalations like `exhaustive-deps` -> `error`):

- low lint churn for at least 4 weeks
- typed lint already green in CI
- no recurring false-positive complaints for that rule

Framework-required export zones:

- Next.js route and app entrypoint conventions
- framework-mandated default export files
- plugin/runtime adapters with fixed host signatures

Migration-heavy zones:

- recently moved/rewritten modules
- codemod output
- temporary bridge layers

Migration-heavy exceptions must include TODO or issue link for re-tightening date.

### 7.6 Extension rule policy (TypeScript-aware replacements)

When using `@typescript-eslint` extension rules, disable the matching core ESLint rule.

Common replacements in this policy:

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

Rationale:

- extension rules are designed to correctly handle TypeScript syntax and semantics where core rules can miss or misreport.

## 8) Canonical Condition Contract

When a plugin/rule/override is `conditional`, each block must declare:

- condition category: `runtime|zone|tooling|maturity|risk`
- target globs
- owner/team
- reason
- revalidation date or issue link

Canonical category meanings:

- runtime/framework:
  - Next.js, Vite HMR, Node-only, browser-only
- zone:
  - app, library, generated, tests, e2e, scripts, config files, UI/vendor wrappers
- tooling:
  - resolver quality, typed lint availability, monorepo path support, CI budget/capacity
- maturity:
  - migration phase, debt phase, stabilized domain
- risk:
  - known recurring defect class (for example selectors, hook deps, boundary leaks)

## 9) Contextual Profiles

### 9.1 Library profile

- prefer named exports
- enforce stronger boundary/import discipline
- keep typed TS strictness enabled
- `import-x/no-default-export` commonly `warn` or `error` unless explicit exception applies

### 9.2 Application profile

- keep full correctness baseline
- allow selective default exports where framework ergonomics require
- keep import hygiene, sorting, and unused cleanup strict

### 9.3 Next.js / framework profile

- apply framework recommendations (including core-web-vitals where relevant)
- allow framework-mandated export conventions and route/module exceptions
- keep hook correctness active:
  - `react-hooks/rules-of-hooks: error`
  - `react-hooks/exhaustive-deps`: usually `warn`, escalate by maturity criteria

### 9.4 Tests profile (Vitest/Jest/Testing Library)

- enable dedicated test plugins/rules
- relax selected unsafe TS rules where justified
- enforce team-specific testing import boundaries where needed (for example centralized test-utils patterns)

### 9.5 E2E profile (Playwright)

- use Playwright recommended config/profile
- keep locator and hook discipline rules active
- warn-first rollout is acceptable for noisy selector rules before stricter enforcement

### 9.6 Generated code profile

- explicitly relax unsafe/any-style and similar noisy rules where generator output makes strictness low-signal
- keep generator noise from polluting hand-written code standards

### 9.7 Monorepo profile

- centralize shared baseline in base config
- maintain package-aware resolver settings
- keep leaf package/app overrides focused and scoped only

### 9.8 Node/CLI/tooling profile

- disable browser/react assumptions in tooling zones
- allow pragmatic script/config interoperability choices

### 9.9 Compound configs (multi-condition policy)

Use a compound config when behavior must change because two or more context conditions are true at the same time.

Compound config requirements:

- each compound must declare:
  - trigger combination (`runtime + zone + tooling + maturity` as applicable)
  - effect on rules/plugins/presets
  - rollback condition (when to remove or downgrade)
- each canonical compound must include a concrete code example in section 9.10.
- compounds are additive overlays, not baseline replacements.
- compounds must not silently weaken unrelated zones.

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
  - historical provenance: the superseded prop-types, resolver and unused-import compounds appeared in 9, 4 and 21 configs respectively (April 2026 corpus; not counts for their replacements)
- `typed-baseline-plus-tooling-files-disable-typechecked`:
  - trigger: typed baseline active + config/tooling files outside app TS program
  - effect: keep typed baseline for app/lib files, but apply `disableTypeChecked` (or equivalent) on tooling globs
  - rollback: remove exception once tooling files are in a valid TS project graph
  - corpus signal: observed in multiple flat configs with explicit tooling overrides
  - do not use: repos not using typed linting baselines
- `next-app-strict-entrypoint-exception`:
  - trigger: Next.js app + strict import boundary policy
  - effect: keep `import-x/no-default-export` strict generally, but scoped off for framework-required route/app entrypoints
  - rollback: remove if framework conventions change or project exits Next app router contract
  - corpus signal: observed in 5 configs
  - do not use: non-framework modules where named export policy should remain enforced
- `test-relaxed-type-boundary`:
  - trigger: test/e2e zone + strict app/lib baseline
  - effect: keep correctness plugins (`testing-library`, `playwright`, `jest-dom`) while relaxing selected unsafe TS rules in test-only globs
  - rollback: tighten back to baseline after flaky/legacy test migration completes
  - corpus signal: observed in 6 configs
  - do not use: core app/lib files

### 9.10 Compound config code examples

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

## 10) Migration Policy (`.eslintrc*` -> Flat Config)

Directional standard: flat config is preferred baseline.

High-level migration ordering:

- base recommendations/plugins
- context/plugin configs
- Prettier compatibility
- final custom rule block

Canonical detailed order:

1. parser/language baseline
2. base recommended configs
3. framework configs
4. Prettier conflict neutralization
5. project custom rules
6. TS typed-only blocks
7. contextual overrides (tests/generated/scripts/config files)

Migration guidelines:

- centralize shared base config in monorepos
- migrate overrides intentionally, not mechanically
- compat wrappers are temporary bridge, not permanent architecture
- migrate `eslint-plugin-import` usage to `eslint-plugin-import-x` as default path
- preserve explicit overrides for tests, generated files, scripts/tooling, and framework entrypoints
- classify each legacy rule during migration as: keep default / keep contextual / drop / legacy
- every conditional override block must include full condition contract metadata

## 11) Enforcement Rules and AI Agent Operating Policy

### 11.1 Enforcement gates for future edits

Reject changes when:

- new `off` rule is added without reason comment
- new conditional block lacks condition category + target globs
- migration exception lacks revalidation date or issue link
- conditional is promoted to default without evidence threshold
- a non-`recommended` preset is introduced without updating section 2.5 registry (`preset`, `count`, `effect`, `use_when`, `do_not_use_when`)
- a compound config is added without trigger/effect/rollback metadata (section 9.9)
- a new config introduces `eslint-plugin-import` / `plugin:import/*` usage instead of `import-x` without approved migration exception
- a config mixes `import-x` presets/rules with legacy `import/*` rule keys or `settings["import/resolver"]` (invalid; must migrate fully to `import-x`)
- a TypeScript + `import-x` config is missing TypeScript resolver wiring
- a config uses type-aware TS presets without type-info wiring (`projectService` or explicit `parserOptions.project`)

### 11.2 AI agent operating policy for ESLint edits/reviews

When AI edits or reviews ESLint setup:

1. treat this spec as normative source
2. treat history as evidence, not authority
3. weight recent flat-config repos above legacy
4. prefer scoped exceptions over broad/global disable
5. optimize for defect prevention + refactor safety
6. mark uncertain rules as conditional, not default
7. explain trade-offs and confidence level

## 12) Claim Validation Against Corpus

Source audited:

- `/Users/patrickeriksson/Downloads/2026-04-23_10-28-47_Ultimate_ESLint_Config.md`

Verdicts:

- Claim: center of gravity moves toward flat config.
  - Verdict: supported.
  - Evidence: 114 candidates total, 56 flat / 58 eslintrc; among `>=8` commits: 9 flat / 4 eslintrc.
- Claim (April 2026 corpus): the then-current plugin stack included `import-x`, `unused-imports`, `simple-import-sort`, React/Hooks/Refresh, Promise, TypeScript.
  - Verdict: supported (corpus-wide).
  - Evidence (combined config count / weighted signal): `import-x` 29/177, `simple-import-sort` 26/195, `promise` 29/253, `unused-imports` 21/152, `react-hooks` 38/261, `react-refresh` 27/128, `typescript-eslint` 68/358.
- Claim: `@tanstack/eslint-plugin-query` is common in stronger configs.
  - Verdict: partially supported.
  - Evidence: combined usage 15 configs (12 flat, 3 legacy), weighted signal 121; common but not universal baseline.
- Claim: typed linting with `projectService` is default direction.
  - Verdict: partially supported.
  - Evidence: `projectService` appears in 11/114 corpus configs; strong modern signal, not universal.
- Claim: Prettier is used as conflict disabler (not formatting enforcer in ESLint).
  - Verdict: supported.
  - Evidence: `eslint-config-prettier` appears in 12 configs; `plugin:prettier/recommended` appears in 1 config and is treated as legacy anti-pattern in this spec.
- Claim: `strict-boolean-expressions` should not be baseline default.
  - Verdict: supported.
  - Evidence: appears in 3/114 configs.
- Claim: `react/function-component-definition` is not fully settled.
  - Verdict: supported.
  - Evidence: appears in 11/114 configs with mixed policy.

Conclusion:

- prior direction is largely correct; upgrades required were evidence-strength labeling, explicit condition criteria, explicit flat/legacy split, and removing reliance on deprecated generated artifacts.

## 13) Global Master Config Template (Feature-Flagged, Single File)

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

## 14) Practical Adoption Flow

1. Start with the single-file template above.
2. Toggle `FEATURES` per repository context.
3. Add repo-local conditional blocks only with full condition contract metadata.
4. After stabilization, split shared presets (`base`, `react`, `next`, `test`, `strict-ui`).

This keeps one global reference while preserving context-aware precision.
