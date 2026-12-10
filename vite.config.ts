import { defineConfig } from "vite-plus";

const ID_LENGTH_OPTIONS = {
  exceptions: ["id", "it", "px"],
  min: 3,
  properties: "never",
};

export default defineConfig({
  staged: {
    "*.{js,ts,tsx}": "vp check --fix",
  },
  fmt: {
    semi: true,
    singleQuote: false,
  },
  lint: {
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import"],
    jsPlugins: ["@fast-justify/lint-plugin"],
    rules: {
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "no-var": "error",
      eqeqeq: "warn",
      "no-console": "off",
    },
    overrides: [
      {
        files: ["**/*.{ts,tsx}"],
        rules: {
          "id-length": ["warn", ID_LENGTH_OPTIONS],
          "no-else-return": "error",
          "no-empty": "warn",
          "no-implicit-coercion": "error",
          "no-lonely-if": "error",
          "no-param-reassign": "warn",
          "no-shadow": "warn",
          "object-shorthand": "error",
          "prefer-const": "warn",
          "prefer-template": "warn",
          "import/extensions": [
            "warn",
            "never",
            { css: "always", json: "always", txt: "always", woff2: "always" },
          ],
          "import/no-cycle": "warn",
          "import/no-default-export": "warn",
          "import/no-namespace": "error",
          "oxc/no-accumulating-spread": "warn",
          "typescript/consistent-generic-constructors": "warn",
          "typescript/consistent-type-assertions": ["warn", { assertionStyle: "never" }],
          "typescript/consistent-type-definitions": ["error", "interface"],
          "typescript/consistent-type-imports": ["warn", { disallowTypeAnnotations: false }],
          "typescript/no-explicit-any": "error",
          "typescript/no-import-type-side-effects": "warn",
          "typescript/no-inferrable-types": "error",
          "typescript/no-non-null-assertion": "warn",
          "unicorn/catch-error-name": "warn",
          "unicorn/filename-case": ["error", { case: "kebabCase" }],
          "unicorn/no-array-for-each": "warn",
          "unicorn/prefer-ternary": "warn",
          "fast-justify/boolean-prefix": "warn",
          "fast-justify/no-abbreviations": "warn",
          "fast-justify/no-alias-imports": "warn",
          "fast-justify/no-boxed-let": "error",
          "fast-justify/no-comments": "warn",
          "fast-justify/no-destructuring": "warn",
          "fast-justify/no-forwarding-modules": "warn",
          "fast-justify/no-identifier-aliases": "error",
          "fast-justify/no-inline-exported-types": "warn",
          "fast-justify/no-nested-types": "warn",
          "fast-justify/no-passthrough-functions": "error",
          "fast-justify/no-single-use-variables": "error",
          "fast-justify/no-throw-helpers": "warn",
          "fast-justify/no-timeouts": "warn",
          "fast-justify/no-unpassed-parameters": "warn",
          "fast-justify/prefer-arrow-functions": "error",
        },
      },
      {
        files: ["packages/*/src/**/*.{ts,tsx}"],
        rules: {
          "fast-justify/no-caches": "warn",
          "fast-justify/no-module-state": "warn",
        },
      },
      {
        files: ["packages/fast-justify/src/**/*.ts"],
        rules: {
          "fast-justify/no-char-splits": "warn",
          "fast-justify/no-inline-intl": "warn",
          "fast-justify/no-joined-keys": "warn",
          "fast-justify/no-json-clones": "warn",
          "fast-justify/no-loop-finds": "warn",
          "fast-justify/no-loop-regexps": "warn",
          "fast-justify/no-loop-spreads": "warn",
          "fast-justify/no-map-filter-passes": "warn",
          "fast-justify/no-property-deletes": "warn",
          "fast-justify/no-queue-shifts": "warn",
          "fast-justify/no-reduce-spreads": "warn",
          "fast-justify/no-sort-for-extremes": "warn",
          "fast-justify/no-throw-closures": "warn",
          "fast-justify/prefer-bitsets": "warn",
          "fast-justify/prefer-typed-arrays": "warn",
        },
      },
      {
        files: ["packages/*/{scripts,src}/**/*.{ts,tsx}"],
        rules: { "fast-justify/no-unnamed-errors": "error" },
      },
      {
        files: ["packages/website/**/*.ts"],
        rules: {
          "id-length": [
            "warn",
            { ...ID_LENGTH_OPTIONS, exceptions: [...ID_LENGTH_OPTIONS.exceptions, "x", "y"] },
          ],
        },
      },
      {
        files: ["packages/*/tests/**/*.test.ts"],
        rules: {
          "fast-justify/no-mocks": "warn",
          "fast-justify/no-nondeterministic-tests": "warn",
        },
      },
      {
        files: ["packages/fast-justify/src/index.ts"],
        rules: { "fast-justify/no-forwarding-modules": "off" },
      },
      {
        files: ["**/vite.config.ts", "packages/lint-plugin/src/index.ts"],
        rules: { "import/no-default-export": "off" },
      },
    ],
    ignorePatterns: ["node_modules", "dist", "coverage", "pnpm-lock.yaml"],
  },
});
