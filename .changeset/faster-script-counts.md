---
"fast-justify": patch
---

`prepare` classifies each grapheme once, so Arabic text prepares in about half the instructions it took in 0.0.3. `breakLines` no longer tests every word that starts outside the Latin range for a leading mark, so Arabic, Greek and Cyrillic paragraphs solve about 14% faster. `compileStatic` reuses one letter classifier for every line it counts.
