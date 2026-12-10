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

## API

| Function                                       | Description                                                                                                                |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `prepare(text, measure)`                       | Measures each word once. Pass styled runs `{ text, style }` to mix fonts and sizes                                         |
| `breakLines(prepared, width, options)`         | Chooses the breaks. Pass one width, or one width per line                                                                  |
| `addHyphenation(prepared, hyphenate, measure)` | Lets words break inside. TeX's patterns ship in `fast-justify/english`, `fast-justify/spanish` and `fast-justify/galician` |
| `addOpticalMargins(prepared, measure)`         | Hangs quotes, punctuation and hyphens past the margins                                                                     |
| `addKerning(prepared, measure)`                | Measures each space with the letters around it                                                                             |
| `compileStatic(prepared, min, max)`            | From `fast-justify/static`. Precomputes CSS for every width, with no script                                                |

| Option          | Default      | Description                                                      |
| --------------- | ------------ | ---------------------------------------------------------------- |
| `mode`          | `"balanced"` | `"strict"` never stretches spaces past `stretch`                 |
| `stretch`       | `0.6`        | How far a space may stretch, as a fraction of its width          |
| `shrink`        | `0.25`       | How far a space may shrink, as a fraction of its width           |
| `letterSpacing` | `0.3`        | The largest letter spacing in px                                 |
| `lastLineFill`  | `0.33`       | The fraction of the width the last line should fill              |
| `lineCount`     |              | Set exactly this many lines, or `"ragged"` for as many as `left` |

Bad input throws `InvalidInputError`. fast-justify sets left-to-right text with spaces between words. It doesn't handle bidirectional text or CJK line breaking.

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
