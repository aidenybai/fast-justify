import { describe, expect, it } from "vite-plus/test";
import {
  addHyphenation,
  addOpticalMargins,
  defaultOptions,
  getLineText,
  prepare,
  breakLines,
  type Measure,
  type Options,
  type Prepared,
} from "../src/index";
import { createLineCounter } from "../src/letters";
import { createSolver } from "../src/solve";
import { createRandom, measure } from "./fixtures/measure";

const countLetters = createLineCounter();

const TRAILING_PUNCTUATION = /[.,;:!?…’”'"»›«‹،؛؟]+$/u;
const OPENING_QUOTE = /^[“‘"'«‹»›„‚]/u;

const getExhaustiveCost = (
  prepared: Prepared,
  columnMeasure: Measure,
  options: Options,
  isEmergency = false,
  count?: number,
  isAllowingOverflow = false,
  measureLine = (start: number, end: number) => measure(prepared.words.slice(start, end).join(" ")),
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
      const natural = measureLine(start, end);
      const spaces = text.match(/[ \u00a0]/gu)?.length ?? 0;
      const suffix = TRAILING_PUNCTUATION.exec(text)?.[0] ?? "";
      const quote = OPENING_QUOTE.exec(text)?.[0] ?? "";
      const target =
        width +
        Math.max(
          measure(suffix) * options.hangPunctuation,
          (prepared.endProtrusions?.[end - 1] ?? 0) * options.protrusion,
        ) +
        Math.max(
          (prepared.startProtrusions?.[start] ?? 0) * options.protrusion,
          measure(quote) * options.hangQuotes,
        );
      const delta = end === prepared.words.length && natural <= target ? 0 : target - natural;
      const capacity =
        spaces * prepared.space * (delta < 0 ? options.shrink : options.stretch) +
        countLetters(text) * options.letterSpacing;
      const ratio = capacity ? Math.min(1, Math.abs(delta) / capacity) : 0;
      const signed = capacity ? delta / capacity : delta === 0 ? 0 : Math.sign(delta) * Infinity;
      const fitness = signed < -0.5 ? 0 : signed <= 0.5 ? 1 : signed <= 1 ? 2 : 3;
      let residual = delta - Math.sign(delta) * ratio * capacity;
      let cost = 1 + 100 * ratio ** 3;
      if (options.mode === "balanced") {
        cost =
          1 +
          100 *
            (ratio +
              Math.abs(residual) / Math.max(capacity, spaces * prepared.space, prepared.space)) **
              3;
        if (spaces) {
          const before =
            Math.sign(delta) *
            ratio *
            prepared.space *
            (delta < 0 ? options.shrink : options.stretch);
          const after = Math.max(-prepared.space * options.shrink, before + residual / spaces);
          residual -= (after - before) * spaces;
        }
      }
      if (isEmergency && delta > 0) {
        const extra = Math.min(width * 0.15, spaces * prepared.space);
        cost = 1 + 100 * (delta / Math.max(prepared.space, capacity + extra)) ** 3;
      }
      if (
        options.mode === "balanced" &&
        !isEmergency &&
        (delta > capacity * Math.cbrt(2) + 0.01 || Math.abs(residual) > 0.01)
      ) {
        continue;
      }
      if (isEmergency && !isAllowingOverflow && residual < -0.01) continue;
      if (delta < 0) cost = 1 + (cost - 1) * 2;
      if (Math.abs(residual) > 0.01) {
        cost +=
          options.mode === "balanced" && residual < 0
            ? 1e6 + 1e4 * residual ** 2
            : 10000 + 100 * residual ** 2;
      }
      if (end === prepared.words.length && start > 0) {
        const deficit = Math.max(0, width * options.lastLineFill - natural);
        const flex =
          spaces * prepared.space * options.stretch + countLetters(text) * options.letterSpacing;
        cost += Math.min(10000, 100 * (deficit / Math.max(prepared.space, flex)) ** 3);
      }
      if (start && Math.abs(fitness - previousFitness) > 1) cost += 100;
      visit(end, total + cost, fitness, lineIndex + 1);
    }
  };
  visit(0, 0, 1, 0);
  if (best < Infinity || isAllowingOverflow) return best;
  return getExhaustiveCost(prepared, columnMeasure, options, true, count, isEmergency, measureLine);
};

describe("fast-justify's layout contract", () => {
  it("matches the exhaustive optimum when the widest word fits only by hanging past the margins", () => {
    const random = createRandom(43);
    for (let caseIndex = 0; caseIndex < 400; caseIndex++) {
      const words = Array.from(
        { length: 2 + Math.floor(random() * 5) },
        (_word, index) =>
          (random() < 0.3 ? "“" : "") +
          "w".repeat(index % 2 ? 1 + Math.floor(random() * 2) : 10 + Math.floor(random() * 6)) +
          ["", ".", ",", ".”"][Math.floor(random() * 4)],
      );
      const prepared = prepare(words.join(" "), measure);
      const width = Math.max(...words.map(measure)) - Math.floor(random() * 12);
      const options: Options = {
        ...defaultOptions,
        hangQuotes: random(),
        stretch: random() * 0.5,
        shrink: random() * 0.5,
        letterSpacing: random() * 0.5,
        hangPunctuation: random(),
        lastLineFill: random(),
      };
      const fit = getExhaustiveCost(prepared, width, options);
      const emergency = getExhaustiveCost(prepared, width, options, true);
      expect(breakLines(prepared, width, options).demerits, `case ${caseIndex}`).toBeCloseTo(
        fit < Infinity
          ? fit
          : emergency < Infinity
            ? emergency
            : getExhaustiveCost(prepared, width, options, true, undefined, true),
        5,
      );
    }
  });

  it("avoids an overfull line when the widest word fits only before a narrow hyphen piece", () => {
    const prepared = addHyphenation(
      prepare("wwwwwwwwwwwwwww wwwwww wwwwwwwwwwwwww w wwwwwwwwwwwwww", measure),
      (word) => (word === "wwwwww" ? ["ww", "wwww"] : [word]),
      (text) => (text.endsWith("-") ? 0 : measure(text)),
    );
    const layout = breakLines(prepared, 112.2, { shrink: 0.875, letterSpacing: 0.5, stretch: 0.1 });
    expect(layout.lines.map((line) => getLineText(prepared, line))).toEqual([
      "wwwwwwwwwwwwwww ww-",
      "wwww",
      "wwwwwwwwwwwwww",
      "w",
      "wwwwwwwwwwwwww",
    ]);
  });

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
        hangQuotes: random(),
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: caseIndex % 10 === 0 ? 10 : random(),
        hangPunctuation: random(),
        lastLineFill: random(),
      };
      const result = breakLines(prepared, width, options);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, options),
        5,
      );
      expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
      for (const line of result.lines) {
        expect(Math.abs(line.letterSpacing)).toBeLessThanOrEqual(options.letterSpacing + 1e-9);
        expect(line.wordSpacing).toBeLessThanOrEqual(prepared.space * options.stretch + 1e-9);
        expect(line.wordSpacing).toBeGreaterThanOrEqual(-prepared.space * options.shrink - 1e-9);
        const rendered =
          line.naturalWidth +
          line.wordSpacing * (line.end - line.start - 1) +
          line.letterSpacing * Array.from(getLineText(prepared, line)).length;
        if (!line.isLast || line.naturalWidth > width + line.endHang + line.startHang) {
          expect(rendered + line.residual).toBeCloseTo(width + line.endHang + line.startHang, 6);
        }
      }
      const balanced = breakLines(prepared, width, { ...options, mode: "balanced" });
      expect(balanced.demerits, `balanced case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, { ...options, mode: "balanced" }),
        5,
      );
      expect(balanced.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
      for (const line of balanced.lines) {
        expect(Math.abs(line.letterSpacing)).toBeLessThanOrEqual(options.letterSpacing + 1e-9);
        expect(line.wordSpacing).toBeGreaterThanOrEqual(-prepared.space * options.shrink - 1e-9);
        const rendered =
          line.naturalWidth +
          line.wordSpacing * (line.end - line.start - 1) +
          line.letterSpacing * Array.from(getLineText(prepared, line)).length;
        if (!line.isLast || line.naturalWidth > width + line.endHang + line.startHang) {
          expect(rendered + line.residual).toBeCloseTo(width + line.endHang + line.startHang, 6);
        }
        if (!line.isLast && line.end - line.start > 1) {
          expect(line.residual).toBeLessThanOrEqual(1e-9);
        }
      }
    }
  });

  it("matches the exhaustive optimum when only emergency layouts fit, with loose short lines", () => {
    const random = createRandom(11);
    let looseLines = 0;
    for (let caseIndex = 0; caseIndex < 400; caseIndex++) {
      const text = Array.from({ length: 4 + Math.floor(random() * 7) }, () =>
        "w".repeat(random() < 0.25 ? 8 + Math.floor(random() * 10) : 1 + Math.floor(random() * 4)),
      ).join(" ");
      const prepared = prepare(text, measure);
      const width = 60 + Math.floor(random() * 120);
      const options: Options = {
        ...defaultOptions,
        stretch: random() * 0.4,
        shrink: random() * 0.5,
        letterSpacing: random() * 0.3,
        lastLineFill: random(),
      };
      const result = breakLines(prepared, width, options);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, options),
        5,
      );
      looseLines += result.lines.filter(
        (line) => !line.isLast && line.wordSpacing > prepared.space * options.stretch + 1e-9,
      ).length;
    }
    expect(looseLines).toBeGreaterThan(100);
  });

  it("matches the exhaustive optimum when lines start in a different script from the text before", () => {
    const random = createRandom(29);
    const words = [
      "مرحبا",
      "ك",
      "abc",
      "x",
      "1,234,567",
      "2019–2020",
      "«عربي»",
      "(12)",
      "“",
      "\u0301b",
      "\u200dccc",
      "abcعربي",
      "عربي123",
    ];
    for (let caseIndex = 0; caseIndex < 400; caseIndex++) {
      const text = Array.from(
        { length: 2 + Math.floor(random() * 8) },
        () => words[Math.floor(random() * words.length)],
      ).join(" ");
      const prepared = prepare(text, measure);
      const width = 20 + Math.floor(random() * 120);
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        stretch: random() * 0.5,
        shrink: random() * 0.3,
        letterSpacing: 0.5 + random() * 3.5,
        lastLineFill: random(),
      };
      expect(breakLines(prepared, width, options).demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, options),
        5,
      );
    }
  });

  it("keeps the optimum when earlier words lower the letter count of the line after them", () => {
    const cases: [string, number, Partial<Options>][] = [
      [
        "abc 1,234,567 ك 1,234,567 ك 1,234,567",
        78,
        { mode: "balanced", stretch: 0.3, shrink: 0.02, letterSpacing: 3.3, lastLineFill: 0.9 },
      ],
      [
        "12 x “ 2019–2020 ك 2019–2020",
        56,
        { mode: "strict", stretch: 0.06, shrink: 0.07, letterSpacing: 3, lastLineFill: 0.7 },
      ],
      [
        "( عام مرحبا ) a 1,234,567 عام",
        92,
        { mode: "strict", stretch: 0.5, shrink: 0.14, letterSpacing: 3.4, lastLineFill: 0.8 },
      ],
      [
        `${"a".repeat(35)} ${"ع".repeat(13)} 1111111111 1111111111 ${"ع".repeat(45)}`,
        320,
        { mode: "balanced", stretch: 0.1, shrink: 0.1, letterSpacing: 2, lastLineFill: 0 },
      ],
    ];
    for (const [text, width, policy] of cases) {
      const prepared = prepare(text, measure);
      const options: Options = { ...defaultOptions, ...policy };
      expect(breakLines(prepared, width, options).demerits, text).toBeCloseTo(
        getExhaustiveCost(prepared, width, options),
        5,
      );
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
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: random(),
        hangQuotes: random(),
        hangPunctuation: random(),
        lastLineFill: random(),
      };
      const result = breakLines(prepared, widths, options);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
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
    const indented = breakLines(prepared, [200 - 40, 200], { letterSpacing: 0 });
    expect(indented.lines[0].width).toBe(160);
    expect(indented.lines.slice(1).every((line) => line.width === 200)).toBe(true);
    expect(indented.lines[0].naturalWidth).toBeLessThanOrEqual(160 + indented.lines[0].endHang);
    const dropCap = breakLines(prepared, [120, 120, 200], { letterSpacing: 0 });
    expect(dropCap.lines.map((line) => line.width)).toEqual(
      [120, 120, 200, 200].slice(0, dropCap.lines.length),
    );
    expect(() => breakLines(prepared, [])).toThrow(RangeError);
    expect(() => breakLines(prepared, [100, 0])).toThrow(RangeError);
  });

  it("breaks after a source hyphen without adding a glyph, and merges dictionary breaks", () => {
    const prepared = prepare("a well-known state-of-the-art thing", measure);
    expect(prepared.hyphenation?.[1]?.offsets).toEqual([0, 5, 10]);
    expect(prepared.hyphenation?.[1]?.isExplicit).toEqual([false, true, false]);
    expect(prepared.hyphenation?.[2]?.offsets).toEqual([0, 6, 9, 13, 16]);
    expect(prepared.hyphenation?.[0]).toBeUndefined();
    const narrow = breakLines(prepared, 60, { letterSpacing: 0 });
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
    const tiny = breakLines(long, 60, { letterSpacing: 0 });
    expect(tiny.lines.map((line) => getLineText(long, line))).toEqual(["abc-", "def-", "ghijkl"]);
    expect(tiny.lines.map((line) => line.isHyphenated)).toEqual([false, true, false]);
    expect(tiny.lines.map((line) => line.naturalWidth)).toEqual([32, 32, 48]);
  });

  it("finishes loose lines and modest overflow without stretching ragged endings", () => {
    const prepared = prepare("aaa bbb ccccccc", measure);
    const strict = breakLines(prepared, 70, { mode: "strict", letterSpacing: 0 });
    const balanced = breakLines(prepared, 70, { letterSpacing: 0 });
    expect(strict.lines[0].residual).toBeGreaterThan(0);
    expect(balanced.lines[0].residual).toBe(0);
    expect(balanced.lines[0].isRelaxed).toBe(true);
    expect(balanced.lines.at(-1)?.wordSpacing).toBe(0);
    const tight = prepare("aaa bbb", measure);
    expect(breakLines(tight, 50, { mode: "strict", letterSpacing: 0 }).lines[0].residual).toBe(-1);
    const finished = breakLines(tight, 50, { letterSpacing: 0, shrink: 0.5 }).lines[0];
    expect(finished.wordSpacing).toBe(-2);
    expect(finished.residual).toBe(0);
    expect(finished.letterSpacing).toBeCloseTo(0);
  });

  it("matches the exhaustive optimum when runs give gaps different widths", () => {
    const random = createRandom(7);
    const measureStyled = (text: string, style?: string) =>
      [...text].reduce(
        (width, character) =>
          width + (character === " " ? (style === "wide" ? 7 : 3) : style === "wide" ? 9 : 8),
        0,
      );
    for (let caseIndex = 0; caseIndex < 400; caseIndex++) {
      const words = Array.from({ length: 2 + Math.floor(random() * 7) }, () =>
        "w".repeat(1 + Math.floor(random() * 12)),
      );
      const styles = words.map(() => (random() < 0.4 ? "wide" : undefined));
      const prepared = prepare(
        words.map((word, index) => ({
          text: index < words.length - 1 ? `${word} ` : word,
          style: styles[index],
        })),
        measureStyled,
      );
      const measureLine = (start: number, end: number) => {
        let width = 0;
        for (let index = start; index < end; index++) {
          width += measureStyled(words[index], styles[index]);
          if (index < end - 1) width += measureStyled(" ", styles[index]);
        }
        return width;
      };
      const width = 20 + Math.floor(random() * 200);
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: random(),
      };
      expect(breakLines(prepared, width, options).demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, options, false, undefined, false, measureLine),
        5,
      );
    }
  });

  it("matches the exhaustive optimum when spaces inside words stretch, from unbreakable runs and no-break spaces", () => {
    const random = createRandom(11);
    for (let caseIndex = 0; caseIndex < 400; caseIndex++) {
      const tokens = Array.from({ length: 2 + Math.floor(random() * 7) }, () => {
        const word = () => "w".repeat(1 + Math.floor(random() * 9));
        const kind = random();
        return kind < 0.3
          ? { kind: "unbreakable" as const, text: `${word()} ${word()}` }
          : { text: kind < 0.45 ? `${word()}\u00a0${word()}` : word() };
      });
      const prepared = prepare(
        tokens.flatMap((token, index) => (index > 0 ? [{ text: " " }, token] : [token])),
        measure,
      );
      const width = 20 + Math.floor(random() * 240);
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: caseIndex % 10 === 0 ? 10 : random(),
        lastLineFill: random(),
      };
      expect(breakLines(prepared, width, options).demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, width, options),
        5,
      );
    }
  });

  it("keeps the exhaustive optimum when one solver sets a paragraph at width after width", () => {
    const random = createRandom(29);
    for (let caseIndex = 0; caseIndex < 80; caseIndex++) {
      const text = Array.from(
        { length: 2 + Math.floor(random() * 8) },
        () =>
          (random() < 0.15 ? "“" : "") +
          "w".repeat(1 + Math.floor(random() * (random() < 0.3 ? 30 : 12))) +
          ["", "", ".", ","][Math.floor(random() * 4)],
      ).join(" ");
      const prepared = prepare(text, measure);
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: caseIndex % 10 === 0 ? 10 : random(),
        hangQuotes: random(),
        hangPunctuation: random(),
        lastLineFill: random(),
      };
      const solveAt = createSolver(prepared, options);
      const step = (random() < 0.5 ? -1 : 1) * (0.5 + random() * 8);
      let width = 20 + Math.floor(random() * 260);
      for (let solveIndex = 0; solveIndex < 12; solveIndex++) {
        const widths = solveIndex % 5 === 4 ? [width, 20 + Math.floor(random() * 260)] : [width];
        expect(solveAt(widths).demerits, `case ${caseIndex}, width ${widths}`).toBeCloseTo(
          getExhaustiveCost(prepared, widths, options),
          5,
        );
        width = solveIndex % 4 === 3 ? 20 + Math.floor(random() * 260) : Math.max(10, width + step);
      }
    }
  });

  it("sets a line past the margin only when every layout has to", () => {
    const prepared = prepare(`a ${"b".repeat(37)} c`, measure);
    const layout = breakLines(prepared, 300, { letterSpacing: 0 });
    expect(layout.lines.map((line) => getLineText(prepared, line))).toEqual([
      "a",
      "b".repeat(37),
      "c",
    ]);
    expect(layout.lines.every((line) => line.residual >= -0.01)).toBe(true);
  });

  it("reports unavoidable overflow without breaking or losing a word", () => {
    const prepared = prepare("tiny extraordinarilylongword tiny", measure);
    const result = breakLines(prepared, 40, { letterSpacing: 0 });
    expect(result.lines.some((line) => line.residual < 0)).toBe(true);
    expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(
      prepared.words.join(" "),
    );
  });

  it("hangs a measured period without expanding its letters or counting optical credit as overflow", () => {
    const prepared = prepare("word.", measure);
    const off = breakLines(prepared, 32, { letterSpacing: 0, hangPunctuation: 0 }).lines[0];
    const half = breakLines(prepared, 32, { letterSpacing: 0, hangPunctuation: 0.5 }).lines[0];
    const full = breakLines(prepared, 32, { letterSpacing: 0, hangPunctuation: 1 }).lines[0];
    expect([off.residual, half.residual, full.residual]).toEqual([-8, -4, 0]);
    expect(full.endHang).toBe(8);
    expect(full.naturalWidth).toBe(40);
    expect(full.wordSpacing).toBe(0);
    expect(getLineText(prepared, full)).toBe("word.");
  });

  it("only credits trailing punctuation, including a closing quote, and leaves ragged endings natural", () => {
    const prepared = prepare("“one” can’t v1.2 done.”", measure);
    expect([...prepared.endHangs]).toEqual([8, 0, 0, 16]);
    const line = breakLines(prepared, 1000).lines[0];
    expect(line.wordSpacing).toBe(0);
    expect(line.letterSpacing).toBe(0);
    expect(line.residual).toBe(0);
  });

  it("keeps nonbreaking spaces inside a token and collapses ordinary whitespace", () => {
    const prepared = prepare("  walk\t10\u00a0km\n today  ", measure);
    expect(prepared.words).toEqual(["walk", "10\u00a0km", "today"]);
    expect(
      breakLines(prepared, 20)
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
    breakLines(prepared, 40);
    breakLines(prepared, 100);
    breakLines(prepared, 80, { stretch: 1 });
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
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: random(),
        lastLineFill: random(),
      };
      const result = breakLines(prepared, widths, { ...options, lineCount: count });
      expect(result.lines.length, `case ${caseIndex}`).toBe(count);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
        getExhaustiveCost(prepared, widths, options, false, count),
        5,
      );
      expect(result.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
    }
  });

  it("finds the exhaustive optimum among layouts with as many lines as the ragged paragraph", () => {
    const random = createRandom(37);
    for (let caseIndex = 0; caseIndex < 300; caseIndex++) {
      const text = Array.from(
        { length: 2 + Math.floor(random() * 8) },
        () =>
          "w".repeat(1 + Math.floor(random() * 12)) + ["", "", ".", ","][Math.floor(random() * 4)],
      ).join(" ");
      const prepared = prepare(text, measure);
      const widths =
        caseIndex % 4
          ? 15 + Math.floor(random() * 120)
          : Array.from({ length: 2 }, () => 15 + Math.floor(random() * 120));
      const options: Options = {
        ...defaultOptions,
        mode: caseIndex % 2 ? "strict" : "balanced",
        stretch: random() * 2,
        shrink: random(),
        letterSpacing: random(),
        lastLineFill: random(),
      };
      const result = breakLines(prepared, widths, { ...options, lineCount: "ragged" });
      const count = result.lines.length;
      const fit = getExhaustiveCost(prepared, widths, options, false, count);
      const emergency = getExhaustiveCost(prepared, widths, options, true, count);
      expect(result.demerits, `case ${caseIndex}`).toBeCloseTo(
        fit < Infinity
          ? fit
          : emergency < Infinity
            ? emergency
            : getExhaustiveCost(prepared, widths, options, true, count, true),
        5,
      );
    }
  });

  it("keeps the search small when a long narrow paragraph keeps its ragged line count", () => {
    const random = createRandom(5);
    const text = Array.from({ length: 300 }, () => "w".repeat(1 + Math.floor(random() * 10))).join(
      " ",
    );
    const layout = breakLines(prepare(text, measure), 120, {
      mode: "strict",
      lineCount: "ragged",
    });
    expect(layout.lines).toHaveLength(141);
    expect(layout.candidates).toBeLessThan(20000);
  });

  it("keeps a paragraph's ragged line count, reporting spacing for the width it renders at", () => {
    const text =
      "Justice picks every break in a paragraph together, so a justified paragraph can need fewer lines than the same text set ragged, which moves everything below it on the page.";
    const prepared = prepare(text, measure);
    const width = 320;
    const free = breakLines(prepared, width, { letterSpacing: 0 });
    const ragged = breakLines(prepared, width, { letterSpacing: 0, lineCount: "ragged" });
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
    expect(breakLines(prepared, width, { letterSpacing: 0, lineCount: count }).lines).toEqual(
      ragged.lines,
    );
    for (const line of ragged.lines.slice(0, -1)) {
      expect(line.width).toBe(width);
      expect(line.residual).toBe(0);
      expect(line.naturalWidth + line.wordSpacing * (line.end - line.start - 1)).toBeCloseTo(
        width + line.endHang + line.startHang,
        8,
      );
    }
    expect(breakLines(prepared, width, { lineCount: 1000 })).toEqual(breakLines(prepared, width));
    for (const lines of [0, -1, 1.5, NaN, "loose"]) {
      // @ts-expect-error -- an invalid line count
      expect(() => breakLines(prepared, width, { lineCount: lines })).toThrow(RangeError);
    }
  });

  it("rejects null options instead of using the defaults", () => {
    const prepared = prepare("one two three", measure);
    for (const policy of [
      { stretch: null },
      { shrink: null },
      { mode: null },
      { letterSpacing: null },
      { hangPunctuation: null },
      { hangQuotes: null },
      { protrusion: null },
      { lastLineFill: null },
      { lineCount: null },
    ]) {
      // @ts-expect-error -- null is not an option value
      expect(() => breakLines(prepared, 100, policy)).toThrow(RangeError);
    }
  });

  it("handles empty paragraphs and rejects invalid dimensions or policies", () => {
    const prepared = prepare(" \n\t", measure);
    expect(breakLines(prepared, 100)).toEqual({ lines: [], demerits: 0, candidates: 0 });
    for (const width of [0, -1, Infinity, NaN]) {
      expect(() => breakLines(prepared, width)).toThrow(RangeError);
    }
    expect(() => breakLines(prepared, 100, { shrink: 2 })).toThrow(RangeError);
    expect(() => breakLines(prepared, 100, { letterSpacing: -1 })).toThrow(RangeError);
    expect(() => breakLines(prepared, 100, { hangPunctuation: 1.1 })).toThrow(RangeError);
    expect(() => prepare("word", () => NaN)).toThrow(RangeError);
    expect(() => breakLines(prepared, 100, { ...defaultOptions, lastLineFill: NaN })).toThrow(
      RangeError,
    );
    const misspelled: Partial<Options> = {};
    Reflect.set(misspelled, "strech", 2);
    expect(() => breakLines(prepared, 100, misspelled)).toThrow("Unknown option: strech");
  });

  it("rejects measurements too large to score", () => {
    expect(() => prepare("a b", () => 1e308)).toThrow(RangeError);
    expect(() => breakLines(prepare("aa bb cc dd", measure), 1e110, { lineCount: 3 })).toThrow(
      RangeError,
    );
  });

  it("counts ragged lines with the breaks after source hyphens", () => {
    const prepared = prepare("aaaaaa-bbbbbb", measure);
    expect(breakLines(prepared, 60, { lineCount: "ragged", letterSpacing: 0 }).lines).toHaveLength(
      2,
    );
  });

  it("keeps every kind of no-break space whole", () => {
    for (const space of ["\u00a0", "\u2007", "\u202f"]) {
      const prepared = prepare(`10${space}km-long road`, measure);
      expect(prepared.hyphenation).toBeUndefined();
      expect(
        addHyphenation(prepared, (word) => [...word], measure).hyphenation?.[0],
      ).toBeUndefined();
    }
  });
});
