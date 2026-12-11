---
"fast-justify": patch
---

Add `renderStatic` to `fast-justify/static`. It sets a paragraph at every width from `min` to `max` and returns HTML that fits each line with CSS and no script, so you can justify text when your site builds. Pass `renderRun` to keep the markup of styled runs.

`getStaticSpacing` now says to declare its properties in a rule that matches every line. Declared on the paragraph, they resolve before any line's values exist, and the lines get no spacing.
