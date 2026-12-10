import { compilePatterns, createPatternHyphenator } from "./hyphenator";
import { exceptions, letters, trie, values } from "./galician-patterns";

export interface GalicianOptions {
  /** Shortest run of letters to hyphenate. TeX uses 4. */
  minWordLength?: number;
  /** Fewest letters before the first break. TeX uses 2. */
  minLeft?: number;
  /** Fewest letters after the last break. TeX uses 2. */
  minRight?: number;
}

const GALICIAN = compilePatterns({
  trie,
  values,
  letters,
  exceptions,
  plainWord: /^\p{L}\p{Ll}*$/u,
});

/** A `hyphenate` callback for `addHyphenation`, with Liang's algorithm and TeX's Galician patterns. */
export const createHyphenator = (options: GalicianOptions = {}): ((word: string) => string[]) =>
  createPatternHyphenator(GALICIAN, {
    minWordLength: options.minWordLength === undefined ? 4 : options.minWordLength,
    minLeft: options.minLeft === undefined ? 2 : options.minLeft,
    minRight: options.minRight === undefined ? 2 : options.minRight,
  });

/** Hyphenate a Galician word with TeX's defaults. */
export const hyphenate = createHyphenator();
