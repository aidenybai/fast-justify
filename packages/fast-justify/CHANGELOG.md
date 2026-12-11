# fast-justify

## 0.0.5

### Patch Changes

- 8e88b5d: `addKerning` takes the same `measure` as `prepare` and measures the kerning across each space in the space's style. Where the style changes at a space, it keeps only the kerning on the side that shares the space's style. Its callback's second argument is now the style instead of the word's index.
- c630b09: `compileStatic` counts the letters in a line of plain text from its length instead of building a letter counter for it, so Latin paragraphs compile about 3% faster than in 0.0.4.
- c01fc19: `breakLines` checks both pruning conditions for cursive scripts in one pass over the breaks, so Arabic paragraphs solve about 5% faster.
- 3f9b1de: `prepare` takes runs of kind `"unbreakable"`, which lines never break inside, such as inline code. `startEdge` and `endEdge` add the width of the run's padding and border.

## 0.0.4

### Patch Changes

- fbc387f: `prepare` classifies each grapheme once, so Arabic text prepares in about half the instructions it took in 0.0.3. `breakLines` no longer tests every word that starts outside the Latin range for a leading mark, so Arabic, Greek and Cyrillic paragraphs solve about 14% faster. `compileStatic` reuses one letter classifier for every line it counts.
- 647eb3e: `renderStatic` hides the lines for other widths with an inline `display:none` instead of the `hidden` attribute. CSS resets such as Tailwind's preflight set `[hidden]` to `display: none !important` in a cascade layer, which kept every set of lines hidden and left the paragraph empty.

## 0.0.3

### Patch Changes

- e92b7b2: `breakLines` counts the letters of each line the way Chromium counts them for that line alone. Digits and punctuation at the start of a line now take the script that follows them on that line, not the script that ended the line before. A hyphen that `breakLines` adds after Arabic text no longer counts as a letter. Lines that mix Arabic or another cursive script with other text now fill their width exactly in Chromium.
- 040ecff: Add `renderStatic` to `fast-justify/static`. It sets a paragraph at every width from `min` to `max` and returns HTML that fits each line with CSS and no script, so you can justify text when your site builds. Pass `renderRun` to keep the markup of styled runs.

  `getStaticSpacing` now says to declare its properties in a rule that matches every line. Declared on the paragraph, they resolve before any line's values exist, and the lines get no spacing.

## 0.0.2

### Patch Changes

- e408f8b: Each published file starts with V8's `//# allFunctionsCalledOnLoad` hint, so Chrome 136 and later compile it while loading. The first layout runs sooner when the files load unbundled.
- bf41199: `addKerning` accepts a paragraph without words instead of throwing `InvalidInputError`.
- 81b4d33: `breakLines`, `compileStatic` and each language's `createHyphenator` throw `InvalidInputError` for an option set to `null`, instead of using its default.
- 5a4391a: Add `fast-justify/spanish` and `fast-justify/galician`, with TeX's Spanish and Galician hyphenation patterns.
- feef979: `prepare` and `addHyphenation` no longer take quadratic time on styled runs. Preparing 4,000 runs took 67 ms before and takes 5 ms now.

## 0.0.1

### Patch Changes

- 3c7237a: First release. fast-justify chooses every line break in a paragraph together, with Knuth and Plass's algorithm from TeX, and returns the word and letter spacing for each line. It supports hyphenation with TeX's English patterns, styled runs, per-line widths, optical margins, kerning across spaces and CSS bands compiled at build time.
