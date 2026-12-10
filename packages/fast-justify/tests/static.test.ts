import { expect, it } from "vite-plus/test";
import { addHyphenation, addOpticalMargins, getLineText, prepare, breakLines } from "../src/index";
import { compileStatic } from "../src/static";
import { measure } from "./fixtures/measure";

const prepared = addOpticalMargins(
  addHyphenation(
    prepare(
      "Thus, building responsive paragraphs requires careful typesetting. Keep every source word intact.",
      measure,
    ),
    (word) => (word === "typesetting." ? ["type", "set", "ting."] : [word]),
    measure,
  ),
  () => ({ start: 1, end: 2 }),
);

it("covers every sampled measure once, coalescing identical plans without losing hyphens or source", () => {
  const bands = compileStatic(prepared, 90, 400, 0.5);
  expect(bands.length).toBeLessThan(621);
  expect(bands.some((band) => band.lines?.some((line) => line.line.isHyphenated))).toBe(true);
  for (let width = 90; width <= 400; width += 0.5) {
    const selected = bands.filter((band) => band.min <= width && band.max > width);
    expect(selected.length).toBe(1);
    const actual = selected[0].lines?.map((line) => getLineText(prepared, line.line));
    const layout = breakLines(prepared, width);
    expect(actual).toEqual(
      layout.lines.some((line) => Math.abs(line.residual) > 0.5)
        ? undefined
        : layout.lines.map((line) => getLineText(prepared, line)),
    );
  }
});

it("retains native fallback for unfit text and validates sampled ranges", () => {
  const word = prepare("Indivisible", measure);
  expect(compileStatic(word, 20, 30)).toEqual([{ min: 20, max: 31, lines: null }]);
  for (const range of [
    [0, 100, 1],
    [100, 99, 1],
    [50, 100, 0],
    [50, Infinity, 1],
    [50, 100, NaN],
    [50, 100, Number.MIN_VALUE],
  ]) {
    expect(() => compileStatic(prepared, range[0], range[1], range[2])).toThrow(RangeError);
  }
  expect(() => compileStatic(prepared, 90, 100, 1, { shrink: 2 })).toThrow(RangeError);
});
