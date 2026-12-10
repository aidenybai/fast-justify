---
"fast-justify": patch
---

`prepare` and `addHyphenation` no longer take quadratic time on styled runs. Preparing 4,000 runs took 67 ms before and takes 5 ms now.
