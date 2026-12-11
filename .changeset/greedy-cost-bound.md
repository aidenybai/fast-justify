---
"fast-justify": patch
---

`breakLines` first sets the paragraph greedily and bounds its search by that layout's cost, so it skips states that can't win. It scores about 14% fewer lines, and strict mode, which keeps every loose line, does about a third less work.
