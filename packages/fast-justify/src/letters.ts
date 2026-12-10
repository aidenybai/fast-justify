// Chromium applies no letter-spacing to these scripts, and gives neutral characters the script of the text around them.
const CURSIVE =
  /^[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Mandaic}\p{Script=Phags_Pa}\p{Script=Hanifi_Rohingya}]/u;
const NEUTRAL = /^[\p{Script=Common}\p{Script=Inherited}]/u;
const IGNORABLE = /^\p{Default_Ignorable_Code_Point}+$/u;
const LEADING_MARK = /^(?:\p{M}|\p{Grapheme_Extend}|\p{Emoji_Modifier}|\u200d)/u;
const SPACE = 0x20;
const NBSP = 0xa0;
const SOFT_HYPHEN = 0xad;
const CARRIAGE_RETURN = 0x0d;

export const isPlain = (text: string) => {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    const isPlainCode =
      code < 0x300
        ? code !== CARRIAGE_RETURN && code !== SOFT_HYPHEN
        : code >= 0x2010 && code <= 0x205e && !(code >= 0x202a && code <= 0x202e);
    if (!isPlainCode) return false;
  }
  return true;
};

export const isAsciiLetter = (code: number) =>
  (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);

const isFirstStrongCursive = (texts: readonly string[]) => {
  for (const text of texts) {
    for (const character of text) {
      const code = character.charCodeAt(0);
      if (code < 0x80) {
        if (isAsciiLetter(code)) return false;
      } else if (!NEUTRAL.test(character)) {
        return CURSIVE.test(character);
      }
    }
  }
  return false;
};

export const hasLeadingMark = (word: string) =>
  word.charCodeAt(0) >= 0x300 && LEADING_MARK.test(word);

export const createLetterCounter = (texts: readonly string[]) => {
  let segmenter: Intl.Segmenter | undefined;
  let isCursive = isFirstStrongCursive(texts);
  const getUnits = (grapheme: string) => {
    const code = grapheme.charCodeAt(0);
    if (code === SPACE || code === NBSP) return 1;
    if (IGNORABLE.test(grapheme)) return 0;
    if (!NEUTRAL.test(grapheme)) isCursive = CURSIVE.test(grapheme);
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
