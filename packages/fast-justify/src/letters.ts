// Chromium applies no letter-spacing to these scripts, and gives neutral characters the script of the text around them.
const CURSIVE =
  "^[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Nko}\\p{Script=Mongolian}\\p{Script=Mandaic}\\p{Script=Phags_Pa}\\p{Script=Hanifi_Rohingya}]";
const NEUTRAL = "^[\\p{Script=Common}\\p{Script=Inherited}\\p{M}]";
const IGNORABLE = "^\\p{Default_Ignorable_Code_Point}+$";
const LEADING_MARK = "^(?:\\p{M}|\\p{Grapheme_Extend}|\\p{Emoji_Modifier}|\\u200d)";
const SPACE = 0x20;
const NBSP = 0xa0;
const SOFT_HYPHEN = 0xad;
const CARRIAGE_RETURN = 0x0d;

// V8 resolves the Unicode properties in a regex literal while it parses the module.
const createPatternTest = (source: string) => {
  let pattern: RegExp | undefined;
  return (text: string) => (pattern ??= new RegExp(source, "u")).test(text);
};

const isPunctuationBlock = (code: number) => code >= 0x2010 && code <= 0x205e;

export const isPlain = (text: string) => {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const isPlainCode =
      code < 0x300
        ? code !== CARRIAGE_RETURN && code !== SOFT_HYPHEN
        : isPunctuationBlock(code) && !(code >= 0x202a && code <= 0x202e);
    if (!isPlainCode) return false;
  }
  return true;
};

export const isAsciiLetter = (code: number) =>
  (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);

type GraphemeKind = "space" | "ignorable" | "neutral" | "letter" | "cursive";

interface GraphemeKinds {
  isNeutral: (text: string) => boolean;
  getGraphemes: (text: string) => Intl.Segments;
  getKind: (grapheme: string) => GraphemeKind;
}

const createGraphemeKinds = (): GraphemeKinds => {
  let segmenter: Intl.Segmenter | undefined;
  const isNeutral = createPatternTest(NEUTRAL);
  const isCursiveScript = createPatternTest(CURSIVE);
  const isIgnorable = createPatternTest(IGNORABLE);
  return {
    isNeutral,
    getGraphemes: (text) =>
      (segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" })).segment(text),
    getKind: (grapheme) => {
      const code = grapheme.charCodeAt(0);
      if (code === SPACE || code === NBSP) return "space";
      if (isIgnorable(grapheme)) return "ignorable";
      if (isNeutral(grapheme)) return "neutral";
      return isCursiveScript(grapheme) ? "cursive" : "letter";
    },
  };
};

const isStrong = (kind: GraphemeKind) => kind === "letter" || kind === "cursive";

const isFirstStrongCursive = (texts: readonly string[], kinds: GraphemeKinds) => {
  for (const text of texts) {
    if (isPlain(text)) {
      for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        if (isAsciiLetter(code)) return false;
        if (code >= 0x80 && !isPunctuationBlock(code) && !kinds.isNeutral(text[index])) {
          return false;
        }
      }
      continue;
    }
    for (const segment of kinds.getGraphemes(text)) {
      const kind = kinds.getKind(segment.segment);
      if (isStrong(kind)) return kind === "cursive";
    }
  }
  return false;
};

const createLeadingMarkTest = () => {
  const isMarked = createPatternTest(LEADING_MARK);
  return (word: string) => {
    const code = word.charCodeAt(0);
    return code >= 0x300 && !isPunctuationBlock(code) && isMarked(word);
  };
};

/** Whether a word starts with a mark that joins the space before it and takes the script around it. */
export const createNeutralMarkTest = () => {
  const hasLeadingMark = createLeadingMarkTest();
  const kinds = createGraphemeKinds();
  return (word: string) => {
    const mark = hasLeadingMark(word) ? kinds.getGraphemes(word).containing(0) : undefined;
    return mark !== undefined && kinds.getKind(mark.segment) === "neutral";
  };
};

export interface Scripts {
  /** Prefix sums of the graphemes in each word with a script of their own, past a leading mark. */
  strongs: Int32Array;
  /** Prefix sums of the graphemes in each word that take the script before them, past a leading mark. */
  neutrals: Int32Array;
  /** Whether each grapheme with a script of its own takes no letter spacing. */
  isCursive: Uint8Array;
  /** How many graphemes that take the script before them precede each grapheme with a script of its own. */
  strongNeutrals: Int32Array;
  /** UTF-16 offset in its word of each grapheme with a script of its own. */
  strongOffsets: Int32Array;
  /** UTF-16 offset in its word of each grapheme that takes the script before it. */
  neutralOffsets: Int32Array;
}

export const getScripts = (words: readonly string[]): Scripts => {
  const kinds = createGraphemeKinds();
  const hasLeadingMark = createLeadingMarkTest();
  const strongs = new Int32Array(words.length + 1);
  const neutrals = new Int32Array(words.length + 1);
  const isCursive: number[] = [];
  const strongNeutrals: number[] = [];
  const strongOffsets: number[] = [];
  const neutralOffsets: number[] = [];
  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const isMarked = hasLeadingMark(words[wordIndex]);
    for (const segment of kinds.getGraphemes(words[wordIndex])) {
      const kind = kinds.getKind(segment.segment);
      if (isMarked && segment.index === 0) continue;
      if (kind === "neutral") neutralOffsets.push(segment.index);
      if (!isStrong(kind)) continue;
      isCursive.push(kind === "cursive" ? 1 : 0);
      strongNeutrals.push(neutralOffsets.length);
      strongOffsets.push(segment.index);
    }
    strongs[wordIndex + 1] = strongOffsets.length;
    neutrals[wordIndex + 1] = neutralOffsets.length;
  }
  return {
    strongs,
    neutrals,
    isCursive: Uint8Array.from(isCursive),
    strongNeutrals: Int32Array.from(strongNeutrals),
    strongOffsets: Int32Array.from(strongOffsets),
    neutralOffsets: Int32Array.from(neutralOffsets),
  };
};

export const createLetterCounter = (texts: readonly string[]) => {
  const kinds = createGraphemeKinds();
  let isCursive = isFirstStrongCursive(texts, kinds);
  let hasCursive = isCursive;
  const getUnits = (grapheme: string) => {
    const kind = kinds.getKind(grapheme);
    if (isStrong(kind)) isCursive = kind === "cursive";
    hasCursive ||= isCursive;
    return kind === "space" || kind === "letter" || (kind === "neutral" && !isCursive) ? 1 : 0;
  };
  return {
    count: (next: string, unitsAtOffsets?: Float64Array) => {
      if (!isCursive && isPlain(next)) {
        for (let index = 0; unitsAtOffsets !== undefined && index <= next.length; index++) {
          unitsAtOffsets[index] = index;
        }
        return next.length;
      }
      let count = 0;
      for (const segment of kinds.getGraphemes(next)) {
        if (unitsAtOffsets !== undefined) {
          unitsAtOffsets[segment.index] = count;
          unitsAtOffsets.fill(
            Number.NaN,
            segment.index + 1,
            segment.index + segment.segment.length,
          );
        }
        count += getUnits(segment.segment);
      }
      if (unitsAtOffsets !== undefined) unitsAtOffsets[next.length] = count;
      return count;
    },
    hasCursive: () => hasCursive,
  };
};

export const countLetters = (text: string) => createLetterCounter([text]).count(text);
