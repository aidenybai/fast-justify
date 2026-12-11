---
"fast-justify": patch
---

`compileStatic` counts the letters in a line of plain text from its length instead of building a letter counter for it, so Latin paragraphs compile about 3% faster than in 0.0.4.
