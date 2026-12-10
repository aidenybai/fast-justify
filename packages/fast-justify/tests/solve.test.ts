import { describe, expect, it } from "vite-plus/test";
import {
  addHyphenation,
  addOpticalMargins,
  defaultOptions,
  getLineText,
  prepare,
  solve,
  type Measure,
  type Options,
  type Prepared,
} from "../src/index";
import { createRandom, measure } from "./fixtures/measure";

const TRAILING_PUNCTUATION = /[.,;:!?…’”'"]+$/u;
const OPENING_QUOTE = /^[“‘"'«‹]/u;

const getExhaustiveCost = (
  prepared: Prepared,
  columnMeasure: Measure,
  options: Options,
  isEmergency = false,
  count?: number,
): number => {
  const widths = typeof columnMeasure === "number" ? [columnMeasure] : columnMeasure;
  let best = Infinity;
  const visit = (start: number, total: number, previousFitness: number, lineIndex: number) => {
    if (start === prepared.words.length) {
      if (count === undefined || lineIndex === count) best = Math.min(best, total);
      return;
    }
    const width = widths[Math.min(lineIndex, widths.length - 1)];
    for (let end = start + 1; end <= prepared.words.length; end++) {
      const text = prepared.words.slice(start, end).join(" ");
      const natural = measure(text);
      const suffix = TRAILING_PUNCTUATION.exec(text)?.[0] ?? "";
      const quote = OPENING_QUOTE.exec(text)?.[0] ?? "";
      const target =
        width +
        Math.max(
          measure(suffix) * options.hanging,
          (prepared.endProtrusions?.[end - 1] ?? 0) * options.protrusion,
        ) +
        (prepared.startProtrusions
          ? prepared.startProtrusions[start] * options.protrusion
          : measure(quote) * options.opening);
      const delta = end === prepared.words.length && natural <= target ? 0 : target - natural;
      const capacity =
        (end - start - 1) * prepared.space * (delta < 0 ? options.shrink : options.stretch) +
        Array.from(text).length * options.tracking;
      const ratio = capacity ? Math.min(1, Math.abs(delta) / capacity) : 0;
      const signed = capacity ? delta / capacity : delta === 0 ? 0 : Math.sign(delta) * Infinity;
      const fitness = signed < -0.5 ? 0 : signed <= 0.5 ? 1 : signed <= 1 ? 2 : 3;
      let residual = delta - Math.sign(delta) * ratio * capacity;
      let cost = 1 + 100 * ratio ** 3;
      if (options.mode === "balanced") {
        const gaps = end - start - 1;
        cost =
          1 +
          100 *
            (ratio +
              Math.abs(residual) / Math.max(capacity, gaps * prepared.space, prepared.space)) **
              3;
        if (gaps) {
          const before =
            Math.sign(delta) *
            ratio *
            prepared.space *
            (delta < 0 ? options.shrink : options.stretch);
          const after = Math.max(-prepared.space * options.shrink, before + residual / gaps);
          residual -= (after - before) * gaps;
        }
      }
      if (isEmergency && delta > 0) {
        const extra = Math.min(
          width * options.emergencyStretch,
          (end - start - 1) * prepared.space,
        );
        cost = 1 + 100 * (delta / Math.max(prepared.space, capacity + extra)) ** 3;
      }
      if (
        options.mode === "balanced" &&
        options.emergencyStretch > 0 &&
        !isEmergency &&
        (delta > capacity * Math.cbrt(2) + 0.01 || Math.abs(residual) > 0.01)
      ) {
        continue;
      }
      if (delta < 0) cost = 1 + (cost - 1) * options.compressionPenalty;
      if (Math.abs(residual) > 0.01) {
        cost +=
          options.mode === "balanced" && residual < 0
            ? 1e6 + 1e4 * residual ** 2
            : 10000 + 100 * residual ** 2;
      }
      if (end === prepared.words.length && start > 0) {
        const deficit = Math.max(0, width * options.lastLine - natural);
        const flex =
          (end - start - 1) * prepared.space * options.stretch +
          Array.from(text).length * options.tracking;
        cost +=
          options.ending === "soft"
            ? options.widowPenalty * (deficit / width) ** 2
            : (options.widowPenalty / 300) *
              Math.min(10000, 100 * (deficit / Math.max(prepared.space, flex)) ** 3);
      }
      if (start && Math.abs(fitness - previousFitness) > 1) cost += options.adjacentPenalty;
      visit(end, total + cost, fitness, lineIndex + 1);
    }
  };
  visit(0, 0, 1, 0);
  return best === Infinity && !isEmergency
    ? getExhaustiveCost(prepared, columnMeasure, options, true, count)
    : best;
};

describe("fast-justify's layout contract", () => {
  it("matches the global exhaustive optimum across widths, limits, and impossible fits", () => {
    const random = createRandom(42);
    for (let caseIndex = 0; caseIndex < 500; caseIndex++) {
      const text = Array.from(
        { length: 2 + Math.floor(random() * 8) },
        () =>
          (random() < 0.2 ? "“" : "") +
          "w".repeat(1 + Math.floor(random() * 14)) +
          ["", "", ".", ",", ".”"][Math.floor(random() * 5)],
      ).join(" ");
      const original = prepare(text, measure);
      const prepared =
        caseIndex % 3
          ? original
          : addOpticalMargins(original, (_text, index) => ({
              start: (index % 3) * 1.7,
              end: (index % 2) * 2.1,
            }));
      const width = 20 + Math.floor(random() * 300);
      const options: Options = {
        ...defaultOptions,
        mode: "strict",
        ending: caseIndex % 2 ? "soft" : "fit",
        emergencyStretch: caseIndex % 3 ? random() * 0.2 : 0,
        opening: random(),
        stretch: random() * 2,
        shrink: random(),
        tracking: caseIndex % 10 === 0 ? 10 : random(),
        compressionPenalty: random() * 4,
        hanging: random(),
        lastLine: random(),
        widowPenalty: random() * 3000,
      };
      const result = solve(prepared, width, options);
      expect(result.cost, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, options),
        5,
      );
      expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
      for (const line of result.lines) {
        expect(Math.abs(line.tracking)).toBeLessThanOrEqual(options.tracking + 1e-9);
        expect(line.wordSpacing).toBeLessThanOrEqual(prepared.space * options.stretch + 1e-9);
        expect(line.wordSpacing).toBeGreaterThanOrEqual(-prepared.space * options.shrink - 1e-9);
        const rendered =
          line.natural +
          line.wordSpacing * (line.end - line.start - 1) +
          line.tracking * Array.from(getLineText(prepared, line)).length;
        if (!line.isLast || line.natural > width + line.hanging + line.opening) {
          expect(rendered + line.residual).toBeCloseTo(width + line.hanging + line.opening, 6);
        }
      }
      const balanced = solve(prepared, width, { ...options, mode: "balanced" });
      expect(balanced.cost, `balanced case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, { ...options, mode: "balanced" }),
        5,
      );
      expect(balanced.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
      for (const line of balanced.lines) {
        expect(Math.abs(line.tracking)).toBeLessThanOrEqual(options.tracking + 1e-9);
        expect(line.wordSpacing).toBeGreaterThanOrEqual(-prepared.space * options.shrink - 1e-9);
        const rendered =
          line.natural +
          line.wordSpacing * (line.end - line.start - 1) +
          line.tracking * Array.from(getLineText(prepared, line)).length;
        if (!line.isLast || line.natural > width + line.hanging + line.opening) {
          expect(rendered + line.residual).toBeCloseTo(width + line.hanging + line.opening, 6);
        }
        if (!line.isLast && line.end - line.start > 1) {
          expect(line.residual).toBeLessThanOrEqual(1e-9);
        }
      }
    }
  });

  it("matches the exhaustive optimum for per-line measures, and records each line's width", () => {
    const random = createRandom(7);
    for (let caseIndex = 0; caseIndex < 200; caseIndex++) {
      const text = Array.from(
        { length: 3 + Math.floor(random() * 8) },
        () =>
          (random() < 0.2 ? "“" : "") +
          "w".repeat(1 + Math.floor(random() * 12)) +
          ["", "", ".", ","][Math.floor(random() * 4)],
      ).join(" ");
      const prepared = prepare(text, measure);
      const widths = Array.from(
        { length: 1 + Math.floor(random() * 4) },
        () => 30 + Math.floor(random() * 200),
      );
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        emergencyStretch: caseIndex % 3 ? random() * 0.2 : 0,
        stretch: random() * 2,
        shrink: random(),
        tracking: random(),
        opening: random(),
        hanging: random(),
        lastLine: random(),
        widowPenalty: random() * 2000,
        adjacentPenalty: caseIndex % 4 ? 100 : 0,
      };
      const result = solve(prepared, widths, options);
      expect(result.cost, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, widths, options),
        5,
      );
      expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
      for (const [index, line] of result.lines.entries()) {
        expect(line.width).toBe(widths[Math.min(index, widths.length - 1)]);
      }
    }
  });

  it("fits a first-line indent and a drop cap by narrowing only the affected lines", () => {
    const prepared = prepare(
      "one two three four five six seven eight nine ten eleven twelve",
      measure,
    );
    const indented = solve(prepared, [200 - 40, 200], { tracking: 0 });
    expect(indented.lines[0].width).toBe(160);
    expect(indented.lines.slice(1).every((line) => line.width === 200)).toBe(true);
    expect(indented.lines[0].natural).toBeLessThanOrEqual(160 + indented.lines[0].hanging);
    const dropCap = solve(prepared, [120, 120, 200], { tracking: 0 });
    expect(dropCap.lines.map((line) => line.width)).toEqual(
      [120, 120, 200, 200].slice(0, dropCap.lines.length),
    );
    expect(() => solve(prepared, [])).toThrow(RangeError);
    expect(() => solve(prepared, [100, 0])).toThrow(RangeError);
  });

  it("breaks after a source hyphen without adding a glyph, and merges dictionary breaks", () => {
    const prepared = prepare("a well-known state-of-the-art thing", measure);
    expect(prepared.hyphenation?.[1]?.offsets).toEqual([0, 5, 10]);
    expect(prepared.hyphenation?.[1]?.isExplicit).toEqual([false, true, false]);
    expect(prepared.hyphenation?.[2]?.offsets).toEqual([0, 6, 9, 13, 16]);
    expect(prepared.hyphenation?.[0]).toBeUndefined();
    const narrow = solve(prepared, 60, { tracking: 0 });
    const texts = narrow.lines.map((line) => getLineText(prepared, line));
    expect(texts).toContain("a well-");
    expect(narrow.lines.every((line) => !line.isHyphenated)).toBe(true);
    const source = narrow.lines
      .map(
        (line, index) =>
          getLineText(prepared, line) +
          (line.endOffset ? "" : index === narrow.lines.length - 1 ? "" : " "),
      )
      .join("");
    expect(source).toBe("a well-known state-of-the-art thing");
    expect(
      narrow.lines
        .filter((line) => line.endOffset)
        .every((line) => getLineText(prepared, line).endsWith("-")),
    ).toBe(true);
    const cheap = solve(prepared, 60, { tracking: 0, explicitHyphenPenalty: 0 }).cost;
    const dear = solve(prepared, 60, { tracking: 0, explicitHyphenPenalty: 500 }).cost;
    expect(dear).toBeGreaterThan(cheap);
    expect(prepare("-5 to 5- and -- or a-", measure).hyphenation).toBeUndefined();
    const merged = addHyphenation(
      prepared,
      (word) => (word === "well-known" ? ["well-kn", "own"] : [word]),
      measure,
    );
    expect(merged.hyphenation?.[1]?.offsets).toEqual([0, 5, 7, 10]);
    expect(merged.hyphenation?.[1]?.isExplicit).toEqual([false, true, false, false]);
    expect(merged.hyphenation?.[2]?.isExplicit).toEqual([false, true, true, true, false]);
    const long = addHyphenation(
      prepare("abc-defghijkl", measure),
      () => ["abc-def", "ghijkl"],
      measure,
    );
    const tiny = solve(long, 60, { tracking: 0 });
    expect(tiny.lines.map((line) => getLineText(long, line))).toEqual(["abc-", "def-", "ghijkl"]);
    expect(tiny.lines.map((line) => line.isHyphenated)).toEqual([false, true, false]);
    expect(tiny.lines.map((line) => line.natural)).toEqual([32, 32, 48]);
  });

  it("finishes loose lines and modest overflow without stretching ragged endings", () => {
    const prepared = prepare("aaa bbb ccccccc", measure);
    const strict = solve(prepared, 70, { mode: "strict", tracking: 0 });
    const balanced = solve(prepared, 70, { tracking: 0 });
    expect(strict.lines[0].residual).toBeGreaterThan(0);
    expect(balanced.lines[0].residual).toBe(0);
    expect(balanced.lines[0].isRelaxed).toBe(true);
    expect(balanced.lines.at(-1)?.wordSpacing).toBe(0);
    const tight = prepare("aaa bbb", measure);
    expect(solve(tight, 50, { mode: "strict", tracking: 0 }).lines[0].residual).toBe(-1);
    const finished = solve(tight, 50, { tracking: 0, shrink: 0.5 }).lines[0];
    expect(finished.wordSpacing).toBe(-2);
    expect(finished.residual).toBe(0);
    expect(finished.tracking).toBeCloseTo(0);
  });

  it("reports unavoidable overflow without breaking or losing a word", () => {
    const prepared = prepare("tiny extraordinarilylongword tiny", measure);
    const result = solve(prepared, 40, { tracking: 0 });
    expect(result.lines.some((line) => line.residual < 0)).toBe(true);
    expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(
      prepared.words.join(" "),
    );
  });

  it("hangs a measured period without expanding its letters or counting optical credit as overflow", () => {
    const prepared = prepare("word.", measure);
    const off = solve(prepared, 32, { tracking: 0, hanging: 0 }).lines[0];
    const half = solve(prepared, 32, { tracking: 0, hanging: 0.5 }).lines[0];
    const full = solve(prepared, 32, { tracking: 0, hanging: 1 }).lines[0];
    expect([off.residual, half.residual, full.residual]).toEqual([-8, -4, 0]);
    expect(full.hanging).toBe(8);
    expect(full.natural).toBe(40);
    expect(full.wordSpacing).toBe(0);
    expect(getLineText(prepared, full)).toBe("word.");
  });

  it("only credits trailing punctuation, including a closing quote, and leaves ragged endings natural", () => {
    const prepared = prepare("“one” can’t v1.2 done.”", measure);
    expect([...prepared.endHangs]).toEqual([8, 0, 0, 16]);
    const line = solve(prepared, 1000).lines[0];
    expect(line.wordSpacing).toBe(0);
    expect(line.tracking).toBe(0);
    expect(line.residual).toBe(0);
  });

  it("keeps nonbreaking spaces inside a token and collapses ordinary whitespace", () => {
    const prepared = prepare("  walk\t10\u00a0km\n today  ", measure);
    expect(prepared.words).toEqual(["walk", "10\u00a0km", "today"]);
    expect(
      solve(prepared, 20)
        .lines.map((line) => getLineText(prepared, line))
        .join(" "),
    ).toBe("walk 10\u00a0km today");
  });

  it("reuses measurement across multiple solves and measures duplicate words once", () => {
    let calls = 0;
    const prepared = prepare("one two one two", (text) => {
      calls++;
      return measure(text);
    });
    expect(calls).toBe(3);
    solve(prepared, 40);
    solve(prepared, 100);
    solve(prepared, 80, { stretch: 1 });
    expect(calls).toBe(3);
  });

  it("finds the exhaustive optimum among layouts with exactly the requested number of lines", () => {
    const random = createRandom(11);
    for (let caseIndex = 0; caseIndex < 300; caseIndex++) {
      const text = Array.from(
        { length: 2 + Math.floor(random() * 8) },
        () =>
          "w".repeat(1 + Math.floor(random() * 12)) + ["", "", ".", ","][Math.floor(random() * 4)],
      ).join(" ");
      const prepared = prepare(text, measure);
      const widths =
        caseIndex % 3
          ? 30 + Math.floor(random() * 250)
          : Array.from(
              { length: 1 + Math.floor(random() * 3) },
              () => 30 + Math.floor(random() * 200),
            );
      const count = 1 + Math.floor(random() * prepared.words.length);
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        emergencyStretch: caseIndex % 4 ? random() * 0.2 : 0,
        stretch: random() * 2,
        shrink: random(),
        tracking: random(),
        lastLine: random(),
        adjacentPenalty: caseIndex % 5 ? 100 : 0,
      };
      const result = solve(prepared, widths, { ...options, lines: count });
      expect(result.lines.length, `case ${caseIndex}`).toBe(count);
      expect(result.cost, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, widths, options, false, count),
        5,
      );
      expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
    }
  });

  it("keeps a paragraph's ragged line count, reporting spacing for the width it renders at", () => {
    const text =
      "Justice picks every break in a paragraph together, so a justified paragraph can need fewer lines than the same text set ragged, which moves everything below it on the page.";
    const prepared = prepare(text, measure);
    const width = 320;
    const free = solve(prepared, width, { tracking: 0 });
    const ragged = solve(prepared, width, { tracking: 0, lines: "ragged" });
    let count = 0;
    for (let start = 0; start < prepared.words.length; count++) {
      let end = start + 1;
      while (
        end < prepared.words.length &&
        measure(prepared.words.slice(start, end + 1).join(" ")) <= width
      ) {
        end++;
      }
      start = end;
    }
    expect(free.lines.length).toBe(count - 1);
    expect(ragged.lines.length).toBe(count);
    expect(solve(prepared, width, { tracking: 0, lines: count }).lines).toEqual(ragged.lines);
    for (const line of ragged.lines.slice(0, -1)) {
      expect(line.width).toBe(width);
      expect(line.residual).toBe(0);
      expect(line.natural + line.wordSpacing * (line.end - line.start - 1)).toBeCloseTo(
        width + line.hanging + line.opening,
        8,
      );
    }
    expect(solve(prepared, width, { lines: 1000 })).toEqual(solve(prepared, width));
    for (const lines of [0, -1, 1.5, NaN, "loose"]) {
      // @ts-expect-error -- an invalid line count
      expect(() => solve(prepared, width, { lines })).toThrow(RangeError);
    }
  });

  it("handles empty paragraphs and rejects invalid dimensions or policies", () => {
    const prepared = prepare(" \n\t", measure);
    expect(solve(prepared, 100)).toEqual({ lines: [], cost: 0, candidates: 0 });
    for (const width of [0, -1, Infinity, NaN]) {
      expect(() => solve(prepared, width)).toThrow(RangeError);
    }
    expect(() => solve(prepared, 100, { shrink: 2 })).toThrow(RangeError);
    expect(() => solve(prepared, 100, { tracking: -1 })).toThrow(RangeError);
    expect(() => solve(prepared, 100, { hanging: 1.1 })).toThrow(RangeError);
    expect(() => prepare("word", () => NaN)).toThrow(RangeError);
    expect(() => solve(prepared, 100, { ...defaultOptions, widowPenalty: NaN })).toThrow(
      RangeError,
    );
  });
});
