import { exceptions, patterns } from "./english-patterns";

export interface EnglishOptions {
  /** Shortest run of letters to hyphenate. TeX uses 5. */
  minWordLength?: number;
  /** Fewest letters before the first break. TeX uses 2. */
  minLeft?: number;
  /** Fewest letters after the last break. TeX uses 3. */
  minRight?: number;
}

const WORD_CORE = /^([\p{Ps}\p{Pi}"']*)(\p{L}[\p{L}'’\-\u2010]*?)(\p{P}*)$/u;
const LETTER_RUN = /[^'’\-\u2010]+/g;
const ENDS_IN_HYPHEN = /\p{L}[-\u2010]$/u;
const PLAIN_WORD = /^[A-Za-z][a-z]*$/;

const getPatternValues = (pattern: string) => {
  const values = [0];
  for (const character of pattern) {
    if (character >= "0" && character <= "9") values[values.length - 1] = Number(character);
    else values.push(0);
  }
  return values;
};

const getExceptionBreaks = (entry: string) => {
  const breaks: number[] = [];
  let offset = 0;
  for (const part of entry.split("-").slice(0, -1)) {
    offset += part.length;
    breaks.push(offset);
  }
  return breaks;
};

const PATTERNS = new Map(
  patterns.split(" ").map((pattern) => [pattern.replace(/\d/g, ""), getPatternValues(pattern)]),
);

const MAX_PATTERN_LENGTH = Math.max(...Array.from(PATTERNS.keys(), (key) => key.length));

const EXCEPTIONS = new Map(
  exceptions.split(" ").map((entry) => [entry.replace(/-/g, ""), getExceptionBreaks(entry)]),
);

const getBreaks = (word: string) => {
  const exception = EXCEPTIONS.get(word);
  if (exception) return exception;
  const dotted = `.${word}.`;
  const values = new Uint8Array(dotted.length + 1);
  for (let start = 0; start < dotted.length; start++) {
    const lastEnd = Math.min(dotted.length, start + MAX_PATTERN_LENGTH);
    for (let end = start + 1; end <= lastEnd; end++) {
      const pattern = PATTERNS.get(dotted.slice(start, end));
      if (pattern === undefined) continue;
      for (let index = 0; index < pattern.length; index++) {
        values[start + index] = Math.max(values[start + index], pattern[index]);
      }
    }
  }
  const breaks: number[] = [];
  for (let index = 1; index < word.length; index++) {
    if (values[index + 1] % 2 === 1) breaks.push(index);
  }
  return breaks;
};

/** A `hyphenate` callback for `addHyphenation`, with Liang's algorithm and TeX's US English patterns. */
export const createHyphenator = (options: EnglishOptions = {}): ((word: string) => string[]) => {
  const minWordLength = options.minWordLength ?? 5;
  const minLeft = options.minLeft ?? 2;
  const minRight = options.minRight ?? 3;
  return (word) => {
    const core = WORD_CORE.exec(word);
    if (!core) return [word];
    const breaks: number[] = [];
    for (const run of core[2].matchAll(LETTER_RUN)) {
      const offset = core[1].length + run.index;
      if (ENDS_IN_HYPHEN.test(word.slice(0, offset))) breaks.push(offset);
      if (!PLAIN_WORD.test(run[0]) || run[0].length < minWordLength) continue;
      for (const point of getBreaks(run[0].toLowerCase())) {
        if (point >= minLeft && point <= run[0].length - minRight) breaks.push(offset + point);
      }
    }
    return [0, ...breaks].map((from, index) => word.slice(from, breaks[index] ?? word.length));
  };
};

/** Hyphenate an English word with TeX's defaults. */
export const hyphenate = createHyphenator();
