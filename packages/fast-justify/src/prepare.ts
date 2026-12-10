import { InvalidInputError } from "./errors";
import { createLetterCounter, isAsciiLetter, isPlain } from "./letters";
import { isFiniteNonnegative } from "./options";

export interface Prepared {
  words: string[];
  /** Prefix sums of word widths. */
  widths: Float64Array;
  /** Prefix sums of the graphemes in each word that take letter spacing. */
  characters: Float64Array;
  /** Width of each word's trailing punctuation. */
  endHangs: Float64Array;
  /** Width of each word's opening quote. */
  startHangs: Float64Array;
  /** Supplied optical credit at each word's start, which competes with its quote credit. */
  startProtrusions?: Float64Array;
  /** Supplied optical credit at each word's end, which competes with its punctuation credit. */
  endProtrusions?: Float64Array;
  /** Prefix sums of the kerning across each space, from `addKerning`. */
  kerning?: Float64Array;
  /** Prefix sums of how much wider each space is than `space`, when runs style spaces differently. */
  spaceDeltas?: Float64Array;
  /** Width of the first space, which stretch and shrink are relative to. */
  space: number;
  /** UTF-16 offset of each word in the joined source text. */
  starts?: readonly number[];
  /** Measured breaks inside each word that has any. */
  hyphenation?: readonly (WordFragments | undefined)[];
}

export interface WordFragments {
  /** UTF-16 offsets of the breaks in the word, from 0 to its length. */
  offsets: readonly number[];
  /** Width of the piece between two offsets, at `start * offsets.length + end`. */
  widths: Float64Array;
  /** Width of the same piece with a hyphen after it. */
  hyphenWidths: Float64Array;
  characters: Float64Array;
  /** Optical credit at the start of the piece from each offset. */
  startProtrusions?: Float64Array;
  /** Optical credit at the end of a generated hyphen. */
  hyphenProtrusion?: number;
  /** Whether the source has a hyphen at each offset, so a break there adds no glyph. */
  isExplicit?: readonly boolean[];
}

/** A styled piece of a paragraph. */
export interface Run<Style = unknown> {
  text: string;
  style?: Style;
}

export interface OpticalMargins {
  start: number;
  end: number;
}

const NO_BREAK_SPACE = /[\u00a0\u2007\u202f]/;
const SOFT_HYPHEN = "\u00ad";
const WORD = /[^ \t\r\n\f]+/g;
const TRAILING_PUNCTUATION = /[.,;:!?…’”'"»›«‹،؛؟]+$/u;
const OPENING_QUOTE = /^[“‘"'«‹»›„‚]/u;
const LETTER_OR_NUMBER_BEFORE = /[\p{L}\p{N}]$/u;
const LETTER_OR_NUMBER_AFTER = /^[\p{L}\p{N}]/u;

const isAsciiLetterOrNumber = (code: number) =>
  isAsciiLetter(code) || (code >= 0x30 && code <= 0x39);

const isExplicitHyphen = (word: string, index: number) => {
  const code = word.charCodeAt(index);
  if (code !== 0x2d && code !== 0x2010) return false;
  const before = word.charCodeAt(index - 1);
  const after = word.charCodeAt(index + 1);
  return (
    (before < 0x80
      ? isAsciiLetterOrNumber(before)
      : LETTER_OR_NUMBER_BEFORE.test(word.slice(Math.max(0, index - 2), index))) &&
    (after < 0x80
      ? isAsciiLetterOrNumber(after)
      : LETTER_OR_NUMBER_AFTER.test(word.slice(index + 1, index + 3)))
  );
};

const getBreakOffsets = (word: string) => {
  const hasHyphen = word.includes("-") || word.includes("\u2010");
  const hasSoftHyphen = word.includes(SOFT_HYPHEN);
  if (!(hasHyphen || hasSoftHyphen) || NO_BREAK_SPACE.test(word)) return [];
  const offsets: number[] = [];
  for (let index = 1; hasHyphen && index < word.length - 1; index++) {
    if (isExplicitHyphen(word, index)) offsets.push(index + 1);
  }
  for (let index = 1; hasSoftHyphen && index < word.length - 1; index++) {
    if (word[index] === SOFT_HYPHEN) offsets.push(index + 1);
  }
  return hasHyphen && hasSoftHyphen ? offsets.sort((left, right) => left - right) : offsets;
};

const createMeasureOnce = (measure: (text: string) => number, message: string) => {
  const widths = new Map<string, number>();
  return (text: string) => {
    let width = widths.get(text);
    if (width === undefined) {
      width = measure(text);
      if (!isFiniteNonnegative(width)) throw new InvalidInputError(message);
      widths.set(text, width);
    }
    return width;
  };
};

const getFragments = (
  wordWidth: number,
  offsets: readonly number[],
  explicitOffsets: ReadonlySet<number>,
  letters: Float64Array,
  measurePiece: (start: number, end: number, hasHyphen: boolean) => number,
): WordFragments => {
  const count = offsets.length;
  const widths = new Float64Array(count * count);
  const hyphenWidths = new Float64Array(count * count);
  const characters = new Float64Array(count * count);
  const isExplicit = offsets.map((offset) => explicitOffsets.has(offset));
  for (let startIndex = 0; startIndex < count - 1; startIndex++) {
    for (let endIndex = startIndex + 1; endIndex < count; endIndex++) {
      const cell = startIndex * count + endIndex;
      widths[cell] =
        startIndex === 0 && endIndex === count - 1
          ? wordWidth
          : measurePiece(offsets[startIndex], offsets[endIndex], false);
      if (endIndex < count - 1) {
        hyphenWidths[cell] = isExplicit[endIndex]
          ? widths[cell]
          : measurePiece(offsets[startIndex], offsets[endIndex], true);
      }
      characters[cell] = letters[offsets[endIndex]] - letters[offsets[startIndex]];
    }
  }
  return {
    offsets,
    widths,
    hyphenWidths,
    characters,
    startProtrusions: undefined,
    hyphenProtrusion: undefined,
    isExplicit: isExplicit.includes(true) ? isExplicit : undefined,
  };
};

/** Measure a paragraph once, to break it into lines at any width. */
export const prepare = <Style = undefined>(
  input: string | readonly Run<Style>[],
  measure: (text: string, style: Style | undefined) => number,
): Prepared => {
  const runs: readonly Run<Style>[] = typeof input === "string" ? [{ text: input }] : input;
  const text = runs.map((run) => run.text).join("");
  const runEnds = new Int32Array(runs.length);
  let runEnd = 0;
  for (let runIndex = 0; runIndex < runs.length; runIndex++) {
    runEnd += runs[runIndex].text.length;
    runEnds[runIndex] = runEnd;
  }
  const matches = [...text.matchAll(WORD)];
  const words = matches.map((match) => match[0]);
  const starts = matches.map((match) => match.index);
  const widths = new Float64Array(words.length + 1);
  const characters = new Float64Array(words.length + 1);
  const endHangs = new Float64Array(words.length);
  const startHangs = new Float64Array(words.length);
  const measurersByStyle = new Map<Style | undefined, (piece: string) => number>();
  const measurePiece = (piece: string, style: Style | undefined) => {
    let measurer = measurersByStyle.get(style);
    if (measurer === undefined) {
      measurer = createMeasureOnce(
        (pieceText) => measure(pieceText, style),
        "Invalid measured word width",
      );
      measurersByStyle.set(style, measurer);
    }
    return measurer(piece);
  };
  const measureSource = (sourceStart: number, sourceEnd: number, hasHyphen: boolean) => {
    let width = 0;
    let runStart = 0;
    for (let runIndex = 0; runStart < sourceEnd; runIndex++) {
      const pieceStart = Math.max(sourceStart, runStart);
      const pieceEnd = Math.min(sourceEnd, runEnds[runIndex]);
      if (pieceStart < pieceEnd) {
        width += measurePiece(
          `${text.slice(pieceStart, pieceEnd)}${hasHyphen && pieceEnd === sourceEnd ? "-" : ""}`,
          runs[runIndex].style,
        );
      }
      runStart = runEnds[runIndex];
    }
    return width;
  };
  const countLetters = createLetterCounter(words);
  let gapRun = 0;
  const measureGap = (wordIndex: number) => {
    const offset = words.length > 1 ? starts[wordIndex] + words[wordIndex].length : 0;
    while (gapRun < runs.length - 1 && runEnds[gapRun] <= offset) gapRun++;
    return measurePiece(" ", runEnds[gapRun] > offset ? runs[gapRun].style : undefined);
  };
  const space = measureGap(0);
  if (space <= 0) throw new InvalidInputError("Space width must be positive");
  let spaceDeltas: Float64Array | undefined;
  let hyphenation: (WordFragments | undefined)[] | undefined;
  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word = words[wordIndex];
    const start = starts[wordIndex];
    const end = start + word.length;
    const width = measureSource(start, end, false);
    const quote = OPENING_QUOTE.exec(word)?.[0] ?? "";
    const punctuation = TRAILING_PUNCTUATION.exec(word.slice(quote.length))?.[0];
    if (punctuation) {
      endHangs[wordIndex] = Math.min(width, measureSource(end - punctuation.length, end, false));
    }
    if (quote) {
      startHangs[wordIndex] = Math.min(width, measureSource(start, start + quote.length, false));
    }
    widths[wordIndex + 1] = widths[wordIndex] + width;
    const gap = wordIndex > 0 ? measureGap(wordIndex - 1) : space;
    if (spaceDeltas !== undefined || gap !== space) {
      spaceDeltas ??= new Float64Array(words.length);
      spaceDeltas[wordIndex] = spaceDeltas[wordIndex - 1] + gap - space;
    }
    const breakOffsets = getBreakOffsets(word);
    const letters = breakOffsets.length > 0 ? new Float64Array(word.length + 1) : undefined;
    characters[wordIndex + 1] = characters[wordIndex] + countLetters(word, letters);
    if (letters !== undefined) {
      hyphenation ??= Array.from<WordFragments | undefined>({ length: words.length });
      hyphenation[wordIndex] = getFragments(
        width,
        [0, ...breakOffsets, word.length],
        new Set(breakOffsets.filter((offset) => word[offset - 1] !== SOFT_HYPHEN)),
        letters,
        (pieceStart, pieceEnd, hasHyphen) =>
          measureSource(start + pieceStart, start + pieceEnd, hasHyphen),
      );
    }
  }
  if (!Number.isFinite(widths[words.length])) {
    throw new InvalidInputError("Paragraph width must be finite");
  }
  return {
    words,
    widths,
    characters,
    endHangs,
    startHangs,
    startProtrusions: undefined,
    endProtrusions: undefined,
    kerning: undefined,
    spaceDeltas,
    space,
    starts,
    hyphenation,
  };
};

/** Add measured breaks inside words, from a hyphenation dictionary. */
export const addHyphenation = (
  prepared: Prepared,
  hyphenate: (word: string, index: number) => readonly string[],
  measure: (text: string, index: number) => number,
): Prepared => {
  const countLetters = createLetterCounter(prepared.words);
  const hyphenation = prepared.words.map((word, wordIndex) => {
    const existing = prepared.hyphenation?.[wordIndex];
    const parts =
      NO_BREAK_SPACE.test(word) || word.includes(SOFT_HYPHEN) ? [word] : hyphenate(word, wordIndex);
    if (parts.length === 0 || parts.some((part) => part.length === 0) || parts.join("") !== word) {
      throw new InvalidInputError("Hyphenation must partition the source word");
    }
    const letters = parts.length > 1 ? new Float64Array(word.length + 1) : undefined;
    countLetters(word, letters);
    if (letters === undefined) return existing;
    const offsets = [0];
    let offset = 0;
    for (const part of parts) {
      offset += part.length;
      offsets.push(offset);
    }
    if (offsets.some((innerOffset) => Number.isNaN(letters[innerOffset]))) {
      throw new InvalidInputError("Hyphenation must not split a grapheme");
    }
    const explicitOffsets = new Set(
      existing?.offsets.filter((_offset, index) => existing.isExplicit?.[index]) ?? [],
    );
    const measurePiece = createMeasureOnce(
      (piece) => measure(piece, wordIndex),
      "Invalid measured fragment width",
    );
    return getFragments(
      prepared.widths[wordIndex + 1] - prepared.widths[wordIndex],
      explicitOffsets.size === 0
        ? offsets
        : [...new Set([...offsets, ...explicitOffsets])].sort((left, right) => left - right),
      explicitOffsets,
      letters,
      (pieceStart, pieceEnd, hasHyphen) =>
        measurePiece(`${word.slice(pieceStart, pieceEnd)}${hasHyphen ? "-" : ""}`),
    );
  });
  return { ...prepared, hyphenation };
};

/** Measure the kerning across each space, for renderers that set each line as one run of text. */
export const addKerning = (
  prepared: Prepared,
  measure: (text: string, wordIndex: number) => number,
): Prepared => {
  const kerning = new Float64Array(prepared.words.length);
  let segmenter: Intl.Segmenter | undefined;
  const getEdgeGraphemes = (word: string) => {
    if (isPlain(word)) return [word[0], word[word.length - 1]];
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const graphemes = Array.from(segmenter.segment(word), (segment) => segment.segment);
    return [graphemes[0], graphemes[graphemes.length - 1]];
  };
  const measureText = (text: string, wordIndex: number) => {
    const width = measure(text, wordIndex);
    if (!isFiniteNonnegative(width)) throw new InvalidInputError("Invalid measured kerning width");
    return width;
  };
  for (let wordIndex = 1; wordIndex < prepared.words.length; wordIndex++) {
    const last = getEdgeGraphemes(prepared.words[wordIndex - 1])[1];
    const first = getEdgeGraphemes(prepared.words[wordIndex])[0];
    kerning[wordIndex] =
      kerning[wordIndex - 1] +
      measureText(`${last} ${first}`, wordIndex - 1) -
      measureText(last, wordIndex - 1) -
      measureText(" ", wordIndex - 1) -
      measureText(first, wordIndex - 1);
  }
  if (!Number.isFinite(kerning[kerning.length - 1])) {
    throw new InvalidInputError("Invalid measured kerning width");
  }
  return { ...prepared, kerning };
};

/** Add font-aware optical margins, measured on words, word endings and the hyphen. */
export const addOpticalMargins = (
  prepared: Prepared,
  measure: (text: string, wordIndex: number) => OpticalMargins,
): Prepared => {
  const startProtrusions = new Float64Array(prepared.words.length);
  const endProtrusions = new Float64Array(prepared.words.length);
  const measureEdges = (text: string, wordIndex: number) => {
    const margins = measure(text, wordIndex);
    if (!isFiniteNonnegative(margins.start) || !isFiniteNonnegative(margins.end)) {
      throw new InvalidInputError("Optical margins must be finite and nonnegative");
    }
    return margins;
  };
  const hyphenation = prepared.words.map((word, wordIndex) => {
    const margins = measureEdges(word, wordIndex);
    const width = prepared.widths[wordIndex + 1] - prepared.widths[wordIndex];
    startProtrusions[wordIndex] = Math.min(width, margins.start);
    endProtrusions[wordIndex] = Math.min(width, margins.end);
    const fragments = prepared.hyphenation?.[wordIndex];
    if (fragments === undefined) return undefined;
    return {
      ...fragments,
      startProtrusions: Float64Array.from(fragments.offsets, (offset) =>
        offset === word.length ? 0 : measureEdges(word.slice(offset), wordIndex).start,
      ),
      hyphenProtrusion: measureEdges("-", wordIndex).end,
    };
  });
  return { ...prepared, startProtrusions, endProtrusions, hyphenation };
};
