---
"fast-justify": patch
---

`addKerning` takes the same `measure` as `prepare` and measures the kerning across each space in the space's style. Where the style changes at a space, it keeps only the kerning on the side that shares the space's style. Its callback's second argument is now the style instead of the word's index.
