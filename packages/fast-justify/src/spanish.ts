import { compilePatterns, createPatternHyphenator } from "./hyphenator";
import { exceptions, letters, trie, values } from "./spanish-patterns";

export interface SpanishOptions {
  /** Shortest run of letters to hyphenate. TeX uses 4. */
  minWordLength?: number;
  /** Fewest letters before the first break. TeX uses 2. */
  minLeft?: number;
  /** Fewest letters after the last break. TeX uses 2. */
  minRight?: number;
}

const SPANISH = compilePatterns({
  trie,
  values,
  letters,
  exceptions,
  plainWord: /^\p{L}\p{Ll}*$/u,
});

/** A `hyphenate` callback for `addHyphenation`, with Liang's algorithm and TeX's Spanish patterns. */
export const createHyphenator = (options: SpanishOptions = {}): ((word: string) => string[]) =>
  createPatternHyphenator(SPANISH, {
    minWordLength: options.minWordLength ?? 4,
    minLeft: options.minLeft ?? 2,
    minRight: options.minRight ?? 2,
  });

/** Hyphenate a Spanish word with TeX's defaults. */
export const hyphenate = createHyphenator();
