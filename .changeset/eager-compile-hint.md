---
"fast-justify": patch
---

Each published file starts with V8's `//# allFunctionsCalledOnLoad` hint, so Chrome 136 and later compile it while loading. The first layout runs sooner when the files load unbundled.
