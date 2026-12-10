import { exceptions, patterns } from "./english-patterns";
import { InvalidInputError } from "./errors";

export interface EnglishOptions {
  /** Shortest run of letters to hyphenate. TeX uses 5. */
  minWordLength?: number;
  /** Fewest letters before the first break. TeX uses 2. */
  minLeft?: number;
  /** Fewest letters after the last break. TeX uses 3. */
  minRight?: number;
}

const WORD_CORE = /^([\p{Ps}\p{Pi}"']*)(\p{L}[\p{L}'’\-\u2010]*?)(\p{P}*)$/u;
const PLAIN_WORD = /^[A-Za-z][a-z]*$/;

const SYMBOLS = 27;
const DOT = 46;

interface PatternTrie {
  children: Int16Array;
  valueStarts: Int32Array;
  values: Uint8Array;
}

const getSymbol = (code: number) => (code === DOT ? 0 : code - 96);

const isHyphen = (code: number) => code === 0x2d || code === 0x2010;

const isSeparator = (code: number) => isHyphen(code) || code === 0x27 || code === 0x2019;

const getExceptionBreaks = (entry: string) => {
  const breaks: number[] = [];
  let offset = 0;
  for (const part of entry.split("-").slice(0, -1)) {
    offset += part.length;
    breaks.push(offset);
  }
  return breaks;
};

const createTrie = (source: string): PatternTrie => {
  const entries = source.split(" ");
  const prefixes = new Set<string>();
  let valueCount = 0;
  for (const entry of entries) {
    const key = entry.replace(/\d/g, "");
    for (let end = 1; end <= key.length; end++) prefixes.add(key.slice(0, end));
    valueCount += key.length + 1;
  }
  const trie: PatternTrie = {
    children: new Int16Array((prefixes.size + 1) * SYMBOLS),
    valueStarts: new Int32Array(prefixes.size + 1).fill(-1),
    values: new Uint8Array(valueCount),
  };
  let nodeCount = 1;
  let valueStart = 0;
  for (const entry of entries) {
    let node = 0;
    let valueIndex = valueStart;
    for (let index = 0; index < entry.length; index++) {
      const code = entry.charCodeAt(index);
      if (code >= 48 && code <= 57) {
        trie.values[valueIndex] = code - 48;
        continue;
      }
      valueIndex++;
      const slot = node * SYMBOLS + getSymbol(code);
      if (trie.children[slot] === 0) trie.children[slot] = nodeCount++;
      node = trie.children[slot];
    }
    trie.valueStarts[node] = valueStart;
    valueStart = valueIndex + 1;
  }
  return trie;
};

const TRIE = createTrie(patterns);

const EXCEPTIONS = new Map(
  exceptions.split(" ").map((entry) => [entry.replace(/-/g, ""), getExceptionBreaks(entry)]),
);

const getBreaks = (word: string) => {
  const exception = EXCEPTIONS.get(word);
  if (exception) return exception;
  const length = word.length + 2;
  const values = new Uint8Array(length + 1);
  for (let start = 0; start < length; start++) {
    let node = 0;
    for (let end = start; end < length; end++) {
      const code = end === 0 || end === length - 1 ? DOT : word.charCodeAt(end - 1);
      node = TRIE.children[node * SYMBOLS + getSymbol(code)];
      if (node === 0) break;
      const valueStart = TRIE.valueStarts[node];
      if (valueStart < 0) continue;
      for (let index = 0; index <= end - start + 1; index++) {
        values[start + index] = Math.max(values[start + index], TRIE.values[valueStart + index]);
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
  if (![minWordLength, minLeft, minRight].every((value) => Number.isInteger(value) && value >= 1)) {
    throw new InvalidInputError("Hyphenation limits must be positive integers");
  }
  return (word) => {
    const core = WORD_CORE.exec(word);
    if (!core) return [word];
    const breaks: number[] = [];
    const coreStart = core[1].length;
    const coreEnd = coreStart + core[2].length;
    let runStart = coreStart;
    for (let index = coreStart; index <= coreEnd; index++) {
      if (index < coreEnd && !isSeparator(word.charCodeAt(index))) continue;
      if (
        index > runStart &&
        runStart > coreStart &&
        isHyphen(word.charCodeAt(runStart - 1)) &&
        !isSeparator(word.charCodeAt(runStart - 2))
      ) {
        breaks.push(runStart);
      }
      if (index - runStart >= minWordLength) {
        const run = word.slice(runStart, index);
        if (PLAIN_WORD.test(run)) {
          const points = getBreaks(run.toLowerCase());
          for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
            const point = points[pointIndex];
            if (point >= minLeft && point <= run.length - minRight) breaks.push(runStart + point);
          }
        }
      }
      runStart = index + 1;
    }
    if (breaks.length === 0) return [word];
    return [0, ...breaks].map((from, index) => word.slice(from, breaks[index] ?? word.length));
  };
};

/** Hyphenate an English word with TeX's defaults. */
export const hyphenate = createHyphenator();
