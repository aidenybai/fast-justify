# fast-justify

Justify paragraphs on the web the way TeX does.

Browsers fill one line at a time, so `text-align: justify` stretches some gaps far more than others. fast-justify chooses every break in a paragraph together, with Knuth and Plass's algorithm from TeX, and returns the spacing for each line. It has no dependencies and doesn't touch the DOM.

## Install

```sh
npm install fast-justify
```

## Usage

```ts
import { breakLines, getLineText, prepare } from "fast-justify";

const prepared = prepare(text, (word) => context.measureText(word).width);
const layout = breakLines(prepared, 620);

for (const line of layout.lines) {
  getLineText(prepared, line); // the text of the line
  line.wordSpacing; // CSS word-spacing in px
  line.letterSpacing; // CSS letter-spacing in px
  line.startHang; // move the line left by this many px
}
```

Render each line on its own with `white-space: nowrap`. Measure with the font, kerning and ligatures you render with. Browsers turn off ligatures when `letter-spacing` isn't zero, so set `font-variant-ligatures: none` where you measure and where you render.

## API

### `prepare`

```ts
prepare(text, measure);
prepare(
  [{ text: "Run " }, { text: "pnpm check", style: "code" }, { text: " first." }],
  (text, style) => measureText(text, style === "code" ? mono : sans),
);
```

`prepare` measures each distinct word once. Reuse the result across widths and options.

- Words break at ASCII whitespace. A word may span runs, so "`code`," is one word.
- Each piece of a word is measured in its run's style, and each gap in the style of the run that holds its space. `prepared.spaceDeltas` holds how much wider each gap is than `prepared.space`, in prefix sums. Word spacing adds the same pixels to every gap, as CSS `word-spacing` does.
- `prepared.starts[index]` is the UTF-16 offset of word `index` in the joined text.
- A non-breaking space keeps its word whole. U+00A0 stretches with word spacing, as in browsers. U+2007 and U+202F don't.

### `breakLines`

```ts
breakLines(prepared, 620);
breakLines(prepared, [620 - 32, 620]); // indent the first line by 32 px
breakLines(prepared, 620, { lineCount: "ragged" }); // as many lines as text-align: left
```

Pass one width, or one width per line. The last width repeats. `breakLines` returns `{ lines, demerits, candidates }`, where `demerits` is TeX's cost of the layout and `candidates` counts the lines it scored.

| Line field                 | Description                                                           |
| -------------------------- | --------------------------------------------------------------------- |
| `start`, `end`             | The range of words on the line                                        |
| `startOffset`, `endOffset` | UTF-16 offsets in the first and last word, when the line breaks there |
| `isHyphenated`             | Whether to render a hyphen after the line                             |
| `wordSpacing`              | CSS `word-spacing` in px                                              |
| `letterSpacing`            | CSS `letter-spacing` in px                                            |
| `startHang`, `endHang`     | How far the line hangs past the left and right margins                |
| `width`                    | The width the line was fitted to                                      |
| `residual`                 | Width left over. Positive when underfull, negative when overfull      |
| `isRelaxed`                | Whether the line stretched past `stretch`                             |
| `fitness`                  | 0 tight, 1 decent, 2 loose, 3 very loose                              |

| Option            | Default      | Description                                                                |
| ----------------- | ------------ | -------------------------------------------------------------------------- |
| `mode`            | `"balanced"` | `"strict"` keeps `stretch` hard. `"balanced"` relaxes it when nothing fits |
| `stretch`         | `0.6`        | How far word spacing may stretch, as a fraction of a space                 |
| `shrink`          | `0.25`       | How far word spacing may shrink, as a fraction of a space, at most 1       |
| `letterSpacing`   | `0.3`        | The largest letter spacing in px                                           |
| `hangPunctuation` | `1`          | The fraction of trailing punctuation that hangs past the right margin      |
| `hangQuotes`      | `0.3`        | The fraction of an opening quote that hangs past the left margin           |
| `protrusion`      | `1`          | The strength of the margins from `addOpticalMargins`, from 0 to 1          |
| `lastLineFill`    | `0.33`       | The fraction of the width the last line should fill                        |
| `lineCount`       |              | Set exactly this many lines, or `"ragged"` for as many as a ragged setting |

When no layout fits, balanced mode tries again with extra stretch of at most 15% of the width and one space per gap. It sets a line past the margin only when every layout has to. If the paragraph has too few breaks for `lineCount`, `breakLines` ignores it.

Letter spacing applies as in Chromium: once per grapheme, spaces included, but not to soft hyphens, zero-width characters or cursive scripts such as Arabic.

### `addHyphenation`

```ts
import { addHyphenation } from "fast-justify";
import { hyphenate } from "fast-justify/english";

const hyphenated = addHyphenation(prepared, hyphenate, measure);
```

The callback returns nonempty parts that join back to the word, or `[word]` to keep it whole. Breaks must fall between graphemes. `measure(fragment, wordIndex)` measures each fragment with its hyphen.

Words also break after their own hyphens, as in "well-known". A word with soft hyphens (U+00AD) breaks only at those, as with CSS `hyphens: manual`. Each hyphenated line adds TeX's demerits:

| Break                             | Demerits |
| --------------------------------- | -------: |
| After a generated hyphen          |       50 |
| After a hyphen in the source      |       20 |
| After a hyphen, below another one |     +200 |
| The last line, below a hyphen     |      200 |

`fast-justify/english` uses TeX's American English patterns. `createHyphenator({ minWordLength, minLeft, minRight })` changes its limits, which default to TeX's 5, 2 and 3. It leaves words with digits, symbols, inner capitals or letters outside ASCII whole. Keep generated hyphens out of screen reader and clipboard text.

### `addOpticalMargins`

```ts
const optical = addOpticalMargins(hyphenated, (text, wordIndex) => measureInk(text));
```

The callback returns `{ start, end }`, how far the ink of `text` may hang past each margin in px. It also runs on word endings after breaks and on the hyphen, so call it after `addHyphenation`. Each edge hangs by the larger of its margin and its quote or punctuation allowance.

### `addKerning`

```ts
const kerned = addKerning(prepared, (text, wordIndex) => measure(text));
```

Some fonts kern a letter against the space next to it. In Work Sans, "T A" is 1.2&nbsp;px narrower than its three glyphs. `addKerning` measures each gap with the letters around it. Use it when you render each line as one run of text, not when you position each word.

### `compileStatic`

```ts
import { compileStatic, getStaticSpacing } from "fast-justify/static";

const bands = compileStatic(prepared, 320, 960);
```

`compileStatic` solves the paragraph at every pixel from 320 to 960 and merges widths with the same breaks into bands `{ min, max, lines }`. Each line's `properties` set its spacing with CSS `calc()`, so the page needs no script:

1. Emit one container query per band, from `min` up to `max`.
2. Render each band's lines as words and gaps that carry the line's `properties`.
3. Declare `getStaticSpacing(prepared)` once on the paragraph.
4. Bind `--j-t` to `letter-spacing`, `--j-gap` to the width of a gap and `--j-left` to the first word's offset.

Widen a gap in another style by its difference in `prepared.spaceDeltas`. A band with `lines: null` doesn't fit. Keep native wrapping there.

### Errors

Every function throws `InvalidInputError`, a `RangeError`, when:

- A width isn't positive and finite.
- A measurement or option is negative or not finite, or an option is unknown.
- A hyphenation doesn't join back to its word, or splits a grapheme.
- The measurements are too large to score.

## Limits

fast-justify sets horizontal, left-to-right text with spaces between words. It doesn't parse markup or handle bidirectional text or CJK line breaking. Pass each paragraph separately. It runs anywhere with ECMAScript 2022 and `Intl.Segmenter`.

## Development

```sh
pnpm install
pnpm dev # the website
pnpm test
pnpm bench
pnpm --filter fast-justify conformance # rendered widths in Chromium, in 22 fonts and 26 languages
```

## Acknowledgments

fast-justify is a fork of Kit Langton's [Justice](https://github.com/kitlangton/justice) and Cheng Lou's [Pretext](https://github.com/chenglou/pretext). Thank you both.

## License

MIT. The English hyphenation patterns keep their own notice.
