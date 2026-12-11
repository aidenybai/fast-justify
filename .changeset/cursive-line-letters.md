---
"fast-justify": patch
---

`breakLines` counts the letters of each line the way Chromium counts them for that line alone. Digits and punctuation at the start of a line now take the script that follows them on that line, not the script that ended the line before. A hyphen that `breakLines` adds after Arabic text no longer counts as a letter. Lines that mix Arabic or another cursive script with other text now fill their width exactly in Chromium.
