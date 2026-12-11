---
"fast-justify": patch
---

`renderStatic` hides the lines for other widths with an inline `display:none` instead of the `hidden` attribute. CSS resets such as Tailwind's preflight set `[hidden]` to `display: none !important` in a cascade layer, which kept every set of lines hidden and left the paragraph empty.
