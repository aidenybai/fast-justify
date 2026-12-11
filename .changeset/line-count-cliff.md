---
"fast-justify": patch
---

Exact line counts, including `lineCount: "ragged"`, no longer slow down sharply on long paragraphs at narrow widths. Each search stops trying earlier starts once a line from them would cost more than a known layout, and scores a line once for every line number it could hold. 400 words set to their ragged line count at 343 px in strict mode take 32 ms instead of 1.7 s, and at 150 px in balanced mode 56 ms instead of 4.6 s.
