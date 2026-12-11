import { expect, it } from "vite-plus/test";
import { addOpticalMargins, breakLines, getLineText, prepare, type Line } from "../src/index";
import { createLineCounter } from "../src/letters";
import { measure } from "./fixtures/measure";

const countLetters = createLineCounter();

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const getTarget = (line: Line) => line.width + line.endHang + line.startHang - line.residual;

const countWordLetters = (text: string) => prepare(text, measure).characters.at(-1);

it("stretches no-break spaces with word spacing, as browsers render them", () => {
  const prepared = prepare(
    "Il a dit : « Bonjour ! » puis il est parti vers la gare sans se retourner.",
    measure,
  );
  const lines = breakLines(prepared, 150, { letterSpacing: 0 }).lines.filter(
    (line) => !line.isLast && getLineText(prepared, line).includes(" "),
  );
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    const wordSpaces = getLineText(prepared, line).match(/[  ]/g)?.length ?? 0;
    expect(line.naturalWidth + line.wordSpacing * wordSpaces).toBeCloseTo(getTarget(line), 6);
  }
});

it("counts only the graphemes that browsers letter-space", () => {
  expect(countWordLetters("ab­cd ab​cd a⁠b ﻿c a‎b")).toBe(4 + 4 + 2 + 1 + 2);
  expect(countWordLetters("عربي، abc")).toBe(3);
  expect(countWordLetters("abc عربي 123")).toBe(3);
  expect(countWordLetters("«عربي» (123)")).toBe(0);
  expect(countWordLetters("123 abc")).toBe(6);
  expect(countWordLetters("ܐܒܓ ߊߋ ᠮᠣᠩ")).toBe(0);
  expect(countWordLetters("עברית ελληνικά")).toBe(5 + 8);
});

it("spaces the letters of each line as Chromium does for that line set alone", () => {
  let checked = 0;
  for (const text of [
    "مرحبا ““quoted”” ccc ddd eee fff",
    "abc عربي 1948 عربي abc 2019 مرحبا 12 abc",
    "مرح\u00adبا كتا\u00adب مرح\u00adبا كتا\u00adب",
    "aaa \u200dbbb ccc \u200dddd eee",
    "عربي \u0301bbb ccc \u0301ddd عربي",
  ]) {
    const prepared = prepare(text, measure);
    for (let width = 40; width <= 160; width += 4) {
      const layout = breakLines(prepared, width, { letterSpacing: 2, stretch: 0.1, shrink: 0.1 });
      for (const line of layout.lines.filter((innerLine) => innerLine.letterSpacing !== 0)) {
        const lineText = getLineText(prepared, line);
        const spaces = lineText.match(/[ \u00a0]/g)?.length ?? 0;
        expect(
          line.naturalWidth +
            line.wordSpacing * spaces +
            line.letterSpacing * countLetters(lineText),
          lineText,
        ).toBeCloseTo(getTarget(line), 6);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(100);
});

it("joins a word's leading combining mark to the space before it", () => {
  const prepared = prepare("aaaa ́bbb cccc dddd eeee ffff gggg hhhh", measure);
  const lines = breakLines(prepared, 110, { stretch: 0.1 }).lines.filter(
    (line) => !line.isLast && getLineText(prepared, line).includes(" ́"),
  );
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    const text = getLineText(prepared, line);
    const gaps = line.end - line.start - 1;
    const letters = [...graphemeSegmenter.segment(text)].length;
    expect(line.naturalWidth + line.wordSpacing * gaps + line.letterSpacing * letters).toBeCloseTo(
      getTarget(line),
      6,
    );
  }
});

it("hangs guillemets and low quotes, and never hangs a token twice", () => {
  const prepared = prepare('»Wort« und „Zitat“ sagt er " heute', measure);
  expect(prepared.startHangs[0]).toBe(8);
  expect(prepared.endHangs[0]).toBe(8);
  expect(prepared.startHangs[2]).toBe(8);
  expect(prepared.startHangs[5] + prepared.endHangs[5]).toBe(8);
});

it("keeps the quote allowance when optical margins are off, and caps margins at the word", () => {
  const prepared = addOpticalMargins(prepare("“Quote” here and there", measure), () => ({
    start: 1000,
    end: 1000,
  }));
  expect(prepared.startProtrusions?.[0]).toBe(56);
  expect(prepared.endProtrusions?.[1]).toBe(32);
  expect(breakLines(prepared, 200, { protrusion: 0 }).lines[0].startHang).toBeCloseTo(2.4);
});
