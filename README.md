# fast-justify

[![version](https://img.shields.io/npm/v/fast-justify?style=flat&colorA=000000&colorB=000000)](https://npmjs.com/package/fast-justify)
[![downloads](https://img.shields.io/npm/dt/fast-justify.svg?style=flat&colorA=000000&colorB=000000)](https://npmjs.com/package/fast-justify)

Fast paragraph justification for the web.

Browsers set one line at a time, so `text-align: justify` leaves some gaps far wider than others. fast-justify chooses every break in a paragraph together with Knuth and Plass's algorithm from TeX, and returns the word and letter spacing for each line.

<a href="https://fast-justify.aidenybai.com"><img src=".github/demo.gif" alt="The demo switches a paragraph from ragged, to text-align: justify, to fast-justify, then narrows the column as fast-justify sets it again" width="480"></a>

**[Try the demo](https://fast-justify.aidenybai.com)**

## How it works

1. `prepare` measures each word once, with a function you pass.
2. `breakLines` chooses every break in the paragraph together, for a width you pass.
3. You render each line with the spacing it returns.

Here, fast-justify sets a paragraph in 17 px Lora at 320 px:

```ts
const text =
  "Browsers set one line at a time, so text-align: justify leaves some gaps far wider than others. fast-justify chooses every break in a paragraph together, as TeX does, and returns the spacing for each line.";
const prepared = prepare(text, measure);

for (const line of breakLines(prepared, 320).lines) {
  console.log(getLineText(prepared, line), line.wordSpacing, line.letterSpacing);
}
```

| Line                                        | Word spacing | Letter spacing |
| ------------------------------------------- | -----------: | -------------: |
| Browsers set one line at a time, so text-   |      0.59 px |        0.07 px |
| align: justify leaves some gaps far wider   |      0.84 px |        0.09 px |
| than others. fast-justify chooses every     |      2.08 px |        0.23 px |
| break in a paragraph together, as TeX does, |     -0.85 px |       -0.23 px |
| and returns the spacing for each line.      |         0 px |           0 px |

A negative value tightens a line that's too wide. The last line doesn't stretch.

## Install

```sh
npm install fast-justify
```

## Usage

```ts
import { breakLines, getLineText, prepare } from "fast-justify";

const context = document.createElement("canvas").getContext("2d");
context.font = "17px Lora";

const prepared = prepare(text, (word) => context.measureText(word).width);

paragraph.replaceChildren(
  ...breakLines(prepared, paragraph.clientWidth).lines.map((line) => {
    const element = document.createElement("span");
    element.textContent = getLineText(prepared, line);
    element.style.cssText = `display: block; white-space: nowrap; word-spacing: ${line.wordSpacing}px; letter-spacing: ${line.letterSpacing}px; margin-left: ${-line.startHang}px`;
    return element;
  }),
);
```

Render the lines in the font you measured. Set `font-variant-ligatures: none` where you measure and where you render, since browsers drop ligatures once letter spacing isn't zero.

fast-justify sets left-to-right text with spaces between words. It doesn't handle bidirectional text or CJK line breaking.

### Drop caps

A floated initial takes room from the lines beside it, so pass `breakLines` one width per line. Prepare the text without the initial, so its width doesn't count in the first word. Hyphenate the first word with its initial, so it breaks where the whole word does:

```ts
import { addHyphenation, breakLines, getLineText, prepare } from "fast-justify";
import { hyphenate } from "fast-justify/english";

const initial = new Intl.Segmenter().segment(text).containing(0).segment;
const rest = text.slice(initial.length);

const prepared = addHyphenation(
  prepare(rest, measure),
  (word, index) => {
    if (index > 0 || /^\s/u.test(rest)) return hyphenate(word);
    const [first, ...others] = hyphenate(initial + word);
    return [first.slice(initial.length), ...others];
  },
  measure,
);
```

Float the initial in an element of its own. Its size can change at a breakpoint:

```css
.initial {
  float: left;
  font-size: 3em;
  line-height: 1;
  margin-right: 0.1em;
  letter-spacing: 0;
}

@media (min-width: 48rem) {
  .initial {
    font-size: 5.7em;
    line-height: 0.8;
  }
}
```

The initial sits inside the first line, so copying the paragraph keeps the first word whole. `letter-spacing: 0` keeps the initial the same width whatever spacing that line gets.

To find each line's width, fill the paragraph with the initial and one empty probe per line. Each probe starts where its line's text would. The last probe sits below the initial, at the start of a full line:

```ts
const capital = document.createElement("span");
capital.className = "initial";
capital.textContent = initial;

const getWidths = () => {
  const probes = Array.from({ length: 8 }, () => document.createElement("span"));
  for (const probe of probes) probe.style.display = "inline-block";
  paragraph.replaceChildren(
    capital,
    ...probes.flatMap((probe) => [probe, document.createElement("br")]),
  );
  const start = probes[probes.length - 1].getBoundingClientRect().left;
  return probes.map(
    (probe) => paragraph.clientWidth - (probe.getBoundingClientRect().left - start),
  );
};

const setParagraph = () => {
  paragraph.replaceChildren(
    ...breakLines(prepared, getWidths()).lines.map((line, index) => {
      const element = document.createElement("span");
      if (index === 0) element.append(capital);
      element.append(getLineText(prepared, line));
      element.style.cssText = `display: block; white-space: nowrap; word-spacing: ${line.wordSpacing}px; letter-spacing: ${line.letterSpacing}px; margin-left: ${-line.startHang}px`;
      return element;
    }),
  );
};

const observer = new ResizeObserver(() => requestAnimationFrame(setParagraph));
observer.observe(paragraph);
observer.observe(capital);
```

The observer sets the paragraph again when the column or the initial changes size, such as at the breakpoint above. It waits for the next frame, so the paragraph's new height doesn't make the observer report a loop. Add probes if your initial spans more than 7 lines.

Float a real element, not `::first-letter`. When each line is its own block, Firefox wraps only the first line around a floated `::first-letter`. Don't use `initial-letter` either. In Chromium it narrows only the lines in the block that holds it, which is the first line when each line is its own block. Firefox doesn't support it. `renderStatic` sets every line at the paragraph's full width, so use `breakLines` in the browser for a paragraph with a drop cap.

### On the server

`renderStatic` sets a paragraph at every width in a range and returns HTML that fits each line with CSS, with no script. Measure the words with a shaping library such as [harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs), which shapes text the way Chromium does:

```ts
import { readFileSync } from "node:fs";
import { Blob, Buffer, Face, Feature, Font, shape } from "harfbuzzjs";
import { prepare } from "fast-justify";
import { renderStatic } from "fast-justify/static";

const face = new Face(new Blob(readFileSync("Lora-Regular.ttf")));
const font = new Font(face);
const noLigatures = ["liga", "clig", "calt", "dlig", "hlig"].map((tag) => new Feature(tag, 0));

const measure = (text: string) => {
  const buffer = new Buffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  shape(font, buffer, noLigatures);
  if (buffer.getGlyphInfos().some((glyph) => glyph.codepoint === 0)) {
    throw new Error(`Lora has no glyph for a letter in "${text}"`);
  }
  let advance = 0;
  for (const position of buffer.getGlyphPositions()) advance += position.xAdvance;
  return (advance * 17) / face.upem;
};

const html = `<p style="font: 17px Lora">${renderStatic(prepare(text, measure), 320, 680)}</p>`;
```

The size in `measure` must match the paragraph's CSS. HarfBuzz reads TrueType and OpenType files, not WOFF2. Prepare a paragraph once for each font and size you show it in.

`renderStatic` turns ligatures off, so `measure` shapes without them. Where the font has no glyph for a letter, HarfBuzz returns glyph 0 and the browser draws that letter from another font, so `measure` throws instead of returning the wrong width.

For a variable font, set each axis your CSS sets. Browsers set `opsz` to the font size in px:

```ts
import { Variation } from "harfbuzzjs";

const bold = new Font(face);
bold.setVariations([new Variation("wght", 700), new Variation("opsz", 17)]);
```

## API

### `prepare`

```ts
const prepared = prepare(text, (word) => context.measureText(word).width);

const styled = prepare(
  [{ text: "Call me " }, { text: "Ishmael", style: "italic" }, { text: "." }],
  (text, style) => {
    context.font = `${style ?? ""} 17px Lora`;
    return context.measureText(text).width;
  },
);
```

`measure` returns the width of a text in px. `prepare` calls it once for each distinct text in each style.

```ts
const withCode = prepare(
  [
    { text: "Run " },
    { kind: "unbreakable", text: "pnpm run build", style: "code", startEdge: 4, endEdge: 4 },
    { text: " before you push." },
  ],
  measure,
);
```

Lines never break inside a run of kind `"unbreakable"`, such as inline code. Single spaces separate its words, and they stretch with the line's word spacing. `startEdge` and `endEdge` add the width of the run's padding and border before and after its text, in px.

### `breakLines`

```ts
const layout = breakLines(prepared, 620, { mode: "strict" });
layout.lines; // the lines, in order

breakLines(prepared, [560, 600, 620]); // one width per line, with the last repeating
```

| Option            | Default      | Description                                                                        |
| ----------------- | ------------ | ---------------------------------------------------------------------------------- |
| `mode`            | `"balanced"` | `"strict"` never stretches spaces past `stretch`                                   |
| `stretch`         | `0.6`        | How far a space may stretch, as a fraction of its width                            |
| `shrink`          | `0.25`       | How far a space may shrink, as a fraction of its width                             |
| `letterSpacing`   | `0.3`        | The largest letter spacing in px                                                   |
| `hangPunctuation` | `1`          | The fraction of trailing punctuation that may hang past the edge                   |
| `hangQuotes`      | `0.3`        | The fraction of an opening quote that may hang past the edge                       |
| `protrusion`      | `1`          | The strength of the margins from `addOpticalMargins`, from 0 to 1                  |
| `lastLineFill`    | `0.33`       | The fraction of the width the last line should fill                                |
| `lineCount`       |              | Set exactly this many lines, or `"ragged"` for as many as `text-align: left` takes |

| Line field      | Description                                                          |
| --------------- | -------------------------------------------------------------------- |
| `wordSpacing`   | CSS `word-spacing` in px                                             |
| `letterSpacing` | CSS `letter-spacing` in px                                           |
| `startHang`     | How far the line hangs past the left edge. Render it at `-startHang` |
| `endHang`       | How far the line hangs past the right edge                           |
| `isHyphenated`  | Whether to draw a hyphen after the line                              |
| `residual`      | The width left over. It's negative when the line overflows           |

### `getLineText`

```ts
const line = breakLines(prepared, 320).lines[0];
getLineText(prepared, line); // "Browsers set one line at a time, so text-"
```

`getLineText` returns the text a line shows. When `breakLines` hyphenates a word, the text ends with the hyphen.

### `addHyphenation`

```ts
import { hyphenate } from "fast-justify/english";

const hyphenated = addHyphenation(prepared, hyphenate, measure);
```

| Entry                   | Patterns         |
| ----------------------- | ---------------- |
| `fast-justify/english`  | TeX's US English |
| `fast-justify/spanish`  | TeX's Spanish    |
| `fast-justify/galician` | TeX's Galician   |

Each entry exports `hyphenate` and `createHyphenator`, which takes `minWordLength`, `minLeft` and `minRight`.

### `addOpticalMargins`

```ts
const withMargins = addOpticalMargins(prepared, (text) => ({
  start: text.startsWith("T") ? 1.5 : 0,
  end: text.endsWith("-") ? 3 : 0,
}));
```

`measure` returns how far the first and last letters of a text may hang past the edges, in px. `addOpticalMargins` calls it on words, word endings and the hyphen. Call it after `addHyphenation`, which throws if the paragraph already has optical margins.

### `addKerning`

```ts
const kerned = addKerning(prepared, measure);
```

`measure` is the callback you passed to `prepare`. `addKerning` measures the kerning across each space in the space's style. Where the style changes at a space, it keeps only the kerning on the side that shares the space's style. Use it when you render each line as one run of text.

### `renderStatic`

```ts
import { renderStatic } from "fast-justify/static";

renderStatic(prepared, 320, 680);

renderStatic(styled, 320, 680, {
  renderRun: (html, style) => (style === "italic" ? `<em>${html}</em>` : html),
});
```

| Option      | Description                                                        |
| ----------- | ------------------------------------------------------------------ |
| `step`      | The distance in px between the widths it solves at. Defaults to 1  |
| `policy`    | The options for `breakLines`                                       |
| `renderRun` | Wraps the escaped text of a run in its markup. Styled runs need it |

Put the HTML inside the paragraph's element, in the font you measured. Below `min`, above `max` and where the paragraph can't fit, the text wraps with `text-align: justify`. Browsers without CSS `@scope` wrap it as plain text. The browser breaks those lines itself, so give an unbreakable run's markup `white-space: nowrap`.

Trailing punctuation hangs past the paragraph's right edge, and opening quotes past its left edge, as `breakLines` sets them by default. To keep them inside, pass `policy: { hangPunctuation: 0, hangQuotes: 0 }`.

The HTML repeats the paragraph's text once for each set of breaks in the range, so it grows with the range. It compresses well: a 380-character paragraph from 240 to 596px has 37 sets, 47 kB of HTML and 4.3 kB gzipped. A larger `step` skips sets that last less than a step: at a `step` of 16, the same paragraph has 19 sets and 25 kB.

### `compileStatic`

```ts
import { compileStatic, getStaticSpacing } from "fast-justify/static";

for (const band of compileStatic(prepared, 320, 680)) {
  band.min; // the band covers widths from min up to max
  band.lines?.[0].properties; // the first line's CSS custom properties
}

getStaticSpacing(prepared); // declare once in a rule that matches every line
```

Use `compileStatic` to write your own HTML. A band's `lines` is `null` where the paragraph can't fit.

### Errors

| Error               | Thrown when                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------- |
| `InvalidInputError` | A width isn't finite, a measurement is negative or an option is out of range. It extends `RangeError` |

## Development

The toolchain needs Node 26.

```sh
pnpm install
pnpm test
pnpm dev
```

`pnpm dev` starts the demo site in `packages/website`. `pnpm test` runs the tests in Node. Run them in Chromium too:

```sh
pnpm --filter fast-justify test:browser
```

Render lines in Chromium and compare them with the widths fast-justify predicts, in 22 pinned fonts or in every Google font on Fontsource:

```sh
pnpm --filter fast-justify conformance
pnpm --filter fast-justify conformance:catalog
```

Run the benchmarks before and after you change the engine:

```sh
pnpm bench
```

## Acknowledgments

fast-justify is a fork of Kit Langton's [Justice](https://github.com/kitlangton/justice) and Cheng Lou's [Pretext](https://github.com/chenglou/pretext). Thank you both.

## License

MIT
