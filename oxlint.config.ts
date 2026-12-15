import { defineConfig } from "oxlint";

// The correctness and suspicious categories enable most rules of the listed plugins. The rules
// below add every other type-aware, React (including all React Compiler rules) and JSX
// accessibility rule that fits this codebase. CI runs with --deny-warnings, so a rule is either
// "error" or "off"; each "off" names its reason.
export default defineConfig({
  options: {
    // Replaces the --type-aware flag, so editors run the same rules. Oxlint uses the tsrs backend.
    typeAware: true,
    // A suppression comment that no longer suppresses anything fails the lint.
    reportUnusedDisableDirectives: "error",
  },
  plugins: ["typescript", "react", "jsx-a11y", "import", "vitest"],
  categories: {
    correctness: "error",
    suspicious: "error",
  },
  rules: {
    "import/no-unassigned-import": ["error", { allow: ["**/*.css"] }],
    "typescript/no-explicit-any": "error",
    "typescript/no-non-null-assertion": "error",

    // Type-aware rules. Those in the correctness and suspicious categories are already on.
    "typescript/consistent-type-exports": "error",
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "typescript/no-mixed-enums": "error",
    "typescript/no-unnecessary-qualifier": "error",
    "typescript/no-unsafe-argument": "error",
    "typescript/no-unsafe-assignment": "error",
    "typescript/no-unsafe-call": "error",
    "typescript/no-unsafe-member-access": "error",
    "typescript/no-unsafe-return": "error",
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/only-throw-error": "error",
    "typescript/prefer-find": "error",
    "typescript/prefer-includes": "error",
    "typescript/prefer-readonly": "error",
    "typescript/prefer-reduce-type-parameter": "error",
    "typescript/prefer-regexp-exec": "error",
    "typescript/prefer-return-this-type": "error",
    "typescript/prefer-string-starts-ends-with": "error",
    "typescript/related-getter-setter-pairs": "error",
    "typescript/restrict-plus-operands": "error",
    "typescript/return-await": "error",
    "typescript/switch-exhaustiveness-check": "error",
    "typescript/use-unknown-in-catch-callback-variable": "error",
    // Misreports exhaustive discriminated-union switches; noImplicitReturns covers the real cases.
    "typescript/consistent-return": "off",
    // Prefers `value!`, which conflicts with no-non-null-assertion.
    "typescript/non-nullable-type-assertion-style": "off",
    // Off until their violations are fixed (counts from December 2026):
    "typescript/dot-notation": "off", // 4, all in the download scripts
    "typescript/no-confusing-void-expression": "off", // 50, mostly event-handler shorthands
    "typescript/no-deprecated": "off", // 5: zod .finite(), KeyboardEvent.keyCode, toMatchTypeOf
    "typescript/prefer-nullish-coalescing": "off", // 4
    "typescript/prefer-promise-reject-errors": "off", // 1, rejects with an unknown catch value
    "typescript/prefer-readonly-parameter-types": "off", // 329, needs readonly types throughout
    "typescript/promise-function-async": "off", // 18
    "typescript/require-await": "off", // 22, mostly async test doubles without await
    "typescript/strict-boolean-expressions": "off", // 62
    "typescript/strict-void-return": "off", // 8
    // Nursery rules, still under development in Oxlint:
    "typescript/no-unnecessary-condition": "off", // 6
    "typescript/prefer-optional-chain": "off", // 1

    // React Compiler rules. The other 16 are in the correctness and suspicious categories.
    "react/invariant": "error",
    "react/no-deriving-state-in-effects": "error",
    "react/rule-suppression": "error",
    "react/syntax": "error",
    "react/todo": "error",
    "react/unsupported-syntax": "error",

    // Other React rules outside the enabled categories.
    "react/checked-requires-onchange-or-readonly": "error",
    "react/display-name": "error",
    "react/exhaustive-deps": "error",
    "react/function-component-definition": "error",
    "react/hook-use-state": "error",
    "react/jsx-boolean-value": "error",
    "react/jsx-curly-brace-presence": "error",
    "react/jsx-filename-extension": ["error", { extensions: [".tsx"] }],
    "react/jsx-fragments": "error",
    "react/jsx-handler-names": "error",
    "react/jsx-no-constructed-context-values": "error",
    "react/jsx-no-target-blank": "error",
    "react/jsx-no-useless-fragment": "error",
    "react/jsx-pascal-case": "error",
    "react/jsx-props-no-spreading": "error",
    "react/no-array-index-key": "error",
    "react/no-clone-element": "error",
    "react/no-danger": "error",
    "react/no-object-type-as-default-prop": "error",
    "react/no-react-children": "error",
    "react/no-redundant-should-component-update": "error",
    "react/no-set-state": "error",
    "react/no-unescaped-entities": "error",
    "react/no-unknown-property": "error",
    "react/only-export-components": "error",
    "react/prefer-es6-class": "error",
    "react/prefer-function-component": "error",
    "react/require-render-return": "error",
    "react/rules-of-hooks": "error",
    "react/self-closing-comp": "error",
    "react/state-in-constructor": ["error", "never"],
    // The automatic JSX runtime does not need React in scope.
    "react/react-in-jsx-scope": "off",
    // The interface is English-only by design; this rule exists to extract UI text.
    "react/jsx-no-literals": "off",
    // Deny-lists with nothing to deny in this project.
    "react/forbid-component-props": "off",
    "react/forbid-dom-props": "off",
    "react/forbid-elements": "off",
    // Off until their violations are fixed (counts from December 2026):
    "react/button-has-type": "off", // 12, 9 of them in app.tsx
    "react/jsx-max-depth": "off", // 68, needs smaller components
    "react/no-multi-comp": "off", // 5, app.tsx declares six components
    // The react-perf plugin stays off: the React Compiler memoizes inline functions, objects and
    // JSX, so its rules would demand manual memoization that the compiler makes unnecessary.

    "jsx-a11y/anchor-ambiguous-text": "error",
  },
  ignorePatterns: ["dist", "data", "public/data", "coverage"],
  overrides: [
    {
      files: ["src/inventory-search.tsx"],
      rules: {
        "jsx-a11y/aria-props": "error",
        "jsx-a11y/role-has-required-aria-props": "error",
        "jsx-a11y/role-supports-aria-props": "error",
        "jsx-a11y/prefer-tag-over-role": "off",
      },
    },
    {
      // Untyped JavaScript: every imported or parsed value is `any`, so these rules cannot be
      // satisfied until the downloaders are converted to TypeScript.
      files: ["scripts/**/*.mjs"],
      rules: {
        "typescript/no-unsafe-argument": "off",
        "typescript/no-unsafe-assignment": "off",
        "typescript/no-unsafe-call": "off",
        "typescript/no-unsafe-member-access": "off",
        "typescript/no-unsafe-return": "off",
      },
    },
  ],
});
