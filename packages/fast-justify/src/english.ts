import { exceptions, letters, trie, values } from "./english-patterns";
import { compilePatterns, createPatternHyphenator } from "./hyphenator";

export interface EnglishOptions {
  /** Shortest run of letters to hyphenate. TeX uses 5. */
  minWordLength?: number;
  /** Fewest letters before the first break. TeX uses 2. */
  minLeft?: number;
  /** Fewest letters after the last break. TeX uses 3. */
  minRight?: number;
}

const ENGLISH = compilePatterns({
  trie,
  values,
  letters,
  exceptions,
  plainWord: /^[A-Za-z][a-z]*$/,
});

/** A `hyphenate` callback for `addHyphenation`, with Liang's algorithm and TeX's US English patterns. */
export const createHyphenator = (options: EnglishOptions = {}): ((word: string) => string[]) =>
  createPatternHyphenator(ENGLISH, {
    minWordLength: options.minWordLength === undefined ? 5 : options.minWordLength,
    minLeft: options.minLeft === undefined ? 2 : options.minLeft,
    minRight: options.minRight === undefined ? 3 : options.minRight,
  });

/** Hyphenate an English word with TeX's defaults. */
export const hyphenate = createHyphenator();
