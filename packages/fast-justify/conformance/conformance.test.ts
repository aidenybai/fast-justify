import { afterAll, describe, inject, it } from "vite-plus/test";
import { commands } from "vite-plus/test/browser";
import { corpora } from "../bench/corpora";
import { hyphenate } from "../src/english";
import { addHyphenation, addKerning, prepare, breakLines } from "../src/index";
import { getCatalogFonts, pinnedFonts, type Font } from "./fonts";
import { createHost, getMeasure, getRows, type Case } from "./measure";

interface FontReport {
  id: string;
  lines: number;
  median: number;
  p99: number;
  max: number;
}

const FONT_SIZE = 18;
const WIDTHS = [280, 360, 520, 680];
const TOLERANCE = 0.25;
const PARAGRAPHS = corpora.flatMap((corpus) => corpus.paragraphs.slice(0, 2));
const FONT_SET = inject("conformanceFonts");

const getCases = (measure: (text: string) => number) =>
  PARAGRAPHS.flatMap((paragraph) => {
    const prepared = addKerning(prepare(paragraph, measure), measure);
    const hyphenated = addHyphenation(prepared, hyphenate, measure);
    return [prepared, hyphenated].flatMap((innerPrepared) =>
      WIDTHS.map((width): Case => ({
        prepared: innerPrepared,
        lines: breakLines(innerPrepared, width).lines,
      })),
    );
  });

const loadFont = async (font: Font) => {
  const face = new FontFace(`conformance-${font.id}`, `url(${font.url})`);
  document.fonts.add(await face.load());
  return face.family;
};

const fonts = FONT_SET === "catalog" ? await getCatalogFonts() : pinnedFonts;
const reports: FontReport[] = [];

afterAll(async () => {
  reports.sort((left, right) => right.max - left.max);
  await commands.writeFile(
    `conformance/results/${FONT_SET}.json`,
    `${JSON.stringify(reports, undefined, 2)}\n`,
  );
});

describe.concurrent("rendered lines match predicted widths", () => {
  for (const font of fonts) {
    it(font.id, async (context) => {
      const host = createHost(`font:${FONT_SIZE}px/1 "${await loadFont(font)}"`);
      const measure = getMeasure(host, (recordText) => {
        for (const paragraph of PARAGRAPHS) {
          addKerning(
            addHyphenation(prepare(paragraph, recordText), hyphenate, recordText),
            recordText,
          );
        }
      });
      const errors = Float64Array.from(getRows(host, getCases(measure)), (row) =>
        Math.abs(row.error),
      ).sort();
      host.element.remove();
      const report = {
        id: font.id,
        lines: errors.length,
        median: errors[Math.floor(errors.length / 2)],
        p99: errors[Math.floor(errors.length * 0.99)],
        max: errors[errors.length - 1],
      };
      reports.push(report);
      context.expect(report.max).toBeLessThanOrEqual(TOLERANCE);
    });
  }
});
