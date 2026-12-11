import { describe, expect, it } from "vite-plus/test";
import {
  addHyphenation,
  addOpticalMargins,
  defaultOptions,
  getLineText,
  prepare,
  breakLines,
  type OpticalMargins,
  type Options,
} from "../src/index";
import { createLineCounter } from "../src/letters";
import { createRandom, measure } from "./fixtures/measure";

const countLetters = createLineCounter();

type MeasureOptical = (text: string, index: number) => OpticalMargins;

interface ExhaustiveOptions {
  pass?: "fit" | "emergency" | "overflow";
  measureOptical?: MeasureOptical;
  count?: number;
}

interface BreakPoint {
  end: number;
  next: number;
  hasHyphen: boolean;
}

const TRAILING_PUNCTUATION = /[.,;:!?…’”'"]+$/u;
const OPENING_QUOTE = /^[“‘"'«‹]/u;

const measureKerned = (text: string) => measure(text) - (text.match(/a-/g)?.length ?? 0) * 2;
const split = (word: string) => word.match(/.{1,3}/gu) ?? [];

const getExhaustiveCost = (
  text: string,
  width: number,
  options: Options,
  exhaustive: ExhaustiveOptions = {},
): number => {
  const isEmergency = exhaustive.pass !== undefined && exhaustive.pass !== "fit";
  const isAllowingOverflow = exhaustive.pass === "overflow";
  const measureOptical = exhaustive.measureOptical;
  const count = exhaustive.count;
  const breaks: BreakPoint[] = [{ end: 0, next: 0, hasHyphen: false }];
  for (const match of text.matchAll(/[^ ]+/g)) {
    const parts = split(match[0]);
    let offset = match.index;
    for (const part of parts.slice(0, -1)) {
      offset += part.length;
      breaks.push({ end: offset, next: offset, hasHyphen: true });
    }
    const end = match.index + match[0].length;
    breaks.push({ end, next: Math.min(text.length, end + 1), hasHyphen: false });
  }
  let best = Infinity;
  const visit = (start: number, total: number, previousFitness: number, lines: number) => {
    if (start === breaks.length - 1) {
      if (count === undefined || lines === count) best = Math.min(best, total);
      return;
    }
    for (let end = start + 1; end < breaks.length; end++) {
      const first = breaks[start];
      const last = breaks[end];
      const visible = text.slice(first.next, last.end) + (last.hasHyphen ? "-" : "");
      const isLast = end === breaks.length - 1;
      const gaps = visible.split(" ").length - 1;
      const characters = countLetters(visible);
      const natural = measureKerned(visible);
      const firstIndex = text.slice(0, first.next).split(" ").length - 1;
      const lastIndex = text.slice(0, last.end).split(" ").length - 1;
      const hanging = Math.max(
        last.hasHyphen
          ? 0
          : measureKerned(TRAILING_PUNCTUATION.exec(visible)?.[0] ?? "") * options.hangPunctuation,
        (measureOptical?.(visible.split(" ").at(-1) ?? "", lastIndex).end ?? 0) *
          options.protrusion,
      );
      const opening = measureOptical
        ? measureOptical(visible.split(" ")[0], firstIndex).start * options.protrusion
        : measureKerned(OPENING_QUOTE.exec(visible)?.[0] ?? "") * options.hangQuotes;
      const target = width + hanging + opening;
      const delta = isLast && natural <= target ? 0 : target - natural;
      const capacity =
        gaps * 4 * (delta < 0 ? options.shrink : options.stretch) +
        characters * options.letterSpacing;
      const ratio = capacity ? Math.min(1, Math.abs(delta) / capacity) : 0;
      const signed = capacity ? delta / capacity : delta === 0 ? 0 : Math.sign(delta) * Infinity;
      const fitness = signed < -0.5 ? 0 : signed <= 0.5 ? 1 : signed <= 1 ? 2 : 3;
      let residual = delta - Math.sign(delta) * ratio * capacity;
      let strain = 100 * ratio ** 3;
      if (options.mode === "balanced") {
        strain = 100 * (ratio + Math.abs(residual) / Math.max(capacity, gaps * 4, 4)) ** 3;
        if (gaps) {
          const before =
            Math.sign(delta) * ratio * 4 * (delta < 0 ? options.shrink : options.stretch);
          residual -= (Math.max(-4 * options.shrink, before + residual / gaps) - before) * gaps;
        }
      }
      if (isEmergency && delta > 0) {
        const extra = Math.min(width * 0.15, gaps * measureKerned(" "));
        strain = 100 * (delta / Math.max(measureKerned(" "), capacity + extra)) ** 3;
      }
      if (
        options.mode === "balanced" &&
        !isEmergency &&
        (delta > capacity * Math.cbrt(2) + 0.01 || Math.abs(residual) > 0.01)
      ) {
        continue;
      }
      if (isEmergency && !isAllowingOverflow && residual < -0.01) continue;
      let cost = 1 + strain * (delta < 0 ? 2 : 1);
      if (Math.abs(residual) > 0.01) {
        cost +=
          options.mode === "balanced" && residual < 0
            ? 1e6 + 1e4 * residual ** 2
            : 1e4 + 100 * residual ** 2;
      }
      if (isLast && start > 0) {
        const missing = Math.max(0, width * options.lastLineFill - natural);
        cost += Math.min(
          10000,
          100 *
            (missing /
              Math.max(4, gaps * 4 * options.stretch + characters * options.letterSpacing)) **
              3,
        );
      }
      cost += last.hasHyphen
        ? 50 + (first.hasHyphen ? 200 : 0)
        : isLast && first.hasHyphen
          ? 200
          : 0;
      if (start && Math.abs(fitness - previousFitness) > 1) cost += 100;
      visit(end, total + cost, fitness, lines + 1);
    }
  };
  visit(0, 0, 1, 0);
  if (best < Infinity || isAllowingOverflow) return best;
  return getExhaustiveCost(text, width, options, {
    ...exhaustive,
    pass: isEmergency ? "overflow" : "emergency",
  });
};

describe("optional hyphenation", () => {
  it("matches exhaustive partitions including shaping, adjacency costs, and both fitting passes", () => {
    const random = createRandom(17);
    for (let caseIndex = 0; caseIndex < 100; caseIndex++) {
      const text = Array.from({ length: 2 + (caseIndex % 3) }, () =>
        "a".repeat(3 + Math.floor(random() * 7)),
      ).join(" ");
      const width = 30 + random() * 150;
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        letterSpacing: random(),
        shrink: random(),
      };
      const hyphenated = addHyphenation(prepare(text, measureKerned), split, measureKerned);
      const measureOptical: MeasureOptical | undefined =
        caseIndex % 3
          ? undefined
          : (piece, index) => ({
              start: 0.3 * (piece.charCodeAt(0) % 5) + index * 0.1,
              end: piece.endsWith("-") ? 2.5 : 0.4 * index,
            });
      const prepared = measureOptical ? addOpticalMargins(hyphenated, measureOptical) : hyphenated;
      const result = breakLines(prepared, width, options);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(text, width, options, { measureOptical }),
        5,
      );
      let source = "";
      for (const [lineIndex, line] of result.lines.entries()) {
        const visible = getLineText(prepared, line);
        if (lineIndex && !result.lines[lineIndex - 1].isHyphenated) source += " ";
        source += line.isHyphenated ? visible.slice(0, -1) : visible;
        expect(line.naturalWidth).toBeCloseTo(measureKerned(visible), 8);
        expect(Math.abs(line.letterSpacing)).toBeLessThanOrEqual(options.letterSpacing + 1e-9);
        expect(line.wordSpacing).toBeGreaterThanOrEqual(-4 * options.shrink - 1e-9);
        if (!line.isLast || line.naturalWidth > width + line.endHang + line.startHang) {
          expect(
            line.naturalWidth +
              line.wordSpacing * (line.end - line.start - 1) +
              line.letterSpacing * [...visible].length +
              line.residual,
          ).toBeCloseTo(width + line.endHang + line.startHang, 7);
        }
      }
      expect(source).toBe(text);
    }
  });

  it("matches exhaustive partitions when hyphenated lines change script", () => {
    const random = createRandom(31);
    const words = ["مرحبا", "كتاب", "abcdef", "1948", "2019", "abcعربي", "عربي123"];
    for (let caseIndex = 0; caseIndex < 100; caseIndex++) {
      const text = Array.from(
        { length: 2 + (caseIndex % 3) },
        () => words[Math.floor(random() * words.length)],
      ).join(" ");
      const width = 30 + random() * 150;
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        letterSpacing: random() * 3,
        shrink: random(),
      };
      const prepared = addHyphenation(prepare(text, measureKerned), split, measureKerned);
      expect(breakLines(prepared, width, options).demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(text, width, options),
        5,
      );
    }
  });

  it("matches exhaustive partitions with exactly the requested number of lines", () => {
    const random = createRandom(23);
    for (let caseIndex = 0; caseIndex < 60; caseIndex++) {
      const text = Array.from({ length: 2 + (caseIndex % 3) }, () =>
        "a".repeat(3 + Math.floor(random() * 7)),
      ).join(" ");
      const width = 30 + random() * 150;
      const prepared = addHyphenation(prepare(text, measureKerned), split, measureKerned);
      const breaks =
        prepared.words.length +
        (prepared.hyphenation ?? []).reduce(
          (total, fragments) => total + (fragments ? fragments.offsets.length - 2 : 0),
          0,
        );
      const count = 1 + Math.floor(random() * Math.min(5, breaks));
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        letterSpacing: random(),
        shrink: random(),
      };
      const result = breakLines(prepared, width, { ...options, lineCount: count });
      expect(result.lines.length, `case ${caseIndex}`).toBe(count);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(text, width, options, { count }),
        5,
      );
    }
  });

  it("can split one word on successive lines and retains exact source offsets", () => {
    const prepared = addHyphenation(
      prepare("abcdefghijklmnopqr", measureKerned),
      split,
      measureKerned,
    );
    const result = breakLines(prepared, 56, { letterSpacing: 0 });
    expect(result.lines.map((line) => getLineText(prepared, line))).toEqual([
      "abcdef-",
      "ghijkl-",
      "mnopqr",
    ]);
    expect(result.lines.map((line) => [line.startOffset ?? 0, line.endOffset ?? 18])).toEqual([
      [0, 6],
      [6, 12],
      [12, 18],
    ]);
    expect(result.lines.every((line) => line.residual === 0)).toBe(true);
    expect(result.lines.map((line) => line.demerits)).toEqual([1 + 50, 1 + 50 + 200, 1 + 200]);
  });

  it("retains whole-word choices and reuses all fragment measurements across solves", () => {
    const original = prepare("aaa bbbbbbb ccc", measureKerned);
    const unchanged = addHyphenation(original, (word) => [word], measureKerned);
    expect(breakLines(unchanged, 70)).toEqual(breakLines(original, 70));
    let calls = 0;
    const prepared = addHyphenation(original, split, (text) => {
      calls++;
      return measureKerned(text);
    });
    const measured = calls;
    expect(breakLines(prepared, 500).lines.map((line) => getLineText(prepared, line))).toEqual([
      "aaa bbbbbbb ccc",
    ]);
    breakLines(prepared, 80);
    breakLines(prepared, 120);
    expect(calls).toBe(measured);
    expect(prepared.words).toEqual(original.words);
  });

  it("rejects corrupt word partitions and grapheme splits, preserving NBSP tokens", () => {
    expect(() =>
      addHyphenation(prepare("word", measureKerned), () => ["wrong"], measureKerned),
    ).toThrow(RangeError);
    expect(() =>
      addHyphenation(prepare("word", measureKerned), () => ["", "word"], measureKerned),
    ).toThrow(RangeError);
    expect(() =>
      addHyphenation(prepare("a\u0301bc", measureKerned), () => ["a", "\u0301bc"], measureKerned),
    ).toThrow(RangeError);
    expect(() => addHyphenation(prepare("abcdef", measureKerned), split, () => NaN)).toThrow(
      RangeError,
    );
    const prepared = addHyphenation(
      prepare("10\u00a0km", measureKerned),
      () => {
        throw new Error("Must stay indivisible");
      },
      measureKerned,
    );
    expect(prepared.hyphenation).toEqual([undefined]);
  });

  it("breaks at soft hyphens with a generated hyphen, and prefers them to the dictionary", () => {
    const word = "in\u00adcom\u00adpre\u00adhen\u00adsi\u00adble";
    const prepared = addHyphenation(
      prepare(`an ${word} idea`, measureKerned),
      split,
      measureKerned,
    );
    expect(prepared.hyphenation?.[1]?.offsets).toEqual([0, 3, 7, 11, 15, 18, word.length]);
    expect(prepared.hyphenation?.[1]?.isExplicit).toBeUndefined();
    const layout = breakLines(prepared, 60, { letterSpacing: 0 });
    const hyphenated = layout.lines.filter((line) => line.isHyphenated);
    expect(hyphenated.length).toBeGreaterThan(0);
    for (const line of hyphenated) expect(getLineText(prepared, line)).toMatch(/\u00ad-$/u);
  });

  it("adds TeX's consecutive and final hyphen demerits after source hyphens too", () => {
    const explicit = breakLines(prepare("aaaa-bbbb-cccc-dddd", measureKerned), 44, {
      letterSpacing: 0,
    });
    const generated = breakLines(
      addHyphenation(
        prepare("aaaabbbbccccdddd", measureKerned),
        (word) => word.match(/.{4}/g) ?? [],
        measureKerned,
      ),
      44,
      { letterSpacing: 0 },
    );
    expect(explicit.lines).toHaveLength(4);
    expect(generated.lines).toHaveLength(4);
    expect(generated.demerits - explicit.demerits).toBeCloseTo(3 * 30, 6);
  });
});
