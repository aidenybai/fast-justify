# fast-justify

[![version](https://img.shields.io/npm/v/fast-justify?style=flat&colorA=000000&colorB=000000)](https://npmjs.com/package/fast-justify)
[![downloads](https://img.shields.io/npm/dt/fast-justify.svg?style=flat&colorA=000000&colorB=000000)](https://npmjs.com/package/fast-justify)

Fast paragraph justification for the web.

Browsers set one line at a time, so `text-align: justify` leaves some gaps far wider than others. fast-justify chooses every break in a paragraph together, as TeX does, and returns the spacing for each line.

<a href="https://fast-justify.aidenybai.com"><img src=".github/demo.gif" alt="The demo switches a paragraph from ragged, to text-align: justify, to fast-justify, then narrows the column as fast-justify sets it again" width="480"></a>

**[Try the demo](https://fast-justify.aidenybai.com)**

## Install

```sh
npm install fast-justify
```

## Usage

```ts
import { breakLines, getLineText, prepare } from "fast-justify";

const prepared = prepare(text, (word) => context.measureText(word).width);

for (const line of breakLines(prepared, 620).lines) {
  getLineText(prepared, line);
  line.wordSpacing; // CSS word-spacing in px
  line.letterSpacing; // CSS letter-spacing in px
}
```

Render each line with `white-space: nowrap` in the font you measured. Set `font-variant-ligatures: none` in both places, since browsers drop ligatures once letter spacing isn't zero.

fast-justify sets left-to-right text with spaces between words. It doesn't handle bidirectional text or CJK line breaking.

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

### `breakLines`

```ts
const layout = breakLines(prepared, 620, { mode: "strict" });
breakLines(prepared, [560, 600, 620]); // one width per line, with the last repeating
```

| Option            | Default      | Description                                                       |
| ----------------- | ------------ | ----------------------------------------------------------------- |
| `mode`            | `"balanced"` | `"strict"` never stretches spaces past `stretch`                  |
| `stretch`         | `0.6`        | How far a space may stretch, as a fraction of its width           |
| `shrink`          | `0.25`       | How far a space may shrink, as a fraction of its width            |
| `letterSpacing`   | `0.3`        | The largest letter spacing in px                                  |
| `hangPunctuation` | `1`          | The fraction of trailing punctuation that may hang past the edge  |
| `hangQuotes`      | `0.3`        | The fraction of an opening quote that may hang past the edge      |
| `protrusion`      | `1`          | The strength of the margins from `addOpticalMargins`, from 0 to 1 |
| `lastLineFill`    | `0.33`       | The fraction of the width the last line should fill               |
| `lineCount`       |              | Set exactly this many lines, or `"ragged"` for as many as `left`  |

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
getLineText(prepared, layout.lines[0]); // the line's text, with its hyphen
```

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

`measure` returns how far the first and last letters of a text may hang past the edges, in px. `addOpticalMargins` calls it on words, word endings and the hyphen.

### `addKerning`

```ts
const kerned = addKerning(prepared, (text) => context.measureText(text).width);
```

`addKerning` measures the kerning across each space. Use it when you render each line as one run of text.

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

```sh
pnpm install
pnpm dev
pnpm test
pnpm bench
```

## Acknowledgments

fast-justify is a fork of Kit Langton's [Justice](https://github.com/kitlangton/justice) and Cheng Lou's [Pretext](https://github.com/chenglou/pretext). Thank you both.

## License

MIT
