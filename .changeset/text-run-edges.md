---
"fast-justify": patch
---

`prepare` throws `InvalidInputError` for `startEdge` or `endEdge` on a run that isn't unbreakable, instead of ignoring them, and the `Run` type no longer accepts them there.
