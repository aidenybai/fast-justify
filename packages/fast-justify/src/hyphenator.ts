import { InvalidInputError } from "./errors";

interface PatternTrie {
  symbols: Uint8Array;
  symbolCount: number;
  children: Int16Array;
  valueStarts: Int32Array;
  values: string;
}

interface PatternSource {
  trie: string;
  values: string;
  letters: string;
  exceptions: string;
  plainWord: RegExp;
}

interface PatternLanguage {
  trie: PatternTrie;
  exceptions: Map<string, number[]>;
  plainWord: RegExp;
}

interface HyphenationLimits {
  minWordLength: number;
  minLeft: number;
  minRight: number;
}

// V8 compiles Unicode property classes slowly, so words in ASCII and U+2010–U+2027 use listed classes.
const BASIC_WORD_CORE =
  /^(["'([{\u2018\u201a-\u201c\u201e\u201f]*)([A-Za-z][A-Za-z'\-\u2010\u2019]*?)([!-#%-*,-/:;?@[-\]_{}\u2010-\u2027]*)$/;
const WORD_CORE = "^([\\p{Ps}\\p{Pi}\"'¿¡]*)(\\p{L}[\\p{L}'’\\-\\u2010]*?)(\\p{P}*)$";

const DOT = 46;
const ZERO = 48;

const isHyphen = (code: number) => code === 0x2d || code === 0x2010;

const isSeparator = (code: number) => isHyphen(code) || code === 0x27 || code === 0x2019;

const hasOnlyBasicCharacters = (word: string) => {
  for (let index = 0; index < word.length; index++) {
    const code = word.charCodeAt(index);
    if (code >= 0x80 && (code < 0x2010 || code > 0x2027)) return false;
  }
  return true;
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

const createTrie = (source: PatternSource): PatternTrie => {
  const entries = source.trie;
  const letters = source.letters;
  const symbols = new Uint8Array(0x10000);
  for (let index = 0; index < letters.length; index++) {
    const upper = letters[index].toUpperCase();
    symbols[letters.charCodeAt(index)] = index + 1;
    if (upper.length === 1) symbols[upper.charCodeAt(0)] = index + 1;
  }
  const symbolCount = letters.length + 1;
  const capacity = entries.length + 1;
  const children = new Int16Array(capacity * symbolCount);
  const valueStarts = new Int32Array(capacity).fill(-1);
  const path = new Int16Array(capacity);
  let nodeCount = 1;
  let valueStart = 0;
  let index = 0;
  while (index < entries.length) {
    let depth = entries.charCodeAt(index) - ZERO;
    const end = index + 2 + entries.charCodeAt(index + 1) - ZERO;
    for (index += 2; index < end; index++) {
      const node = nodeCount++;
      children[path[depth] * symbolCount + symbols[entries.charCodeAt(index)]] = node;
      depth++;
      path[depth] = node;
    }
    valueStarts[path[depth]] = valueStart;
    valueStart += depth + 1;
  }
  return {
    symbols,
    symbolCount,
    children: children.slice(0, nodeCount * symbolCount),
    valueStarts: valueStarts.slice(0, nodeCount),
    values: source.values,
  };
};

const getPatternBreaks = (trie: PatternTrie, word: string) => {
  const symbols = trie.symbols;
  const symbolCount = trie.symbolCount;
  const children = trie.children;
  const valueStarts = trie.valueStarts;
  const patternValues = trie.values;
  const length = word.length + 2;
  const values = new Uint8Array(length + 1);
  for (let start = 0; start < length; start++) {
    let node = 0;
    for (let end = start; end < length; end++) {
      const code = end === 0 || end === length - 1 ? DOT : word.charCodeAt(end - 1);
      node = children[node * symbolCount + symbols[code]];
      if (node === 0) break;
      const valueStart = valueStarts[node];
      if (valueStart < 0) continue;
      for (let index = 0; index <= end - start + 1; index++) {
        values[start + index] = Math.max(
          values[start + index],
          patternValues.charCodeAt(valueStart + index) - ZERO,
        );
      }
    }
  }
  const breaks: number[] = [];
  for (let index = 1; index < word.length; index++) {
    if (values[index + 1] % 2 === 1) breaks.push(index);
  }
  return breaks;
};

export const compilePatterns = (source: PatternSource): PatternLanguage => ({
  trie: createTrie(source),
  exceptions: new Map(
    source.exceptions
      .match(/\S+/g)
      ?.map((entry) => [entry.replace(/-/g, ""), getExceptionBreaks(entry)]),
  ),
  plainWord: source.plainWord,
});

export const createPatternHyphenator = (
  language: PatternLanguage,
  limits: HyphenationLimits,
): ((word: string) => string[]) => {
  const minWordLength = limits.minWordLength;
  const minLeft = limits.minLeft;
  const minRight = limits.minRight;
  if (![minWordLength, minLeft, minRight].every((value) => Number.isInteger(value) && value >= 1)) {
    throw new InvalidInputError("Hyphenation limits must be positive integers");
  }
  let wordCore: RegExp | undefined;
  return (word) => {
    const core = hasOnlyBasicCharacters(word)
      ? BASIC_WORD_CORE.exec(word)
      : (wordCore ??= new RegExp(WORD_CORE, "u")).exec(word);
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
        if (language.plainWord.test(run)) {
          const points =
            language.exceptions.get(run.toLowerCase()) ?? getPatternBreaks(language.trie, run);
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
