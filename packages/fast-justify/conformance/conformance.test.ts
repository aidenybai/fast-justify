import { afterAll, describe, inject, it } from "vite-plus/test";
import { commands } from "vite-plus/test/browser";
import { corpora } from "../bench/corpora";
import { hyphenate } from "../src/english";
import {
  addHyphenation,
  addKerning,
  getLineText,
  prepare,
  solve,
  type Line,
  type Prepared,
} from "../src/index";
import { countGraphemes } from "../src/prepare";
import { getCatalogFonts, pinnedFonts, type Font } from "./fonts";

interface Case {
  prepared: Prepared;
  lines: Line[];
}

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

const createHost = (family: string) => {
  const host = document.createElement("div");
  host.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;font:${FONT_SIZE}px/1 "${family}";font-kerning:normal;font-variant-ligatures:none;white-space:pre`;
  document.body.append(host);
  return host;
};

const measureTexts = (host: HTMLElement, texts: string[]) => {
  const uniqueTexts = [...new Set(texts)];
  const spans = uniqueTexts.map((text) => {
    const span = document.createElement("span");
    span.style.cssText = "display:block;width:max-content";
    span.textContent = text;
    return span;
  });
  host.replaceChildren(...spans);
  const widthsByText = new Map(
    uniqueTexts.map((text, index) => [text, spans[index].getBoundingClientRect().width]),
  );
  host.replaceChildren();
  return widthsByText;
};

const getMeasure = (host: HTMLElement) => {
  const requestedTexts: string[] = [];
  const recordText = (text: string) => {
    requestedTexts.push(text);
    return 1;
  };
  for (const paragraph of PARAGRAPHS) {
    addKerning(addHyphenation(prepare(paragraph, recordText), hyphenate, recordText), recordText);
  }
  const widthsByText = measureTexts(host, requestedTexts);
  return (text: string) => {
    const width = widthsByText.get(text);
    if (width === undefined) throw new Error(`Unmeasured text: ${text}`);
    return width;
  };
};

const getCases = (measure: (text: string) => number) =>
  PARAGRAPHS.flatMap((paragraph) => {
    const prepared = addKerning(prepare(paragraph, measure), measure);
    const hyphenated = addHyphenation(prepared, hyphenate, measure);
    return [prepared, hyphenated].flatMap((innerPrepared) =>
      WIDTHS.map((width): Case => ({
        prepared: innerPrepared,
        lines: solve(innerPrepared, width).lines,
      })),
    );
  });

const getErrors = (host: HTMLElement, cases: Case[]) => {
  const rows = cases.flatMap((innerCase) =>
    innerCase.lines.map((line) => {
      const text = getLineText(innerCase.prepared, line);
      const element = document.createElement("div");
      element.style.cssText = `width:max-content;word-spacing:${line.wordSpacing}px;letter-spacing:${line.tracking}px`;
      element.textContent = text;
      const gaps = line.end - line.start - 1;
      return {
        element,
        predicted: line.natural + gaps * line.wordSpacing + countGraphemes(text) * line.tracking,
      };
    }),
  );
  host.replaceChildren(...rows.map((row) => row.element));
  const errors = Float64Array.from(rows, (row) =>
    Math.abs(row.element.getBoundingClientRect().width - row.predicted),
  ).sort();
  host.replaceChildren();
  return errors;
};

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
      const host = createHost(await loadFont(font));
      const errors = getErrors(host, getCases(getMeasure(host)));
      host.remove();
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
