import { expect, it } from "vite-plus/test";
import {
  addHyphenation,
  addOpticalMargins,
  defaultOptions,
  getLineText,
  prepare,
  solve,
  type Layout,
} from "../src/index";
import { measure } from "./fixtures/measure";

const countJumps = (layout: Layout) =>
  layout.lines
    .slice(1)
    .filter((line, index) => Math.abs(line.fitness - layout.lines[index].fitness) > 1).length;

it("retains competing fitness histories and chooses a smoother complete paragraph", () => {
  const text =
    "A quiet paragraph can become much more comfortable when its lines share a reasonably even rhythm of spaces instead of alternating between very tight and very loose arrangements.";
  const prepared = prepare(text, measure);
  const independent = solve(prepared, 300, { adjacentPenalty: 0 });
  const adjacent = solve(prepared, 300);
  expect(countJumps(independent)).toBe(3);
  expect(countJumps(adjacent)).toBe(1);
  expect(adjacent.cost).toBeLessThan(
    independent.cost + countJumps(independent) * defaultOptions.adjacentPenalty,
  );
  expect(adjacent.lines.map((line) => getLineText(prepared, line)).join(" ")).toBe(text);
  expect(adjacent.lines.reduce((total, line) => total + line.cost, 0)).toBeCloseTo(
    adjacent.cost,
    8,
  );
});

it("combines measured margins with punctuation and can disable only the optical model", () => {
  const prepared = addOpticalMargins(prepare("Thus.", measure), () => ({ start: 2, end: 3 }));
  const full = solve(prepared, 100).lines[0];
  expect([full.opening, full.hanging]).toEqual([2, 8]);
  const off = solve(prepared, 100, { protrusion: 0 }).lines[0];
  expect([off.opening, off.hanging]).toEqual([0, 8]);
  const half = solve(prepared, 100, { protrusion: 0.5, hanging: 0 }).lines[0];
  expect([half.opening, half.hanging]).toEqual([1, 1.5]);
});

it("measures continuation and hyphen edges once, without dropping original word measurements", () => {
  const original = addHyphenation(
    prepare("abcdefghijklmnopqr", measure),
    (word) => word.match(/.{3}/g) ?? [],
    measure,
  );
  let calls = 0;
  const prepared = addOpticalMargins(original, (text) => {
    calls++;
    return { start: text.startsWith("a") ? 1 : 2, end: text === "-" ? 4 : 0 };
  });
  const count = calls;
  const layout = solve(prepared, 54, { tracking: 0 });
  expect(layout.lines.some((line) => line.isHyphenated)).toBe(true);
  for (const line of layout.lines) {
    expect(line.opening).toBe(line.startOffset ? 2 : 1);
    expect(line.hanging).toBe(line.isHyphenated ? 4 : 0);
  }
  solve(prepared, 100);
  solve(prepared, 250);
  expect(calls).toBe(count);
  expect(prepared.widths).toBe(original.widths);
  expect(() => addOpticalMargins(original, () => ({ start: -1, end: 0 }))).toThrow(RangeError);
  expect(() => addOpticalMargins(original, () => ({ start: 0, end: Infinity }))).toThrow(
    RangeError,
  );
  expect(() => solve(prepared, 100, { protrusion: 1.1 })).toThrow(RangeError);
});
