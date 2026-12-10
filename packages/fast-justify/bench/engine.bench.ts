import { describe, test } from "vite-plus/test";
import { hyphenate } from "../src/english";
import { addHyphenation, prepare, breakLines } from "../src/index";
import { compileStatic } from "../src/static";
import { corpora, measure } from "./corpora";

const WIDTHS = [343, 600, 900];
const RUN_OPTIONS = { iterations: 10, time: 1000 };
const preparedCorpora = corpora.map((corpus) => {
  const prepared = corpus.paragraphs.map((paragraph) => prepare(paragraph, measure));
  return {
    id: corpus.id,
    paragraphs: corpus.paragraphs,
    prepared,
    hyphenated: prepared.map((paragraph) => addHyphenation(paragraph, hyphenate, measure)),
  };
});

describe("prepare", () => {
  for (const corpus of preparedCorpora) {
    test(corpus.id, async (context) => {
      await context.bench.compare(
        context.bench("prepare", { perProject: true }, () => {
          for (const paragraph of corpus.paragraphs) prepare(paragraph, measure);
        }),
        context.bench("addHyphenation", { perProject: true }, () => {
          for (const paragraph of corpus.prepared) addHyphenation(paragraph, hyphenate, measure);
        }),
        RUN_OPTIONS,
      );
    });
  }
});

describe("solve at 343, 600 and 900px", () => {
  for (const corpus of preparedCorpora) {
    test(corpus.id, async (context) => {
      await context.bench.compare(
        context.bench("whole words", { perProject: true }, () => {
          for (const paragraph of corpus.prepared) {
            for (const width of WIDTHS) breakLines(paragraph, width);
          }
        }),
        context.bench("hyphenated", { perProject: true }, () => {
          for (const paragraph of corpus.hyphenated) {
            for (const width of WIDTHS) breakLines(paragraph, width);
          }
        }),
        RUN_OPTIONS,
      );
    });
  }
});

describe("compileStatic", () => {
  test("blog paragraphs from 320 to 960px", async (context) => {
    const paragraphs = preparedCorpora[0].prepared.slice(0, 4);
    await context
      .bench("compileStatic", { perProject: true }, () => {
        for (const paragraph of paragraphs) compileStatic(paragraph, 320, 960);
      })
      .run(RUN_OPTIONS);
  });
});
