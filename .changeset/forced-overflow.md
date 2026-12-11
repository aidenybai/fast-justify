---
"fast-justify": patch
---

A paragraph with a word too wide for every line, such as a long URL in a narrow column, now skips the emergency pass, which can't fit that word either, and goes straight to the overflow pass. 400 words with one such word take about 18% less time at 343 px, and 400 words set at 100 px about 22% less.
