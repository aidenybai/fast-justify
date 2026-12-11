---
"fast-justify": patch
---

`addHyphenation` throws `InvalidInputError` on a paragraph that already has optical margins, instead of adding breaks without them. Call `addOpticalMargins` after `addHyphenation`.
