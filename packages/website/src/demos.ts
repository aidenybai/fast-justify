import { breakLines, type Line } from "fast-justify";
import type { Paragraph } from "./measure";
import { getGreedyLines } from "./render";

interface Source {
  title: string;
  href: string;
}

export interface Demo {
  id: string;
  label: string;
  source: Source;
  text: string;
  states: string[];
  isHero?: boolean;
  isNarrow?: boolean;
  hasGuides?: boolean;
  shouldHyphenate?: boolean;
  /** One set of fitted lines per state, in order. */
  getFrames: (paragraph: Paragraph, width: number) => Line[][];
}

const TLA_TS_POST: Source = {
  title: "Formally Verified TypeScript",
  href: "https://tla-ts.com/blog",
};

const getHyphenatedLines = (paragraph: Paragraph, width: number) =>
  breakLines(paragraph.hyphenated ?? paragraph.prepared, width).lines;

export const demos: Demo[] = [
  {
    id: "paragraph",
    label: "Paragraph",
    source: TLA_TS_POST,
    text: 'I think software engineering is broadly shifting toward "verification engineering." Agents can generate more code than humans can review, so implementation is no longer the only bottleneck. You need an environment that tells the agent whether its code matches your intent. Types, tests, simulations, proofs, and production signals each check specific behavior and return failures the agent can act on.',
    states: ["Ragged", "Browser", "fast-justify"],
    isHero: true,
    getFrames: (paragraph, width) => [
      getGreedyLines(paragraph.prepared, width, false),
      getGreedyLines(paragraph.prepared, width, true),
      breakLines(paragraph.prepared, width).lines,
    ],
  },
  {
    id: "hanging",
    label: "Optical margins",
    source: { title: "How to Demo", href: "https://aidenybai.com/blog/how-to-demo" },
    text: "Show it working before you explain how it works. Show the difference. Run the same task before & after. Include timings when you claim a speedup. Pick one task your audience needs to finish. Show what\u2019s stopping them, then show the fix. Skip unrelated features. Be specific about prototype limitations. Skip \u201cthis probably won\u2019t work\u201d before a working demo.",
    states: ["Flush", "Hanging"],
    hasGuides: true,
    getFrames: (paragraph, width) => [
      breakLines(paragraph.prepared, width, { hangPunctuation: 0, hangQuotes: 0 }).lines,
      breakLines(paragraph.prepared, width, { hangQuotes: 0.7 }).lines,
    ],
  },
  {
    id: "hyphenation",
    label: "Hyphenation",
    source: { title: "Introducing ReactBench", href: "https://reactbench.com/blog" },
    text: "ReactBench is an evaluation for coding agents on realistic React work. Models can pass every test in today\u2019s benchmarks and still write React that fails in production. Tests verify behavior, but they miss React performance, accessibility, and quality issues.",
    states: ["Whole words", "Hyphenated"],
    isNarrow: true,
    shouldHyphenate: true,
    getFrames: (paragraph, width) => [
      breakLines(paragraph.prepared, width).lines,
      getHyphenatedLines(paragraph, width),
    ],
  },
  {
    id: "mobile",
    label: "Mobile column",
    source: TLA_TS_POST,
    text: "TLA-ts transpiles TypeScript into TLA+ and model checks it. The variables become state, functions become possible transitions, and boolean checks define what must remain true. This allows you to write the implementation and the model as the same file!",
    states: ["Ragged", "Whole words", "Hyphenated"],
    isNarrow: true,
    shouldHyphenate: true,
    getFrames: (paragraph, width) => [
      getGreedyLines(paragraph.prepared, width, false),
      breakLines(paragraph.prepared, width).lines,
      getHyphenatedLines(paragraph, width),
    ],
  },
];
