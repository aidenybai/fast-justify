import { expect, it } from "vite-plus/test";
import { getLineText, breakLines } from "../src/index";
import { compileStatic } from "../src/static";
import { mobileArticle } from "./fixtures/mobile-article";

it.each([false, true])(
  "does not prefer eightfold mobile spaces (dictionary breaks: %s)",
  (isHyphenated) => {
    const lines = breakLines(
      { ...mobileArticle, hyphenation: isHyphenated ? mobileArticle.hyphenation : undefined },
      350,
    ).lines;
    expect(getLineText(mobileArticle, lines[0])).toBe("OpenCode\u2019s environment (its models,");
    expect(mobileArticle.space + lines[0].wordSpacing + lines[0].letterSpacing).toBeLessThan(
      mobileArticle.space * 1.5,
    );
    for (const line of lines) {
      expect(mobileArticle.space + line.wordSpacing + line.letterSpacing).toBeLessThan(
        mobileArticle.space * (isHyphenated ? 3 : 3.5),
      );
      expect(Math.abs(line.residual)).toBeLessThan(0.01);
    }
  },
);

it("preserves source and exact fitting throughout the mobile width range", () => {
  for (let width = 268; width <= 448; width++) {
    const lines = breakLines(mobileArticle, width).lines;
    const source = lines
      .map((line, index) => {
        const text = getLineText(mobileArticle, line);
        return (
          (index && !lines[index - 1].endOffset ? " " : "") +
          (line.isHyphenated ? text.slice(0, -1) : text)
        );
      })
      .join("");
    expect(source).toBe(mobileArticle.words.join(" "));
    expect(lines.every((line) => Math.abs(line.residual) < 0.01)).toBe(true);
    expect(lines.at(-1)?.wordSpacing).toBeLessThanOrEqual(0);
  }
});

it("uses the same improved mobile break in statically compiled output", () => {
  const bands = compileStatic(mobileArticle, 344, 352);
  const band = bands.find((innerBand) => innerBand.min <= 350 && innerBand.max > 350);
  expect(band?.lines?.map((value) => getLineText(mobileArticle, value.line))).toEqual(
    breakLines(mobileArticle, 350).lines.map((line) => getLineText(mobileArticle, line)),
  );
  expect(band?.lines && getLineText(mobileArticle, band.lines[0].line)).toBe(
    "OpenCode\u2019s environment (its models,",
  );
});
