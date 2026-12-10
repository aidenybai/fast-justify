fast-justify is a paragraph justification engine for the web. `packages/fast-justify` is the library, `packages/fast-justify/tests` holds its tests, and `packages/website` is the demo site. It started as a port of Kit Langton's [Justice](https://github.com/kitlangton/justice).

When you change the line breaker, read Knuth and Plass's "Breaking Paragraphs into Lines" and TeX's `tex.web` for the part you touch. Do not rely on memory or assumptions.

## fast-justify rules

- Keep the engine numerical. It takes measured widths and returns breaks and spacing. It never reads the DOM, loads fonts or bundles a dictionary in the core entry.
- Find the exact optimum. A pruning rule must be admissible: it may skip only candidates that can't win. Prove it with the exhaustive oracle in `tests/solve.test.ts`.
- Never add a default that hides a bad input. Reject a non-finite width, a negative measurement or an out-of-range option with `InvalidInputError`.
- Keep the public API small. Justify every new export.
- Design a new API from its call sites. Write the real calls with real inputs, failure cases included, before the implementation or its types.
- Throw named errors from `src/errors.ts` and let them propagate. Do not wrap them in helpers such as `fail()`.
- Do not add timeouts unless asked.

## Verifying changes

Run `pnpm check`, `pnpm typecheck`, and `pnpm test` before you finish.

Run `pnpm lint:changed` every time before you push, and fix every issue it reports. It lints the lines your branch changes with the rules in `packages/lint-plugin`. Do not disable a rule to pass.

Run `pnpm bench` before and after a change to the engine, and report both results.

## Branch names

Use a short branch name of at most three words, separated by hyphens. Do not use slashes or type prefixes such as `feat/` or `fix/`.

Examples: `prune-candidates`, `fix-final-hyphen`, `cleanup-tests`.

## Commits and PR titles

Use conventional commit messages and PR titles: `type(scope): summary`.

Valid types are `feat`, `fix`, `docs`, `chore`, `refactor`, `perf`, and `test`. Scopes are optional. Use the affected area when helpful, such as `solve`, `prepare`, `static`, `english`, or `website`.

Examples: `feat(solve): support per-line measures`, `fix(prepare): keep NBSP inside words`, `perf(solve): reuse candidate buffers`.

Keep each commit and PR to one concern. Never merge with failing CI, and merge only when asked.

Follow the writing rules below for PR descriptions.

## Writing

Follow these steps for documentation, technical prose, and PR descriptions.

1. Fetch and read [the current writing rules](https://aidenybai.com/blog/write.md).
2. Read the code, docs, and history behind the subject. If they don't answer a question, ask instead of guessing.
3. Pick the content type from the rules. Outline the headings, then draft each section.
4. Check the text against every rule. After you revise, check the revised text again.

Keep the README in the root. Do not add package READMEs or other `.md` files. Document a new option with a one-line comment on its field in the TypeScript interface.

## Style guide

- Keep code clean, elegant, and simple. YAGNI. Build for the inputs that exist, with no speculative options, parsers or guards.
- Remove unused code: exports, parameters, fields, branches, and options nobody passes. A field that is written but never read is unused.
- Don't repeat yourself. Grep `src` for an existing helper before you write one.
- Use TypeScript for all project-authored code.
- Prefer `const`. Use ternaries or early returns instead of reassignment and `else`. Keep `let` in loops, accumulators and hot paths.
- Do not box a value to avoid `let`. Write `let end = 0`, not `const end = { value: 0 }`, even when a closure captures it.
- Use arrow functions and kebab-case file names.
- Avoid `any`. Use `unknown` for input that isn't parsed yet.
- Avoid `as` unless necessary. Narrow with a discriminant, `in`, `typeof`, `instanceof`, or a type guard that verifies its claim. Prefer `satisfies` or a generic argument to a cast. Do not use `!`.
- Never use star imports or alias imports, such as `import { resolve as pathResolve }`.
- Omit file extensions in relative imports: `./solve`, not `./solve.js`. Use `import type` for type-only imports.
- Use pnpm for project scripts.
- Use TypeScript interfaces over types. Keep them at module scope. Use `type` only for unions, tuples and function signatures. Make an inline object type an interface when it appears twice or in an exported signature.
- Model variants as a discriminated union with a `kind` field, not as optional fields whose presence depends on the kind. Shape types so an illegal state can't be built.
- Keep independent options independent. Take an options object with one named field per option, not a trailing positional boolean or one function per combination.
- Rely on type inference. Add annotations only for exports.
- Do not extract single-use helpers or variables. Inline them at the call site unless the helper is reused, hides a complex boundary, or has a name that clarifies the caller.
- Avoid `try`/`catch` where possible. Remove a `catch` that only rethrows.
- Use descriptive names. Avoid one or two character names, including loop indices and callback parameters.
  - In `.map()`, use `innerX` instead of `x`.
  - Use `isMoved` instead of `moved`. Start booleans with `is`, `has`, `should` or `did`.
  - Use `get`, `set`, and `use` prefixes. Start every function name with a verb.
  - Name an unused parameter `_value` or `_index`, not `_`.
- Use dot notation instead of destructuring, so `obj.a` keeps its context. Destructuring a tuple that a call returns, and `for (const [key, value] of map)`, are fine. Never destructure parameters.

## Structure

- Group code by feature, such as `src/solve.ts` and `src/static.ts`, not by layer.
- Prefer fewer folders. Split a large file into files next to it.
- Keep shared logic in one module. Keep a decision such as option defaults in one table, so a change touches one place.
- Give each module one decision to hide, such as the line cost model or the static band format. A change to that decision should change no caller outside the module.
- Do not add files that only forward, barrels, or wrappers that only pass a call through. `src/index.ts` is the one public entry.
- Do not keep mutable state at module level, such as counters. Pass state explicitly.
- Store each fact once and derive every other value, instead of keeping two copies in sync.
- Put decisions in pure functions that take values and return a value. Keep I/O, such as DOM reads and console output, in the caller.
- Validate input where it enters: `prepare`, `solve`, `compileStatic` and the measure callbacks. Trust the types inside, and delete guards that can't fire.
- Fix the root cause. Do not hide a bad state with a guard, clamp, retry or swallowed error where it surfaced. Find what produced it, and fix every place with the same fault.
- Use a `Map` for a table keyed by strings from input. A plain object finds `constructor`, `toString` and `__proto__` on `Object.prototype`.
- Remove `export` from a name used only in its own file, unless an exported signature mentions it. The build emits declarations and fails with TS4023.
- Keep the library safe for every runtime. `src` has no `node:` imports and no DOM access.

## Refactors

A refactor changes no output. It keeps these exactly as they are:

- String literals, messages, regexes and numbers
- The order of floating-point operations, since a reordered sum changes the chosen breaks
- Evaluation order, iteration order and the error class thrown
- The order and number of calls to a measure callback
- Calls made only for a side effect, such as a call that throws on bad input

## Simplifying

A simplification is a refactor that removes concepts, state, indirection or work. Measure it by those, not by lines.

- Keep every feature, public API and error class. Ask before you remove a feature.
- Skip cosmetic rewrites, and edits that move complexity into a neighboring file. A pass that changes nothing is a valid result.
- Ask how you would delete half of the code and keep the same behavior.
- On a repeat pass, read the current files and their callers again, not only the last diff. A fix can expose new redundancy.
- Run the affected tests and `pnpm typecheck` after each batch of edits. Report what you couldn't verify.

## Audits

- Pin a commit before you audit. Cite each finding by file and line at that commit.
- Try to disprove each finding first. A guard, a test or a comment can show that the code is intentional.
- Rank a spot higher when several independent passes report it.
- Group the findings that survive into small refactors, one concern each.

## Comments

Aim for zero comments. Delete a comment unless it is one of these:

- A tool directive, such as `eslint-disable` or a shebang
- `// HACK: reason` on a hack, such as a `setTimeout`
- One-line JSDoc on what the package entries export, except on fields whose name already says it
- One line on a quirk of TeX, Chromium, WebKit, Firefox, V8, Node or Bun that the code copies and a reader would otherwise "fix"
- `// Deviation from TeX: …` where fast-justify departs from TeX on purpose
- An issue or spec link for a constraint the code can't express
- A license or generated-file notice

Delete everything else, including:

- What a function, field, constant or branch is or returns
- Banners, step narration, commented-out code, and TODOs without an issue link
- Paragraphs that justify a workaround

If a workaround needs a paragraph to justify it, fix the code. If a comment explains a vague name, rename the symbol. Before you commit, check each added `//` line in the diff against this list.

## Performance

- Redesign the data instead of adding a cache: flat typed arrays indexed by word, break and state, and prefix sums instead of repeated sums.
- Do not add caches. A measure callback runs once per distinct text by design; keep that in `prepare`, not in the solver.
- Treat `solve`, `fitLine` and the static compiler's sampling loop as hot. On a path that runs per candidate break or per state:
  - Add no allocation, closure, spread, `slice`, iterator or wrapper object.
  - Keep `for` loops. Do not turn them into `.map`, `.filter`, `.reduce` or `for...of`.
  - Keep monomorphic calls monomorphic. Reuse one scratch object per solve instead of returning a new one per candidate.
  - Keep closures that capture locals out of throw sites. V8 allocates the captured locals on every call, even when nothing throws.
- Allocate an array at its final size when you know it.
- Judge a perf change by `pnpm bench` across every corpus and width, in Node and in the browser, not by one paragraph.
- Run the baseline against itself first to learn the noise.

## Testing

- Avoid mocks. Use `globalThis` only when nothing else works.
- Test behavior, not implementation. Do not copy logic into tests.
- Make tests deterministic. Seed random inputs with `createRandom` from `tests/fixtures/measure.ts`.
- Check the solver against the exhaustive oracle on small paragraphs, where every partition can be enumerated.
- A bug fix comes with a test that fails without it.
- Never weaken a test to make it pass. Fix the cause. A refactor never changes an assertion, expected value, title or input.
- Keep each `it` under about 1.5 s on an idle machine. Split slow cases into separate `it`s instead of adding timeouts.

## Website

- Build `packages/website` with plain DOM code. It imports the library source directly, so it needs no build of the package.
- Measure each paragraph once, in one batched DOM read, and position words with the widths the engine returns.
