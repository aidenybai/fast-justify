// Chromium applies no letter-spacing to these scripts, and gives neutral characters the script of the text around them.
const CURSIVE =
  "^[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Nko}\\p{Script=Mongolian}\\p{Script=Mandaic}\\p{Script=Phags_Pa}\\p{Script=Hanifi_Rohingya}]";
const NEUTRAL = "^[\\p{Script=Common}\\p{Script=Inherited}]";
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

const isFirstStrongCursive = (
  texts: readonly string[],
  isNeutral: (character: string) => boolean,
  isCursiveScript: (character: string) => boolean,
) => {
  for (const text of texts) {
    for (const character of text) {
      const code = character.charCodeAt(0);
      if (code < 0x80) {
        if (isAsciiLetter(code)) return false;
      } else if (!isPunctuationBlock(code) && !isNeutral(character)) {
        return isCursiveScript(character);
      }
    }
  }
  return false;
};

export const createLeadingMarkTest = () => {
  const isMarked = createPatternTest(LEADING_MARK);
  return (word: string) => {
    const code = word.charCodeAt(0);
    return code >= 0x300 && !isPunctuationBlock(code) && isMarked(word);
  };
};

export const createLetterCounter = (texts: readonly string[]) => {
  let segmenter: Intl.Segmenter | undefined;
  const isNeutral = createPatternTest(NEUTRAL);
  const isCursiveScript = createPatternTest(CURSIVE);
  const isIgnorable = createPatternTest(IGNORABLE);
  let isCursive = isFirstStrongCursive(texts, isNeutral, isCursiveScript);
  const getUnits = (grapheme: string) => {
    const code = grapheme.charCodeAt(0);
    if (code === SPACE || code === NBSP) return 1;
    if (isIgnorable(grapheme)) return 0;
    if (!isNeutral(grapheme)) isCursive = isCursiveScript(grapheme);
    return isCursive ? 0 : 1;
  };
  return (next: string, unitsAtOffsets?: Float64Array) => {
    if (!isCursive && isPlain(next)) {
      for (let index = 0; unitsAtOffsets !== undefined && index <= next.length; index++) {
        unitsAtOffsets[index] = index;
      }
      return next.length;
    }
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    let count = 0;
    for (const segment of segmenter.segment(next)) {
      if (unitsAtOffsets !== undefined) {
        unitsAtOffsets[segment.index] = count;
        unitsAtOffsets.fill(Number.NaN, segment.index + 1, segment.index + segment.segment.length);
      }
      count += getUnits(segment.segment);
    }
    if (unitsAtOffsets !== undefined) unitsAtOffsets[next.length] = count;
    return count;
  };
};

export const countLetters = (text: string) => createLetterCounter([text])(text);
