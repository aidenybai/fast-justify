import { expect, it } from "vite-plus/test";
import { addHyphenation, getLineText, prepare, breakLines, type Run } from "../src/index";

type Style = "code";

const measure = (text: string, style?: Style) =>
  [...text].reduce(
    (width, character) => width + (style === "code" ? 10 : character === " " ? 4 : 8),
    0,
  );
const runs: Run<Style>[] = [
  { text: "Run " },
  { text: "run", style: "code" },
  { text: ", then run it." },
];

it("measures each piece of a word in its own run's style, caching by style and text", () => {
  const calls: [string, Style | undefined][] = [];
  const prepared = prepare(runs, (text, style) => {
    calls.push([text, style]);
    return measure(text, style);
  });
  expect(prepared.words).toEqual(["Run", "run,", "then", "run", "it."]);
  const widths = prepared.words.map(
    (_word, index) => prepared.widths[index + 1] - prepared.widths[index],
  );
  expect(widths).toEqual([24, 38, 32, 24, 24]);
  expect(calls).toContainEqual(["run", "code"]);
  expect(calls).toContainEqual(["run", undefined]);
  expect(new Set(calls.map((call) => call.join("|"))).size).toBe(calls.length);
  expect(prepared.space).toBe(4);
  expect([...prepared.endHangs]).toEqual([0, 8, 0, 0, 8]);
});

it("maps every word, gap and line back to offsets in the joined source", () => {
  const source = runs.map((run) => run.text).join("");
  const prepared = prepare(runs, measure);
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
  expect(prepare("  a\t\tbc  d", measure).starts).toEqual([2, 5, 9]);
});

it("keeps a run's nonbreaking spaces inside one word and offsets hyphenated breaks within it", () => {
  const input: Run<Style>[] = [
    { text: "Then " },
    { text: "bun\u00a0run\u00a0check", style: "code" },
    { text: " before typesetting." },
  ];
  const source = input.map((run) => run.text).join("");
  const prepared = addHyphenation(
    prepare(input, measure),
    (word) => (word === "typesetting." ? ["type", "set", "ting."] : [word]),
    (text) => measure(text),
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
    measure,
  );
  expect(prepared.space).toBe(4);
  expect(breakLines(prepared, 1000).lines[0].naturalWidth).toBe(204 + 4 + 4 + 10 + 10 + 4 + 4 + 4);
  const lines = breakLines(prepared, 70, { letterSpacing: 0 }).lines;
  expect(lines.map((line) => getLineText(prepared, line))).toContain("ccc ddd");
  expect(lines.find((line) => getLineText(prepared, line) === "ccc ddd")?.naturalWidth).toBe(70);
});

it("measures each hyphenated fragment in the styles of the runs it covers", () => {
  const prepared = addHyphenation(
    prepare([{ text: "Then " }, { text: "type", style: "code" }, { text: "setting." }], measure),
    (word) => (word === "typesetting." ? ["type", "set", "ting."] : [word]),
    measure,
  );
  const fragments = prepared.hyphenation?.[1];
  expect(fragments?.offsets).toEqual([0, 4, 7, 12]);
  expect(fragments?.hyphenWidths[1]).toBe(50);
  expect(fragments?.hyphenWidths[2]).toBe(72);
  expect(fragments?.hyphenWidths[6]).toBe(32);
  expect(fragments?.widths[7]).toBe(64);
});
