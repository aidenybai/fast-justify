import { afterAll, describe, it } from "vite-plus/test";
import { commands } from "vite-plus/test/browser";
import { hyphenate } from "../src/english";
import {
  addHyphenation,
  addKerning,
  prepare,
  breakLines,
  type Line,
  type Options,
} from "../src/index";
import { languages, type Language } from "./languages";
import { createHost, getMeasure, getRows, type Case, type Host } from "./measure";

interface Setup {
  id: string;
  /** Ids of the languages the setup runs on. */
  languages: readonly string[];
  /** CSS on the element that holds every measured piece and rendered line. */
  style?: string;
  /** CSS on each rendered line. */
  lineStyle?: string;
  fontSize?: number;
  options?: Partial<Options>;
  getText?: (text: string) => string;
}

interface Report {
  setup: string;
  language: string;
  lines: number;
  /** Largest error at the ordinary widths. */
  max: number;
  /** Largest error at the widths that hold a paragraph on one or two lines. */
  wideMax: number;
}

const FONT_SIZE = 18;
const WIDTHS = [30, 80, 200, 360, 680];
const WIDE_WIDTHS = [2000, 4000];
const TOLERANCE = 0.25;
const SNAP = 1 / 64;
const ALL = languages.map((language) => language.id);
const SAMPLE = ["en", "vi", "ru", "he", "ar-naskh", "hi", "th", "ja", "ko"];
const TRACKED = ["en", "vi", "ru", "he", "th", "ja", "ko"];
const RTL_TOKENS = [
  "UDHR",
  "(Article 19)",
  "1948",
  "10.12.1948",
  "UN-Charter,",
  "30%",
  "A/RES/217",
];
const EMOJI = ["👍🏽", "👨‍👩‍👧", "🏳️‍🌈", "🇫🇷", "1️⃣", "❤️", "🧑🏿‍💻", "😀"];
const SEPARATORS = [" ", "\t", "  ", " \t ", "\f"];
const MATH_BOLD_A = 0x1d400;
const LOWER_A = 0x61;
const UPPER_A = 0x41;

const mapWords = (text: string, getWord: (word: string, index: number) => string) => {
  let index = 0;
  return text.replace(/\S+/g, (word) => getWord(word, index++));
};

const getMathBold = (letter: string) => {
  const code = letter.charCodeAt(0);
  return String.fromCodePoint(
    MATH_BOLD_A + (code >= LOWER_A ? 26 + code - LOWER_A : code - UPPER_A),
  );
};

const setups: Setup[] = [
  { id: "native direction", languages: ALL },
  // Chromium resolves a word's trailing punctuation to the paragraph direction when it is measured alone.
  {
    id: "flipped direction",
    languages: ALL.filter((id) => !["en", "fr", "pl", "tr", "vi", "ar-naskh", "fa"].includes(id)),
    style: "direction:var(--flipped)",
  },
  {
    id: "vertical-rl mixed",
    languages: ALL,
    style: "writing-mode:vertical-rl;text-orientation:mixed",
  },
  {
    id: "vertical-rl upright",
    languages: ALL.filter((id) => id !== "am"),
    style: "writing-mode:vertical-rl;text-orientation:upright",
  },
  {
    id: "vertical-lr mixed",
    languages: SAMPLE,
    style: "writing-mode:vertical-lr;text-orientation:mixed",
  },
  {
    id: "vertical-lr upright",
    languages: SAMPLE,
    style: "writing-mode:vertical-lr;text-orientation:upright",
  },
  { id: "9px", languages: SAMPLE, fontSize: 9 },
  { id: "13.37px", languages: SAMPLE, fontSize: 13.37 },
  { id: "48px", languages: SAMPLE, fontSize: 48 },
  { id: "96px", languages: SAMPLE, fontSize: 96 },
  { id: "zoom 1.5", languages: SAMPLE, style: "zoom:1.5" },
  { id: "zoom 0.8", languages: SAMPLE, style: "zoom:0.8" },
  { id: "scale 1.5", languages: SAMPLE, style: "transform:scale(1.5);transform-origin:0 0" },
  { id: "scale 0.5", languages: SAMPLE, style: "transform:scale(0.5);transform-origin:0 0" },
  { id: "optimizeLegibility", languages: SAMPLE, style: "text-rendering:optimizeLegibility" },
  { id: "geometricPrecision", languages: SAMPLE, style: "text-rendering:geometricPrecision" },
  { id: "synthetic bold", languages: SAMPLE, style: "font-weight:700;font-synthesis:weight" },
  { id: "synthetic italic", languages: SAMPLE, style: "font-style:italic;font-synthesis:style" },
  {
    id: "font-feature-settings",
    languages: SAMPLE,
    style: "font-feature-settings:'tnum' 1,'onum' 1,'ss01' 1,'case' 1",
  },
  { id: "font smoothing", languages: SAMPLE, style: "-webkit-font-smoothing:antialiased" },
  {
    id: "flex",
    languages: SAMPLE,
    style: "display:flex;flex-direction:column;align-items:flex-start",
  },
  { id: "grid", languages: SAMPLE, style: "display:grid;justify-items:start" },
  { id: "inline-block", languages: SAMPLE, lineStyle: "display:inline-block" },
  { id: "text-align justify", languages: SAMPLE, lineStyle: "text-align:justify" },
  {
    id: "text-align-last justify",
    languages: SAMPLE,
    lineStyle: "inline-size:max-content;text-align-last:justify",
  },
  { id: "letter spacing 0", languages: TRACKED, options: { letterSpacing: 0 } },
  { id: "letter spacing 1.5", languages: TRACKED, options: { letterSpacing: 1.5 } },
  {
    id: "mixed bidi",
    languages: ["he", "ar-sans", "fa", "ur"],
    getText: (text) =>
      mapWords(text, (word, index) =>
        index % 4 === 3 ? `${word} ${RTL_TOKENS[index % RTL_TOKENS.length]}` : word,
      ),
  },
  {
    id: "tabs and spaces",
    languages: ["en", "ru", "he", "hi", "th", "ja", "ko"],
    getText: (text) =>
      text.replace(/ /g, (_space, offset: number) => SEPARATORS[offset % SEPARATORS.length]),
  },
  {
    id: "emoji",
    languages: ["en", "ru", "he", "ar-naskh", "hi", "th", "ja", "zh", "lo"],
    getText: (text) =>
      mapWords(text, (word, index) =>
        index % 5 === 4 ? `${word} ${EMOJI[index % EMOJI.length]}` : word,
      ),
  },
  { id: "combining marks", languages: ["fr", "de"], getText: (text) => text.normalize("NFD") },
  {
    id: "surrogate pairs",
    languages: ["en", "fr", "de"],
    getText: (text) =>
      mapWords(text, (word, index) =>
        index % 6 === 5 ? word.replace(/[A-Za-z]/g, getMathBold) : word,
      ),
  },
];

// Chromium rounds every text inline size up to 1/64 of a layout pixel.
const getSnapBound = (line: Line, host: Host) =>
  ((2 * (line.end - line.start) - 1) * SNAP) / Math.min(1, host.unit);

const getUncovered = async (font: string, text: string) => {
  const characters = [...new Set(text.replace(/\s/gu, ""))];
  const faces = await Promise.all(
    characters.map((character) => document.fonts.load(font, character)),
  );
  return characters.filter((_character, index) => faces[index].length === 0);
};

const run = async (language: Language, setup: Setup) => {
  const fontSize = setup.fontSize ?? FONT_SIZE;
  const text = setup.getText?.(language.text) ?? language.text;
  const paragraphs = text.split("\n").filter((paragraph) => paragraph.length > 0);
  const host = createHost(
    `--flipped:${language.direction === "rtl" ? "ltr" : "rtl"};font:${fontSize}px/1.5 "${language.family}", "Noto Color Emoji";direction:${language.direction};${setup.style ?? ""}`,
    language.lang,
  );
  const style = getComputedStyle(host.element);
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  await document.fonts.load(font, text);
  const uncovered = await getUncovered(font, text);
  const isHyphenated = language.lang === "en";
  const prepareAll = (measure: (text: string) => number) =>
    paragraphs.flatMap((paragraph) => {
      const prepared = addKerning(prepare(paragraph, measure), measure);
      return isHyphenated ? [prepared, addHyphenation(prepared, hyphenate, measure)] : [prepared];
    });
  const measure = getMeasure(host, prepareAll);
  const options = { ...language.options, ...setup.options };
  const getCases = (widths: readonly number[]) =>
    prepareAll(measure).flatMap((prepared) =>
      widths.map((width): Case => ({
        prepared,
        lines: breakLines(prepared, (width * fontSize) / FONT_SIZE, options).lines,
      })),
    );
  const rows = getRows(host, getCases(WIDTHS), setup.lineStyle);
  const wideRows = getRows(host, getCases(WIDE_WIDTHS), setup.lineStyle);
  host.element.remove();
  const report: Report = {
    setup: setup.id,
    language: language.id,
    lines: rows.length + wideRows.length,
    max: Math.max(...rows.map((row) => Math.abs(row.error))),
    wideMax: Math.max(...wideRows.map((row) => Math.abs(row.error))),
  };
  return {
    report,
    uncovered,
    failures: [
      ...rows.filter((row) => Math.abs(row.error) > TOLERANCE),
      ...wideRows.filter((row) => Math.abs(row.error) > getSnapBound(row.line, host)),
    ].map((row) => ({ width: row.line.width, error: row.error, text: row.text })),
  };
};

const getLanguage = (id: string) => {
  const language = languages.find((innerLanguage) => innerLanguage.id === id);
  if (language === undefined) throw new Error(`Unknown language: ${id}`);
  return language;
};

await Promise.all(
  setups.flatMap((setup) =>
    setup.languages.map((id) => {
      const language = getLanguage(id);
      return document.fonts.load(
        `${FONT_SIZE}px "${language.family}", "Noto Color Emoji"`,
        setup.getText?.(language.text) ?? language.text,
      );
    }),
  ),
);

const reports: Report[] = [];

afterAll(async () => {
  reports.sort((left, right) => right.max - left.max);
  await commands.writeFile(
    "conformance/results/languages.json",
    `${JSON.stringify(reports, undefined, 2)}\n`,
  );
});

for (const setup of setups) {
  describe.concurrent(setup.id, () => {
    for (const id of setup.languages) {
      it(id, async (context) => {
        const result = await run(getLanguage(id), setup);
        reports.push(result.report);
        context.expect(result.uncovered).toEqual([]);
        context.expect(result.failures.slice(0, 3)).toEqual([]);
      });
    }
  });
}
