import texLinebreak from "tex-linebreak";
import texLinebreak2 from "tex-linebreak2";
import { describe, test } from "vite-plus/test";
import { hyphenate } from "../src/english";
import { addHyphenation, prepare, breakLines } from "../src/index";
import { corpora, measure } from "./corpora";

const justice = await import("@kitlangton/justice");
const justiceEnglish = await import("@kitlangton/justice/english");

const WIDTHS = [343, 600, 900];
const RUN_OPTIONS = { iterations: 10, time: 1000 };

const getTexLinebreak2Items = (paragraph: string) =>
  new texLinebreak2.TexLinebreak(paragraph, { lineWidth: WIDTHS[0], measureFn: measure }).items;

for (const corpus of corpora) {
  const paragraphs = corpus.paragraphs;
  const fastJustify = paragraphs.map((paragraph) => prepare(paragraph, measure));
  const fastJustifyHyphenated = fastJustify.map((paragraph) =>
    addHyphenation(paragraph, hyphenate, measure),
  );
  const justicePrepared = paragraphs.map((paragraph) => justice.prepare(paragraph, measure));
  const justiceHyphenated = justicePrepared.map((paragraph) =>
    justice.withHyphenation(paragraph, justiceEnglish.hyphenate, measure),
  );
  const texItems = paragraphs.map((paragraph) =>
    texLinebreak.layoutItemsFromString(paragraph, measure),
  );
  const texHyphenatedItems = paragraphs.map((paragraph) =>
    texLinebreak.layoutItemsFromString(paragraph, measure, hyphenate),
  );
  const tex2Items = paragraphs.map(getTexLinebreak2Items);

  describe(corpus.id, () => {
    test("prepare", async (context) => {
      await context.bench.compare(
        context.bench("fast-justify", () => {
          for (const paragraph of paragraphs) prepare(paragraph, measure);
        }),
        context.bench("Justice", () => {
          for (const paragraph of paragraphs) justice.prepare(paragraph, measure);
        }),
        context.bench("tex-linebreak", () => {
          for (const paragraph of paragraphs)
            texLinebreak.layoutItemsFromString(paragraph, measure);
        }),
        context.bench("tex-linebreak2", () => {
          for (const paragraph of paragraphs) getTexLinebreak2Items(paragraph);
        }),
        RUN_OPTIONS,
      );
    });

    test("solve whole words at 343, 600 and 900px", async (context) => {
      await context.bench.compare(
        context.bench("fast-justify", () => {
          for (const paragraph of fastJustify)
            for (const width of WIDTHS) breakLines(paragraph, width);
        }),
        context.bench("Justice", () => {
          for (const paragraph of justicePrepared) {
            for (const width of WIDTHS) justice.solve(paragraph, width);
          }
        }),
        context.bench("tex-linebreak", () => {
          for (const items of texItems)
            for (const width of WIDTHS) texLinebreak.breakLines(items, width);
        }),
        context.bench("tex-linebreak2", () => {
          for (const items of tex2Items) {
            for (const width of WIDTHS) {
              texLinebreak2.breakLines(items, { lineWidth: width, measureFn: measure });
            }
          }
        }),
        RUN_OPTIONS,
      );
    });

    test("solve with English hyphenation at 343, 600 and 900px", async (context) => {
      await context.bench.compare(
        context.bench("fast-justify", () => {
          for (const paragraph of fastJustifyHyphenated) {
            for (const width of WIDTHS) breakLines(paragraph, width);
          }
        }),
        context.bench("Justice", () => {
          for (const paragraph of justiceHyphenated) {
            for (const width of WIDTHS) justice.solve(paragraph, width);
          }
        }),
        context.bench("tex-linebreak", () => {
          for (const items of texHyphenatedItems) {
            for (const width of WIDTHS) texLinebreak.breakLines(items, width);
          }
        }),
        RUN_OPTIONS,
      );
    });
  });
}
