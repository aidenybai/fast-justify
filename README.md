# fast-justify

A paragraph justification engine for the web, with no dependencies. It chooses every line break in a paragraph together, in the tradition of Knuth and Plass's line breaking from TeX, instead of filling one line at a time as browsers do.

```sh
npm install fast-justify
```

fast-justify is a port of Kit Langton's [Justice](https://github.com/kitlangton/justice), with the same layouts.

## Compose a paragraph

```ts
import { getLineText, prepare, solve } from "fast-justify";

const prepared = prepare(text, measureTextWidth);
const layout = solve(prepared, 620);

for (const line of layout.lines) {
  getLineText(prepared, line);
  line.wordSpacing; // CSS word-spacing delta in px
  line.tracking; // CSS letter-spacing in px
  line.opening; // render the line at -line.opening
}
```

`prepare` measures each word once and keeps prefix sums of the widths. Supply widths in pixels for the exact font and shaping you render with. Reuse the result across widths and options.

`solve` returns the lines, the layout's cost, and how many candidate lines it scored. Each line has its word range, spacing, optical allowances, cost and `residual`. A positive residual means the line is underfull, and a negative one means it's overfull.

The engine finds the minimum-cost layout with a dynamic program over word boundaries. It scores each line by the cube of its stretch or shrink, keeps four fitness classes per break (tight, decent, loose, very loose), and adds `adjacentPenalty` when neighboring lines jump more than one class.

## Styled runs

```ts
const prepared = prepare(
  [{ text: "Run " }, { text: "bun run check", style: "code" }, { text: " before you push." }],
  (text, style) => measureTextWidth(text, style === "code" ? mono : sans),
);
```

Pass runs instead of a string to mix fonts, links or inline code in one paragraph. The joined text of the runs is the paragraph. ASCII whitespace may break, and a word may span runs, so "`code`," is one word. `prepare` measures each piece of a word in its own run's style, once per style and text. Interword spaces take the style of the paragraph's first space. Use a non-breaking space where a run must not wrap.

`prepared.starts[index]` is the UTF-16 offset of word `index` in the joined text, so a renderer can map breaks back onto its markup. A line covers `starts[line.start] + (line.startOffset ?? 0)` to `starts[line.end - 1] + (line.endOffset ?? words[line.end - 1].length)`.

## Line count

```ts
solve(prepared, 620, { lines: "ragged" }); // as many lines as text-align: left
solve(prepared, 620, { lines: 6 }); // exactly six
```

Fitting a whole paragraph can set it in fewer lines than the browser would, which moves everything after it. `lines` asks for the best layout with exactly that many lines, like TeX's `\looseness`. `"ragged"` counts the lines of a greedy setting at natural spacing.

If the paragraph can't fill the count, because it has fewer break opportunities, `solve` returns the unconstrained optimum. Check `layout.lines.length`. A count below the natural one sets lines overfull, with negative residuals.

## Per-line measures

```ts
solve(prepared, [620 - 32, 620]); // a first-line indent of 32px
solve(prepared, [620 - 96, 620 - 96, 620]); // a drop cap two lines tall
```

A `Measure` is one width or one width per line. The last entry repeats for the remaining lines, as in TeX's `\parshape`. The solver keeps the line index in its search state, so it still fits the paragraph as a whole. Each `line.width` is the measure the line was fitted to. Offset the narrow lines in your renderer.

## Hyphenation

```ts
import { addHyphenation, prepare, solve } from "fast-justify";
import { hyphenate } from "fast-justify/english";

const prepared = addHyphenation(prepare(text, measureTextWidth), hyphenate, measureTextWidth);
const layout = solve(prepared, 620);
```

`addHyphenation` takes a `hyphenate(word, index)` callback that returns nonempty parts that join back to the word, or `[word]` to keep it whole. Breaks must fall on grapheme boundaries, and words with a non-breaking space never break. The measure callback gets `(fragment, wordIndex)` and measures each fragment as one shaped string, with its hyphen.

Whole-word and hyphenated breaks compete in the same search. These options price the hyphens:

- `hyphenPenalty`: 50 for each hyphenated line.
- `consecutiveHyphenPenalty`: 200 for two hyphenated lines in a row.
- `finalHyphenPenalty`: 200 for a hyphen on the line before the last.
- `explicitHyphenPenalty`: 20 for a break after a hyphen the source already has, as in "well-known". These lines report an `endOffset` but no `isHyphenated`.

A hyphenated line keeps source word indices. `line.startOffset` and `line.endOffset` are UTF-16 offsets inside its first and last word, and `line.isHyphenated` asks for a visible trailing `-`. `getLineText` returns the display text. To rebuild the source, drop the generated hyphen and join to the next line without a space. Keep generated hyphens out of screen reader and clipboard text.

### English

```ts
import { createHyphenator, hyphenate } from "fast-justify/english";

addHyphenation(prepared, hyphenate, measureTextWidth);
addHyphenation(
  prepared,
  createHyphenator({ minWordLength: 8, minLeft: 3, minRight: 3 }),
  measureTextWidth,
);
```

`fast-justify/english` is a separate entry that the core never imports. It runs Liang's algorithm with TeX's American English patterns and exception list, `hyph-en-us` from hyph-utf8 by Gerard D.C. Kuiken. The entry keeps the patterns' copyright notice.

`hyphenate` uses TeX's limits: words of 5 letters or more, 2 letters before a break and 3 after. Punctuation stays on the first and last fragments. Each letter run between source hyphens or apostrophes is hyphenated on its own. Words with digits, symbols, inner capitals or letters outside ASCII stay whole, which keeps code, acronyms and URLs intact.

## Options

```ts
solve(prepared, 620, {
  mode: "balanced",
  stretch: 0.6,
  shrink: 0.25,
  tracking: 0.3,
  compressionPenalty: 2,
  emergencyStretch: 0.15,
  hanging: 1,
  opening: 0.3,
  protrusion: 1,
  adjacentPenalty: 100,
  lastLine: 0.33,
  ending: "fit",
  widowPenalty: 300,
});
```

These are the defaults, exported as `defaultOptions`. Each field has a one-line description in the `Options` type.

Balanced mode first fits with the stretch limit, then tries again with emergency credit if no layout fits. The credit is at most `width * emergencyStretch`, and at most one measured space per gap. It changes which breaks win, not how far spacing may go. Strict mode keeps the stretch and shrink limits hard. In both modes, shrink and tracking stay bounded, and a last line that fits stays ragged.

`solve` throws `InvalidInputError`, a `RangeError`, for a measure that isn't positive and finite, or for an option out of range.

## Optical margins

Trailing punctuation hangs past the right margin by its measured width, scaled by `hanging`. An opening quote hangs past the left margin by `opening` of its width.

```ts
import { addOpticalMargins } from "fast-justify";

const optical = addOpticalMargins(prepared, (text, wordIndex) => measureInkEdges(text, wordIndex));
const layout = solve(optical, 620);
```

For glyph-specific margins, `addOpticalMargins` takes a callback that returns `{ start, end }` in pixels for the face you render with. It runs on whole words, on word endings after each break, and on the generated hyphen. Call it after `addHyphenation`. The `start` value replaces the quote allowance, and the larger of `end` and the punctuation allowance wins. Set `protrusion: 0` to turn off the supplied margins and keep punctuation hanging.

## Kerning across spaces

```ts
import { addKerning } from "fast-justify";

const kerned = addKerning(prepared, (text, wordIndex) => measureTextWidth(text));
```

Many fonts kern a letter against the space next to it. In Work Sans, "T A" is 1.2px narrower than its three glyphs, so a line of 13 words can render 6px narrower than the sum of its words. `addKerning` measures each gap as the last letter, a space and the first letter, and `solve` adds the difference to each line's width. Call it when you render each line as one run of text. Skip it when you position each word on its own, since the browser then kerns nothing across the gap.

## Build-time compilation

```ts
import { compileStatic, getStaticSpacing } from "fast-justify/static";

const bands = compileStatic(prepared, 320, 960);
const spacing = getStaticSpacing(prepared);
```

`compileStatic` solves the paragraph at every pixel from `min` to `max`, or every `step` pixels, and merges neighboring widths with the same breaks into bands `{ min, max, lines }`. A band covers widths from `min` up to, but not including, `max`. Inside a band, each line's `properties` express the spacing as CSS `calc()` against the container width, so the page needs no script:

1. Emit one container query per band.
2. Render each band's lines as words and gaps that carry the line's `properties`.
3. Declare `getStaticSpacing(prepared)` once on the paragraph.
4. Bind `--j-t` to `letter-spacing`, `--j-gap` to the width of a gap, and `--j-left` to the first word's offset.

A band whose `lines` is `null` doesn't fit at that width. Keep native wrapping there. Widths between samples aren't promised the same optimum as their neighbors. Measure with the fonts the page loads, since a late font swap invalidates the plan.

## Rendering

fast-justify doesn't measure text or touch the DOM. Render each line separately with wrapping off, and apply its `wordSpacing`, `tracking` and `-opening` offset. The engine assumes letter spacing applies once per grapheme, spaces included. Non-breaking spaces stay inside a word and get no word spacing.

Measure and render with the same kerning and ligature settings. Browsers turn off ligatures when `letter-spacing` isn't zero, so a word measured with its "fi" ligature renders wider on a tracked line. Set `font-variant-ligatures: none` where you measure and where you render.

Pass each paragraph, and each segment between hard breaks, separately. fast-justify supports horizontal left-to-right text with spaces between words. It doesn't parse markup or handle bidirectional or CJK line breaking. It runs anywhere with ECMAScript 2022 and `Intl.Segmenter`, including servers and build steps, when you supply the measurements and the width.

## Development

```sh
pnpm install
pnpm dev # the website, which imports the library source
pnpm test
pnpm bench # Node benchmarks
pnpm --filter fast-justify bench:browser # Chromium benchmarks with Vitest browser mode
pnpm --filter fast-justify conformance # rendered line widths in Chromium, across 22 Google Fonts
pnpm --filter fast-justify conformance:catalog # the same across every Google Font, from Fontsource
pnpm check
pnpm typecheck
```

`packages/fast-justify/src/solve.ts` is the line breaker, `static.ts` is the band compiler, and `english.ts` is the English hyphenator. The conformance suite measures each paragraph in a real font, solves it, renders every line as one run of text with its spacing, and checks that the browser's width matches the engine's within 0.25px. `bench/compare.bench.ts` times fast-justify against Justice, tex-linebreak and tex-linebreak2 on the same corpora.

`pnpm --filter fast-justify patterns` regenerates `english-patterns.ts` from hyph-utf8, and `pnpm --filter fast-justify corpora` regenerates the benchmark corpora from Project Gutenberg.

## License

MIT. The English hyphenation patterns keep their own notice.
