---
"fast-justify": patch
---

`compileStatic` counts the letters of a line without a script that needs a letter counter in one pass over its text, so Latin paragraphs compile faster than in 0.0.4.
