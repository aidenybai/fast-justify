# fast-justify

## 0.0.7

### Patch Changes

- 1cda2cd: The README shows how to set a paragraph beside a floated drop cap: prepare the text without the initial, read each line's width from probes beside the initial, and set the paragraph again when the column or the initial changes size.

## 0.0.6

### Patch Changes

- 7dc9b5d: A paragraph with a word too wide for every line, such as a long URL in a narrow column, now skips the emergency pass, which can't fit that word either, and goes straight to the overflow pass. 400 words with one such word take about 18% less time at 343 px, and 400 words set at 100 px about 22% less.
- 6f8f819: `breakLines` first sets the paragraph greedily and bounds its search by that layout's cost, so it skips states that can't win. It scores about 14% fewer lines, and strict mode, which keeps every loose line, does about a third less work.
- 01fa27f: Exact line counts, including `lineCount: "ragged"`, no longer slow down sharply on long paragraphs at narrow widths. Each search stops trying earlier starts once a line from them would cost more than a known layout, and scores a line once for every line number it could hold. 400 words set to their ragged line count at 343 px in strict mode take 32 ms instead of 1.7 s, and at 150 px in balanced mode 56 ms instead of 4.6 s.
- 9463812: `addHyphenation` throws `InvalidInputError` on a paragraph that already has optical margins, instead of adding breaks without them. Call `addOpticalMargins` after `addHyphenation`.
- fa2013b: `compileStatic` bounds each width's search by the cost of the breaks it chose at the width before, so it skips states that can't win and compiles about 20% faster, with the same bands.
- 3b48269: `compileStatic` reuses one set of search buffers across the widths it samples, instead of allocating new ones at every width, which saves about 10% more of its time.
- 2d0327c: `prepare` throws `InvalidInputError` for `startEdge` or `endEdge` on a run that isn't unbreakable, instead of ignoring them, and the `Run` type no longer accepts them there.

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
