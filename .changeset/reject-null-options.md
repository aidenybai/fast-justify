---
"fast-justify": patch
---

`breakLines`, `compileStatic` and each language's `createHyphenator` throw `InvalidInputError` for an option set to `null`, instead of using its default.
