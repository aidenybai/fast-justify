---
"fast-justify": patch
---

`compileStatic` bounds each width's search by the cost of the breaks it chose at the width before, so it skips states that can't win and compiles about 20% faster, with the same bands.
