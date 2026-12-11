import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite-plus";

const README_URL = new URL("../../README.md", import.meta.url);
const DESCRIPTION =
  "A small, dependency-free paragraph justification engine for the web. Every line break in a paragraph is chosen together, in the tradition of Knuth\u2013Plass line breaking from TeX.";

const getDocuments = () => {
  const readme = readFileSync(README_URL, "utf8");
  const index = `# fast-justify

> ${DESCRIPTION}

The engine takes measured word widths and returns line breaks with word spacing, letter spacing, and optical-margin allowances. It has no DOM access; measurement and rendering belong to the caller. It runs in the browser, on a server, or at build time.

## Docs

- [Package documentation](/docs.md): install, API, options, hyphenation, optical margins, per-line measures, static compilation, rendering contract

## Optional

- [npm](https://www.npmjs.com/package/fast-justify)
- [Everything in one file](/llms-full.txt)
`;
  return new Map([
    ["/docs.md", readme],
    ["/llms.txt", index],
    ["/llms-full.txt", `${index}\n---\n\n${readme}`],
  ]);
};

const serveDocuments = (): Plugin => ({
  name: "fast-justify:documents",
  configureServer: (server) => {
    server.middlewares.use((request, response, next) => {
      const document = request.url === undefined ? undefined : getDocuments().get(request.url);
      if (document === undefined) return next();
      response.setHeader("Content-Type", "text/plain; charset=utf-8");
      response.end(document);
    });
  },
  generateBundle() {
    for (const [path, source] of getDocuments()) {
      this.emitFile({ type: "asset", fileName: path.slice(1), source });
    }
  },
});

export default defineConfig({
  plugins: [serveDocuments()],
  resolve: {
    alias: [
      {
        find: /^fast-justify$/,
        replacement: fileURLToPath(new URL("../fast-justify/src/index.ts", import.meta.url)),
      },
    ],
  },
  build: {
    target: "es2022",
    rolldownOptions: {
      // https://v8.dev/blog/explicit-compile-hints
      output: { postBanner: "//# allFunctionsCalledOnLoad" },
    },
  },
});
