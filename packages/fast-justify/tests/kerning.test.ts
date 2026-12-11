import { expect, it } from "vite-plus/test";
import { addHyphenation, addKerning, getLineText, prepare, breakLines } from "../src/index";
import { measure } from "./fixtures/measure";

const measureKerned = (text: string) => (text === "o T" ? 18 : measure(text));

it("adds the kerning across each space to the lines that contain it", () => {
  const prepared = prepare("To To To", measure);
  const kerned = addKerning(prepared, measureKerned);
  expect([...(kerned.kerning ?? [])]).toEqual([0, -2, -4]);
  expect(breakLines(prepared, 200).lines[0].naturalWidth).toBe(56);
  expect(breakLines(kerned, 200).lines[0].naturalWidth).toBe(52);
  expect(
    breakLines(kerned, 36, { letterSpacing: 0 }).lines.map((line) => line.naturalWidth),
  ).toEqual([34, 16]);
});

it("keeps kerning on lines that start or end inside a word", () => {
  const prepared = addHyphenation(
    prepare("Go To Tomato", measure),
    (word) => (word === "Tomato" ? ["To", "ma", "to"] : [word]),
    measure,
  );
  const kerned = addKerning(prepared, measureKerned);
  const lines = breakLines(kerned, 60, { letterSpacing: 0 }).lines;
  expect(lines.map((line) => getLineText(kerned, line))).toEqual(["Go To To-", "mato"]);
  expect(lines[0].naturalWidth).toBe(16 + 4 + 16 + 4 + 24 - 4);
});

it("rejects a kerning measurement that isn't finite", () => {
  expect(() => addKerning(prepare("a b", measure), () => Number.NaN)).toThrow(RangeError);
});

it("adds no kerning to a paragraph without words", () => {
  const kerned = addKerning(prepare(" \r\n", measure), measureKerned);
  expect([...(kerned.kerning ?? [])]).toEqual([]);
  expect(breakLines(kerned, 100).lines).toEqual([]);
});

it("keeps the kerning on the side of a space that shares the space's style", () => {
  const calls: string[] = [];
  const kerned = addKerning(
    prepare([{ text: "To To " }, { text: "To To", style: "code" }], measure),
    (text, style) => {
      calls.push(`${text}|${style}`);
      return text === "o T" ? 18 : text === "o " ? 11 : measure(text);
    },
  );
  expect([...(kerned.kerning ?? [])]).toEqual([0, -2, -3, -5]);
  expect(calls).toContain("o T|code");
  expect(calls).toContain("o T|undefined");
  expect(new Set(calls).size).toBe(calls.length);
  const after = addKerning(
    prepare([{ text: "To" }, { text: " To", style: "code" }], measure),
    (text) => (text === " T" ? 10 : measure(text)),
  );
  expect([...(after.kerning ?? [])]).toEqual([0, -2]);
});
