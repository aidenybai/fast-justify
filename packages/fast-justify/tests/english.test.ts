import { expect, it } from "vite-plus/test";
import { createHyphenator, hyphenate } from "../src/english";
import { addHyphenation, getLineText, prepare, breakLines } from "../src/index";
import { measure } from "./fixtures/measure";

it("hyphenates American English with TeX's patterns and exception list", () => {
  expect(hyphenate("hyphenation")).toEqual(["hy", "phen", "ation"]);
  expect(hyphenate("configuration")).toEqual(["con", "fig", "u", "ra", "tion"]);
  expect(hyphenate("justification")).toEqual(["jus", "ti", "fi", "ca", "tion"]);
  expect(hyphenate("observability")).toEqual(["ob", "serv", "abil", "ity"]);
  expect(hyphenate("associate")).toEqual(["as", "so", "ciate"]);
  expect(hyphenate("present")).toEqual(["present"]);
  expect(hyphenate("Development")).toEqual(["De", "vel", "op", "ment"]);
});

it("keeps punctuation on the edge fragments and leaves code, numbers and short words whole", () => {
  expect(hyphenate("\u201cconfiguration,\u201d")).toEqual([
    "\u201ccon",
    "fig",
    "u",
    "ra",
    "tion,\u201d",
  ]);
  expect(hyphenate("(instrumentation)")).toEqual(["(in", "stru", "men", "ta", "tion)"]);
  expect(hyphenate("well-developed")).toEqual(["well-", "de", "vel", "oped"]);
  for (const word of [
    "cat",
    "useEffect",
    "HTTPS",
    "https://example.com",
    "v1.2.3",
    "snake_case",
    "na\u00efvet\u00e9",
    "10\u00a0km",
    "-foo",
    "--option",
  ]) {
    expect(hyphenate(word)).toEqual([word]);
  }
  expect(createHyphenator({ minLeft: 3, minRight: 4 })("hyphenation")).toEqual(["hyphen", "ation"]);
  expect(createHyphenator({ minWordLength: 12 })("hyphenation")).toEqual(["hyphenation"]);
  // @ts-expect-error -- null is not a limit
  expect(() => createHyphenator({ minLeft: null })).toThrow(RangeError);
});

it("plugs into addHyphenation, so a narrow column can break inside words", () => {
  const text = "Instrumentation and observability configuration";
  const prepared = addHyphenation(prepare(text, measure), hyphenate, measure);
  const lines = breakLines(prepared, 100, { letterSpacing: 0 }).lines;
  expect(lines.some((line) => line.isHyphenated)).toBe(true);
  expect(
    lines
      .map((line) =>
        line.isHyphenated
          ? getLineText(prepared, line).slice(0, -1)
          : `${getLineText(prepared, line)} `,
      )
      .join("")
      .trim(),
  ).toBe(text);
});
