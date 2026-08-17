import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  {
    rules: {
      "react/no-unescaped-entities": "off",
      "@next/next/no-img-element": "off",
      "react/jsx-key": "warn",
      // This codebase intentionally starts async data loading from effects.
      // Keep the Next 16 migration behaviour-compatible; migrate individual
      // screens to framework data fetching incrementally instead of blocking
      // production on a newly introduced advisory rule.
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/designs/**",
  ]),
]);
