import { expect, it } from "vite-plus/test";
import {
  addHyphenation,
  getLineText,
  InvalidInputError,
  prepare,
  breakLines,
  type Prepared,
  type Run,
} from "../src/index";
import { measure } from "./fixtures/measure";

type Style = "code";

const measureStyled = (text: string, style?: Style) =>
  style === "code" ? [...text].length * 10 : measure(text);

const getWordWidths = (prepared: Prepared<Style>) =>
  prepared.words.map((_word, index) => prepared.widths[index + 1] - prepared.widths[index]);
const runs: Run<Style>[] = [
  { text: "Run " },
  { text: "run", style: "code" },
  { text: ", then run it." },
];

it("measures each piece of a word in its own run's style, caching by style and text", () => {
  const calls: [string, Style | undefined][] = [];
  const prepared = prepare(runs, (text, style) => {
    calls.push([text, style]);
    return measureStyled(text, style);
  });
  expect(prepared.words).toEqual(["Run", "run,", "then", "run", "it."]);
  const widths = getWordWidths(prepared);
  expect(widths).toEqual([24, 38, 32, 24, 24]);
  expect(calls).toContainEqual(["run", "code"]);
  expect(calls).toContainEqual(["run", undefined]);
  expect(new Set(calls.map((call) => call.join("|"))).size).toBe(calls.length);
  expect(prepared.space).toBe(4);
  expect([...prepared.endHangs]).toEqual([0, 8, 0, 0, 8]);
});

it("maps every word, gap and line back to offsets in the joined source", () => {
  const source = runs.map((run) => run.text).join("");
  const prepared = prepare(runs, measureStyled);
  const starts = prepared.starts ?? [];
  expect(prepared.starts).toEqual([0, 4, 9, 14, 18]);
  for (const [index, word] of prepared.words.entries()) {
    expect(source.slice(starts[index], starts[index] + word.length)).toBe(word);
  }
  const lines = breakLines(prepared, 90, { letterSpacing: 0 }).lines;
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) {
    const lineStart = starts[line.start];
    const lineEnd = starts[line.end - 1] + prepared.words[line.end - 1].length;
    expect(source.slice(lineStart, lineEnd)).toBe(getLineText(prepared, line));
  }
  expect(prepare("  a\t\tbc  d", measureStyled).starts).toEqual([2, 5, 9]);
});

it("keeps a run's nonbreaking spaces inside one word and offsets hyphenated breaks within it", () => {
  const input: Run<Style>[] = [
    { text: "Then " },
    { text: "bun\u00a0run\u00a0check", style: "code" },
    { text: " before typesetting." },
  ];
  const source = input.map((run) => run.text).join("");
  const prepared = addHyphenation(
    prepare(input, measureStyled),
    (word) => (word === "typesetting." ? ["type", "set", "ting."] : [word]),
    (text) => measureStyled(text),
  );
  const starts = prepared.starts ?? [];
  expect(prepared.words).toEqual(["Then", "bun\u00a0run\u00a0check", "before", "typesetting."]);
  expect(prepared.widths[2] - prepared.widths[1]).toBe(130);
  const lines = breakLines(prepared, 120, { letterSpacing: 0 }).lines;
  const split = lines.find((line) => line.isHyphenated);
  expect(split).toBeDefined();
  if (split === undefined) return;
  const splitStart = starts[split.start] + (split.startOffset ?? 0);
  const splitEnd = starts[split.end - 1] + (split.endOffset ?? 0);
  expect(`${source.slice(splitStart, splitEnd)}-`).toBe(getLineText(prepared, split));
});

it("measures each gap in the style of the run that holds its space", () => {
  const prepared = prepare(
    [{ text: "aaa bbb " }, { text: "ccc ddd ", style: "code" }, { text: "eee fff ggg hhh" }],
    measureStyled,
  );
  expect(prepared.space).toBe(4);
  expect(breakLines(prepared, 1000).lines[0].naturalWidth).toBe(204 + 4 + 4 + 10 + 10 + 4 + 4 + 4);
  const lines = breakLines(prepared, 70, { letterSpacing: 0 }).lines;
  expect(lines.map((line) => getLineText(prepared, line))).toContain("ccc ddd");
  expect(lines.find((line) => getLineText(prepared, line) === "ccc ddd")?.naturalWidth).toBe(70);
});

it("measures each hyphenated fragment in the styles of the runs it covers", () => {
  const prepared = addHyphenation(
    prepare(
      [{ text: "Then " }, { text: "type", style: "code" }, { text: "setting." }],
      measureStyled,
    ),
    (word) => (word === "typesetting." ? ["type", "set", "ting."] : [word]),
    measureStyled,
  );
  const fragments = prepared.hyphenation?.[1];
  expect(fragments?.offsets).toEqual([0, 4, 7, 12]);
  expect(fragments?.hyphenWidths[1]).toBe(50);
  expect(fragments?.hyphenWidths[2]).toBe(72);
  expect(fragments?.hyphenWidths[6]).toBe(32);
  expect(fragments?.widths[7]).toBe(64);
});

it("keeps an unbreakable run on one line and lays it out like the same text with no-break spaces", () => {
  const hyphenateEvenly = (word: string) => word.match(/.{1,2}/gu) ?? [];
  const prepared = addHyphenation(
    prepare(
      [
        { text: "Run " },
        { kind: "unbreakable", text: "pnpm run build", style: "code" },
        { text: " before you push it." },
      ],
      measureStyled,
    ),
    hyphenateEvenly,
    measureStyled,
  );
  const joined = addHyphenation(
    prepare(
      [
        { text: "Run " },
        { text: "pnpm\u00a0run\u00a0build", style: "code" },
        { text: " before you push it." },
      ],
      measureStyled,
    ),
    hyphenateEvenly,
    measureStyled,
  );
  expect(prepared.words).toEqual(["Run", "pnpm run build", "before", "you", "push", "it."]);
  expect(prepared.widths[2] - prepared.widths[1]).toBe(140);
  expect(prepared.hyphenation?.[1]).toBeUndefined();
  for (let width = 140; width <= 320; width += 4) {
    expect(breakLines(prepared, width), `width ${width}`).toEqual(breakLines(joined, width));
  }
});

it("splits a word at an unbreakable run's edge but not inside it", () => {
  const prepared = addHyphenation(
    prepare(
      [{ kind: "unbreakable", text: "abc-def", style: "code" }, { text: "ghi-jkl" }],
      measureStyled,
    ),
    (word) => [word.slice(0, 2), word.slice(2, 7), word.slice(7, 12), word.slice(12)],
    measureStyled,
  );
  expect(prepared.hyphenation?.[0]?.offsets).toEqual([0, 7, 11, 12, 14]);
  expect(
    prepare([{ kind: "unbreakable", text: "abc-def\u00adghi" }], measureStyled).hyphenation,
  ).toBeUndefined();
});

it("keeps whole a word whose unbreakable run has spaces, as it keeps a word with no-break spaces", () => {
  const prepared = addHyphenation(
    prepare([{ kind: "unbreakable", text: "pnpm run" }, { text: "-based setup" }], measureStyled),
    (word) => word.match(/.{1,2}/gu) ?? [],
    measureStyled,
  );
  expect(prepared.words).toEqual(["pnpm run-based", "setup"]);
  expect(prepared.hyphenation?.[0]).toBeUndefined();
});

it("rejects an unbreakable run that separates its words with anything but single spaces", () => {
  for (const text of ["pnpm  run", "pnpm\trun", "pnpm\nrun"]) {
    expect(() => prepare([{ kind: "unbreakable", text }], measureStyled)).toThrow(
      InvalidInputError,
    );
  }
  expect(prepare([{ kind: "unbreakable", text: " pnpm run " }], measureStyled).words).toEqual([
    "pnpm run",
  ]);
});

it("adds an unbreakable run's edges to every piece that holds it", () => {
  const prepared = addHyphenation(
    prepare(
      [
        { text: "Call re" },
        { kind: "unbreakable", text: "run", style: "code", startEdge: 5, endEdge: 3 },
        { text: "ning now." },
      ],
      measureStyled,
    ),
    (word) => (word === "rerunning" ? ["re", "ru", "n", "ning"] : [word]),
    measureStyled,
  );
  const widths = getWordWidths(prepared);
  expect(widths).toEqual([32, 16 + 38 + 32, 32]);
  const fragments = prepared.hyphenation?.[1];
  expect(fragments?.offsets).toEqual([0, 2, 5, 9]);
  expect(fragments?.widths[1]).toBe(16);
  expect(fragments?.widths[6]).toBe(38);
  expect(fragments?.hyphenWidths[2]).toBe(16 + 40 + 8);
});

it("rejects run edges that aren't finite and nonnegative, sit on a space, or sit on a text run", () => {
  const invalidRuns: Run<Style>[] = [
    { kind: "unbreakable", text: "x", startEdge: -1 },
    { kind: "unbreakable", text: "x", endEdge: Number.NaN },
    { kind: "unbreakable", text: " x", startEdge: 2 },
    { kind: "unbreakable", text: "x ", endEdge: 2 },
    { kind: "unbreakable", text: "", startEdge: 2 },
  ];
  for (const run of invalidRuns) {
    expect(() => prepare([run], measureStyled)).toThrow(InvalidInputError);
  }
  // @ts-expect-error Only an unbreakable run can have edges.
  const textRun: Run<Style> = { text: "x", startEdge: 2 };
  expect(() => prepare([textRun], measureStyled)).toThrow(InvalidInputError);
  expect(
    prepare([{ kind: "unbreakable", text: " x ", startEdge: 0, endEdge: 0 }], measureStyled).words,
  ).toEqual(["x"]);
});
