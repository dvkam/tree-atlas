import { defineConfig } from "oxlint";

export default defineConfig({
  // Replaces the --type-aware flag, so editors run the same rules. Oxlint uses the tsrs backend.
  options: { typeAware: true },
  plugins: ["typescript", "react", "jsx-a11y", "import", "vitest"],
  categories: {
    correctness: "error",
    suspicious: "error",
  },
  rules: {
    "import/no-unassigned-import": ["error", { allow: ["**/*.css"] }],
    "typescript/consistent-return": "off",
    "typescript/no-explicit-any": "error",
    "typescript/no-non-null-assertion": "error",
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "typescript/switch-exhaustiveness-check": "error",
    "react/rules-of-hooks": "error",
    "react/exhaustive-deps": "error",
    "react/react-in-jsx-scope": "off",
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
  ],
});
