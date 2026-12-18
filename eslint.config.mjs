import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Hooks must run unconditionally on every render; a hook after an early
  // `return` crashes once the early-return branch stops being taken.
  {
    rules: {
      "react-hooks/rules-of-hooks": "error",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Gitignored local worktrees (each with its own node_modules):
    ".claude/**",
  ]),
]);

export default eslintConfig;
