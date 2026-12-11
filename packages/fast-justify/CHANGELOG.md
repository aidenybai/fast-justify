# fast-justify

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
