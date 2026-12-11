import { afterAll, beforeAll, describe, inject, it } from "vite-plus/test";
import { commands } from "vite-plus/test/browser";
import { corpora } from "../bench/corpora";
import { hyphenate } from "../src/english";
import { addHyphenation, addKerning, prepare, breakLines, type Run } from "../src/index";
import { compileStatic, renderStatic } from "../src/static";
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
const TAILWIND_PREFLIGHT =
  "@layer base{[hidden]:where(:not([hidden=until-found])){display:none!important}}";
const PARAGRAPHS = corpora.flatMap((corpus) => corpus.paragraphs.slice(0, 2));
const FONT_SET = inject("conformanceFonts");
const CODE_PADDING = 6;
const CODE_WORDS = PARAGRAPHS[0].split(/\s+/u);
const STATIC_PARAGRAPHS: { title: string; runs: Run<"code">[] }[] = [
  { title: "", runs: [{ text: PARAGRAPHS[0] }] },
  {
    title: " with inline code",
    runs: [
      { text: `${CODE_WORDS.slice(0, 6).join(" ")} ` },
      {
        kind: "unbreakable",
        text: CODE_WORDS.slice(6, 9).join(" "),
        style: "code",
        startEdge: CODE_PADDING,
        endEdge: CODE_PADDING,
      },
      { text: ` ${CODE_WORDS.slice(9).join(" ")}` },
    ],
  },
];

const renderCode = (html: string, style: "code" | undefined) =>
  style === "code"
    ? `<code style="font:inherit;white-space:nowrap;padding:0 ${CODE_PADDING}px">${html}</code>`
    : html;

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

describe.concurrent("static HTML fits every line to its container", () => {
  beforeAll(() => {
    const preflight = document.createElement("style");
    preflight.textContent = TAILWIND_PREFLIGHT;
    document.head.append(preflight);
  });
  for (const font of fonts) {
    for (const staticParagraph of STATIC_PARAGRAPHS) {
      it(`${font.id}${staticParagraph.title}`, async (context) => {
        const family = await loadFont(font);
        const host = createHost(`font:${FONT_SIZE}px/1 "${family}"`);
        const prepareParagraph = (measure: (text: string) => number) =>
          addKerning(
            addHyphenation(prepare(staticParagraph.runs, measure), hyphenate, measure),
            measure,
          );
        const measure = getMeasure(host, prepareParagraph);
        host.element.remove();
        const prepared = prepareParagraph(measure);
        const paragraph = document.createElement("p");
        paragraph.style.cssText = `margin:0;font:${FONT_SIZE}px/1 "${family}"`;
        paragraph.innerHTML = renderStatic(prepared, WIDTHS[0], WIDTHS[3], {
          renderRun: renderCode,
        });
        document.body.append(paragraph);
        const getShown = () => [...paragraph.children].filter((child) => child.checkVisibility());
        paragraph.style.width = `${WIDTHS[0] - 40}px`;
        context.expect(getShown()).toEqual([paragraph.lastElementChild]);
        for (const band of compileStatic(prepared, WIDTHS[0], WIDTHS[3])) {
          for (const width of [band.min + 0.25, band.max - 0.25]) {
            paragraph.style.width = `${width}px`;
            const shown = getShown();
            context.expect(shown.length).toBe(1);
            if (band.lines === null) {
              context.expect(shown[0]).toBe(paragraph.lastElementChild);
              continue;
            }
            const lines = [...shown[0].children].filter((line) => line instanceof HTMLElement);
            context.expect(lines.length).toBe(band.lines.length);
            for (const line of lines) line.style.width = "max-content";
            const left = paragraph.getBoundingClientRect().left;
            for (const [index, innerLine] of band.lines.entries()) {
              const error =
                lines[index].getBoundingClientRect().right - left - innerLine.line.endHang - width;
              context
                .expect(innerLine.line.isLast ? Math.max(error, 0) : Math.abs(error))
                .toBeLessThanOrEqual(TOLERANCE);
            }
          }
        }
        paragraph.remove();
      });
    }
  }
});
