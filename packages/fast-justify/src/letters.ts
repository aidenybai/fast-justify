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
  hasLeadingMark: (text: string) => boolean;
  getGraphemes: (text: string) => Intl.Segments;
  getKind: (grapheme: string) => GraphemeKind;
}

const createGraphemeKinds = (): GraphemeKinds => {
  let segmenter: Intl.Segmenter | undefined;
  const isNeutral = createPatternTest(NEUTRAL);
  const isCursiveScript = createPatternTest(CURSIVE);
  const isIgnorable = createPatternTest(IGNORABLE);
  const isMarked = createPatternTest(LEADING_MARK);
  return {
    isNeutral,
    hasLeadingMark: (text) => {
      const code = text.charCodeAt(0);
      return code >= 0x300 && !isPunctuationBlock(code) && isMarked(text);
    },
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

export const createLetterCounter = (
  texts: readonly string[],
  kinds: GraphemeKinds = createGraphemeKinds(),
) => {
  let isCursive = isFirstStrongCursive(texts, kinds);
  let hasCursive = isCursive;
  const isMarkedTexts = new Uint8Array(texts.length);
  const isNeutralMarks = new Uint8Array(texts.length);
  let hasNeutralMarks = false;
  const textStarts = new Int32Array(texts.length);
  const graphemeKinds: GraphemeKind[] = [];
  const graphemeOffsets: number[] = [];
  let counted = 0;
  const getScripts = (): Scripts => {
    const strongs = new Int32Array(texts.length + 1);
    const neutrals = new Int32Array(texts.length + 1);
    const isCursiveStrong: number[] = [];
    const strongNeutrals: number[] = [];
    const strongOffsets: number[] = [];
    const neutralOffsets: number[] = [];
    const addGrapheme = (kind: GraphemeKind, offset: number) => {
      if (kind === "neutral") neutralOffsets.push(offset);
      if (!isStrong(kind)) return;
      isCursiveStrong.push(kind === "cursive" ? 1 : 0);
      strongNeutrals.push(neutralOffsets.length);
      strongOffsets.push(offset);
    };
    for (let textIndex = 0; textIndex < texts.length; textIndex++) {
      const text = texts[textIndex];
      const start = textStarts[textIndex];
      const end = textIndex + 1 < texts.length ? textStarts[textIndex + 1] : graphemeKinds.length;
      if (start < end) {
        for (let grapheme = start; grapheme < end; grapheme++) {
          if (isMarkedTexts[textIndex] === 0 || graphemeOffsets[grapheme] > 0) {
            addGrapheme(graphemeKinds[grapheme], graphemeOffsets[grapheme]);
          }
        }
      } else if (isPlain(text)) {
        for (let index = 0; index < text.length; index++) {
          const code = text.charCodeAt(index);
          addGrapheme(
            code >= 0x80 ? kinds.getKind(text[index]) : isAsciiLetter(code) ? "letter" : "neutral",
            index,
          );
        }
      } else {
        for (const segment of kinds.getGraphemes(text)) {
          if (isMarkedTexts[textIndex] === 0 || segment.index > 0) {
            addGrapheme(kinds.getKind(segment.segment), segment.index);
          }
        }
      }
      strongs[textIndex + 1] = strongOffsets.length;
      neutrals[textIndex + 1] = neutralOffsets.length;
    }
    return {
      strongs,
      neutrals,
      isCursive: Uint8Array.from(isCursiveStrong),
      strongNeutrals: Int32Array.from(strongNeutrals),
      strongOffsets: Int32Array.from(strongOffsets),
      neutralOffsets: Int32Array.from(neutralOffsets),
    };
  };
  return {
    count: (unitsAtOffsets?: Float64Array) => {
      const textIndex = counted++;
      const next = texts[textIndex];
      textStarts[textIndex] = graphemeKinds.length;
      if (!isCursive && isPlain(next)) {
        for (let index = 0; unitsAtOffsets !== undefined && index <= next.length; index++) {
          unitsAtOffsets[index] = index;
        }
        return next.length;
      }
      const isRecording = hasCursive;
      let firstKind: GraphemeKind | undefined;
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
        const kind = kinds.getKind(segment.segment);
        firstKind ??= kind;
        if (isRecording) {
          graphemeKinds.push(kind);
          graphemeOffsets.push(segment.index);
        }
        if (isStrong(kind)) isCursive = kind === "cursive";
        hasCursive ||= isCursive;
        if (kind === "space" || kind === "letter" || (kind === "neutral" && !isCursive)) count++;
      }
      if ((firstKind === "neutral" || firstKind === "ignorable") && kinds.hasLeadingMark(next)) {
        isMarkedTexts[textIndex] = 1;
        isNeutralMarks[textIndex] = firstKind === "neutral" ? 1 : 0;
        hasNeutralMarks ||= firstKind === "neutral";
      }
      if (unitsAtOffsets !== undefined) unitsAtOffsets[next.length] = count;
      return count;
    },
    getScripts: () => (hasCursive ? getScripts() : undefined),
    getLeadingMarks: () => {
      if (!hasNeutralMarks) return undefined;
      const leadingMarks = new Int32Array(texts.length + 1);
      for (let textIndex = 0; textIndex < texts.length; textIndex++) {
        leadingMarks[textIndex + 1] = leadingMarks[textIndex] + isNeutralMarks[textIndex];
      }
      return leadingMarks;
    },
  };
};

export const createLineCounter = () => {
  const kinds = createGraphemeKinds();
  return (text: string) =>
    isPlain(text) ? text.length : createLetterCounter([text], kinds).count();
};
