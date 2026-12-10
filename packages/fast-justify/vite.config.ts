import { defineConfig } from "vite-plus";
import type { PackUserConfig } from "vite-plus/pack";
import { playwright } from "vite-plus/test/browser-playwright";

const licenseBanner = `/**
 * @license fast-justify
 *
 * Copyright (c) Aiden Bai
 * Copyright (c) Kit Langton
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */`;

const TESTS = ["tests/**/*.test.ts"];

const getChromium = () => ({
  enabled: true,
  headless: true,
  provider: playwright(),
  instances: [{ browser: "chromium" as const }],
});

export default defineConfig({
  pack: {
    banner: {
      // https://v8.dev/blog/explicit-compile-hints
      js: `${licenseBanner}\n//# allFunctionsCalledOnLoad`,
      dts: licenseBanner,
    },
    clean: true,
    dts: true,
    entry: {
      index: "./src/index.ts",
      static: "./src/static.ts",
      english: "./src/english.ts",
      spanish: "./src/spanish.ts",
      galician: "./src/galician.ts",
    },
    format: "esm",
    hash: false,
    minify: true,
    outDir: "./dist",
    platform: "neutral",
    target: "es2022",
    treeshake: true,
  } satisfies PackUserConfig,
  test: {
    projects: [
      { extends: true, test: { name: "node", include: TESTS } },
      { extends: true, test: { name: "chromium", include: TESTS, browser: getChromium() } },
      {
        extends: true,
        test: {
          name: "conformance",
          include: ["conformance/**/*.test.ts"],
          provide: { conformanceFonts: process.env.CONFORMANCE_FONTS ?? "pinned" },
          browser: getChromium(),
        },
      },
    ],
  },
});
