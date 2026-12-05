// @ts-check
import tsPlugin from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import importPlugin from "eslint-plugin-import";
import prettierConfig from "eslint-config-prettier";

export default [
  {
    ignores: [
      "**/dist/**",
      "**/build/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "**/coverage/**",
      "apps/sql-engine/**",
      "**/*.min.js"
    ]
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true }
      }
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      import: importPlugin
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/consistent-type-imports": "error",
      "import/no-cycle": "error",
      "import/order": [
        "warn",
        {
          groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true }
        }
      ],
      "no-console": ["warn", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "always"],
      "no-restricted-syntax": [
        "error",
        {
          // Security guardrail: catches accidental string-concatenated SQL in TS code
          // (real query building must go through the sql-engine / adapter layer).
          // esquery attribute regexes don't support inline flags, so both cases
          // are spelled out explicitly rather than using (?i).
          selector:
            "TemplateLiteral[expressions.length>0] > TemplateElement[value.raw=/(select|SELECT|Select|insert|INSERT|Insert|update|UPDATE|Update|delete|DELETE|Delete|drop|DROP|Drop)\\s/]",
          message:
            "Do not build SQL via template-literal string concatenation. Use the sql-engine / query-builder layer so all queries pass validation."
        }
      ]
    }
  },
  prettierConfig
];
