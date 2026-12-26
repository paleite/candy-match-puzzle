// Canonical agent-ready ESLint flat config — ESLint 10 / Node.js 24 LTS.
// Modernization snapshot: 2026-12-26. See both companion specifications.
// Reviewed release targets: ESLint 10.17.0, typescript-eslint 8.77.0, import-x 4.20.4.
// Keep new optional rules out of the baseline until diagnostic ownership is validated.
// Adapt feature flags AND source zones to the repository; verify with --print-config.
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier/flat";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import globals from "globals";
import tseslint from "typescript-eslint";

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
  // Numeric/boolean grid layers under noUncheckedIndexedAccess yield `T | undefined`; truthiness checks are intentional.
  "@typescript-eslint/prefer-nullish-coalescing": ["error", { ignorePrimitives: { boolean: true, number: true } }],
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
const hookOverlapRules = react ? Object.fromEntries(Object.keys(reactHooks.configs.flat.recommended.rules)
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
      reactHooks.configs.flat.recommended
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
