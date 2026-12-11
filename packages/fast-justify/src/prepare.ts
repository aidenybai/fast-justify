import { InvalidInputError } from "./errors";
import { createLetterCounter, isAsciiLetter, isPlain, type Scripts } from "./letters";
import { isFiniteNonnegative } from "./options";

export interface Prepared<Style = unknown> {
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
  /** Prefix sums of the U+00A0 spaces, and the spaces an unbreakable run joins, inside each word, which stretch with word spacing. */
  noBreakSpaces?: Float64Array;
  /** Width of the first space, which stretch and shrink are relative to. */
  space: number;
  /** UTF-16 offset of each word in the joined source text. */
  starts?: readonly number[];
  /** The styled runs the text came from, so `addHyphenation` measures each fragment in its style. */
  runs?: readonly Run<Style>[];
  /** Measured breaks inside each word that has any. */
  hyphenation?: readonly (WordFragments | undefined)[];
  /** Where the script changes, when the paragraph has a script that takes no letter spacing. */
  scripts?: Scripts;
  /** Prefix sums of the words that start with a mark that joins the space before it, when any word does. */
  leadingMarks?: Int32Array;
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
export type Run<Style = unknown> = TextRun<Style> | UnbreakableRun<Style>;

export interface TextRun<Style = unknown> {
  kind?: "text";
  text: string;
  style?: Style;
  startEdge?: never;
  endEdge?: never;
}

/** A run that lines never break inside, such as inline code. Single spaces separate its words. */
export interface UnbreakableRun<Style = unknown> {
  kind: "unbreakable";
  text: string;
  style?: Style;
  /** Width the run's box adds before its text, such as padding and a border. */
  startEdge?: number;
  /** Width the run's box adds after its text. */
  endEdge?: number;
}

export interface OpticalMargins {
  start: number;
  end: number;
}

const NO_BREAK_SPACE = /[ \u00a0\u2007\u202f]/;
const SOFT_HYPHEN = "\u00ad";
const NBSP = "\u00a0";
const TRAILING_PUNCTUATION = /[.,;:!?…’”'"»›«‹،؛؟]+$/u;
const OPENING_QUOTE = /^[“‘"'«‹»›„‚]/u;
// V8 resolves the Unicode properties in a regex literal while it parses the module.
const LETTER_OR_NUMBER_BEFORE = "[\\p{L}\\p{N}]$";
const LETTER_OR_NUMBER_AFTER = "^[\\p{L}\\p{N}]";

const isWordBreak = (code: number) =>
  code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d;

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
      : new RegExp(LETTER_OR_NUMBER_BEFORE, "u").test(word.slice(Math.max(0, index - 2), index))) &&
    (after < 0x80
      ? isAsciiLetterOrNumber(after)
      : new RegExp(LETTER_OR_NUMBER_AFTER, "u").test(word.slice(index + 1, index + 3)))
  );
};

const countCharacter = (word: string, character: string) => {
  let count = 0;
  for (
    let index = word.indexOf(character);
    index >= 0;
    index = word.indexOf(character, index + 1)
  ) {
    count++;
  }
  return count;
};

const getBreakOffsets = (
  word: string,
  start: number,
  isBreakableAt: (position: number) => boolean,
) => {
  const hasHyphen = word.includes("-") || word.includes("\u2010");
  const hasSoftHyphen = word.includes(SOFT_HYPHEN);
  if (!(hasHyphen || hasSoftHyphen) || NO_BREAK_SPACE.test(word)) return [];
  const offsets: number[] = [];
  for (let index = 1; hasHyphen && index < word.length - 1; index++) {
    if (isExplicitHyphen(word, index) && isBreakableAt(start + index + 1)) offsets.push(index + 1);
  }
  for (let index = 1; hasSoftHyphen && index < word.length - 1; index++) {
    if (word[index] === SOFT_HYPHEN && isBreakableAt(start + index + 1)) offsets.push(index + 1);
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

const createSourceMeasure = <Style>(
  runs: readonly Run<Style>[],
  measure: (text: string, style: Style | undefined) => number,
  message: string,
) => {
  const text = runs.map((run) => run.text).join("");
  const runEnds = new Int32Array(runs.length);
  const joinedRuns = runs.some((run) => run.kind === "unbreakable")
    ? new Int32Array(text.length)
    : undefined;
  const edges = joinedRuns === undefined ? undefined : new Float64Array(runs.length * 2);
  let runEnd = 0;
  for (let runIndex = 0; runIndex < runs.length; runIndex++) {
    const run = runs[runIndex];
    const runStart = runEnd;
    runEnd += run.text.length;
    runEnds[runIndex] = runEnd;
    if (run.kind !== "unbreakable") {
      if (run.startEdge !== undefined || run.endEdge !== undefined) {
        throw new InvalidInputError("Only an unbreakable run can have edges");
      }
      continue;
    }
    if (joinedRuns === undefined || edges === undefined) continue;
    const startEdge = run.startEdge ?? 0;
    const endEdge = run.endEdge ?? 0;
    if (!isFiniteNonnegative(startEdge) || !isFiniteNonnegative(endEdge)) {
      throw new InvalidInputError("Run edges must be finite and nonnegative");
    }
    if (
      (startEdge > 0 && (run.text.length === 0 || isWordBreak(run.text.charCodeAt(0)))) ||
      (endEdge > 0 &&
        (run.text.length === 0 || isWordBreak(run.text.charCodeAt(run.text.length - 1))))
    ) {
      throw new InvalidInputError("A run's edges must sit on text, not on a space");
    }
    edges[runIndex * 2] = startEdge;
    edges[runIndex * 2 + 1] = endEdge;
    let first = runStart;
    let last = runEnd - 1;
    while (first <= last && isWordBreak(text.charCodeAt(first))) first++;
    while (last >= first && isWordBreak(text.charCodeAt(last))) last--;
    for (let index = first; index <= last; index++) {
      const code = text.charCodeAt(index);
      if (isWordBreak(code) && (code !== 0x20 || isWordBreak(text.charCodeAt(index + 1)))) {
        throw new InvalidInputError(
          "An unbreakable run can only separate its words with single spaces",
        );
      }
      joinedRuns[index] = runIndex + 1;
    }
  }
  const isBreakableAt = (position: number) =>
    joinedRuns === undefined ||
    joinedRuns[position - 1] === 0 ||
    joinedRuns[position - 1] !== joinedRuns[position];
  const measurersByStyle = new Map<Style | undefined, (piece: string) => number>();
  const measurePiece = (piece: string, style: Style | undefined) => {
    let measurer = measurersByStyle.get(style);
    if (measurer === undefined) {
      measurer = createMeasureOnce((pieceText) => measure(pieceText, style), message);
      measurersByStyle.set(style, measurer);
    }
    return measurer(piece);
  };
  const getRunIndex = (position: number) => {
    let firstRun = 0;
    let lastRun = runs.length - 1;
    while (firstRun < lastRun) {
      const middleRun = (firstRun + lastRun) >> 1;
      if (runEnds[middleRun] > position) lastRun = middleRun;
      else firstRun = middleRun + 1;
    }
    return firstRun;
  };
  const measureSource = (sourceStart: number, sourceEnd: number, hasHyphen: boolean) => {
    const firstRun = getRunIndex(sourceStart);
    let width = 0;
    let runStart = firstRun > 0 ? runEnds[firstRun - 1] : 0;
    for (let runIndex = firstRun; runStart < sourceEnd; runIndex++) {
      const pieceStart = Math.max(sourceStart, runStart);
      const pieceEnd = Math.min(sourceEnd, runEnds[runIndex]);
      if (pieceStart < pieceEnd) {
        width += measurePiece(
          `${text.slice(pieceStart, pieceEnd)}${hasHyphen && pieceEnd === sourceEnd ? "-" : ""}`,
          runs[runIndex].style,
        );
        if (edges !== undefined && pieceStart === runStart) width += edges[runIndex * 2];
        if (edges !== undefined && pieceEnd === runEnds[runIndex]) width += edges[runIndex * 2 + 1];
      }
      runStart = runEnds[runIndex];
    }
    return width;
  };
  return { text, runEnds, joinedRuns, getRunIndex, isBreakableAt, measurePiece, measureSource };
};

/** Measure a paragraph once, to break it into lines at any width. */
export const prepare = <Style = undefined>(
  input: string | readonly Run<Style>[],
  measure: (text: string, style: Style | undefined) => number,
): Prepared<Style> => {
  const runs: readonly Run<Style>[] = typeof input === "string" ? [{ text: input }] : input;
  const source = createSourceMeasure(runs, measure, "Invalid measured word width");
  const text = source.text;
  const runEnds = source.runEnds;
  const measureSource = source.measureSource;
  const words: string[] = [];
  const starts: number[] = [];
  const joinedRuns = source.joinedRuns;
  for (let index = 0; index < text.length; index++) {
    if (isWordBreak(text.charCodeAt(index))) continue;
    const start = index;
    while (
      index < text.length &&
      (!isWordBreak(text.charCodeAt(index)) || (joinedRuns !== undefined && joinedRuns[index] > 0))
    ) {
      index++;
    }
    words.push(text.slice(start, index));
    starts.push(start);
  }
  const widths = new Float64Array(words.length + 1);
  const characters = new Float64Array(words.length + 1);
  const endHangs = new Float64Array(words.length);
  const startHangs = new Float64Array(words.length);
  const letterCounter = createLetterCounter(words);
  let gapRun = 0;
  const measureGap = (wordIndex: number) => {
    const offset = words.length > 1 ? starts[wordIndex] + words[wordIndex].length : 0;
    while (gapRun < runs.length - 1 && runEnds[gapRun] <= offset) gapRun++;
    return source.measurePiece(" ", runEnds[gapRun] > offset ? runs[gapRun].style : undefined);
  };
  const space = measureGap(0);
  if (space <= 0) throw new InvalidInputError("Space width must be positive");
  let spaceDeltas: Float64Array | undefined;
  let noBreakSpaces: Float64Array | undefined;
  let hyphenation: (WordFragments | undefined)[] | undefined;
  for (let wordIndex = 0; wordIndex < words.length; wordIndex++) {
    const word = words[wordIndex];
    const start = starts[wordIndex];
    const end = start + word.length;
    const width = measureSource(start, end, false);
    const quote = isAsciiLetterOrNumber(word.charCodeAt(0))
      ? ""
      : (OPENING_QUOTE.exec(word)?.[0] ?? "");
    const punctuation = isAsciiLetterOrNumber(word.charCodeAt(word.length - 1))
      ? undefined
      : TRAILING_PUNCTUATION.exec(word.slice(quote.length))?.[0];
    if (punctuation) {
      endHangs[wordIndex] = Math.min(width, measureSource(end - punctuation.length, end, false));
    }
    if (quote) {
      startHangs[wordIndex] = Math.min(width, measureSource(start, start + quote.length, false));
    }
    widths[wordIndex + 1] = widths[wordIndex] + width;
    const gap = wordIndex > 0 && runs.length > 1 ? measureGap(wordIndex - 1) : space;
    if (spaceDeltas !== undefined || gap !== space) {
      spaceDeltas ??= new Float64Array(words.length);
      spaceDeltas[wordIndex] = spaceDeltas[wordIndex - 1] + gap - space;
    }
    const wordNoBreakSpaces =
      countCharacter(word, NBSP) + (joinedRuns === undefined ? 0 : countCharacter(word, " "));
    if (noBreakSpaces !== undefined || wordNoBreakSpaces > 0) {
      noBreakSpaces ??= new Float64Array(words.length + 1);
      noBreakSpaces[wordIndex + 1] = noBreakSpaces[wordIndex] + wordNoBreakSpaces;
    }
    const breakOffsets = getBreakOffsets(word, start, source.isBreakableAt);
    const letters = breakOffsets.length > 0 ? new Float64Array(word.length + 1) : undefined;
    characters[wordIndex + 1] = characters[wordIndex] + letterCounter.count(word, letters);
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
    noBreakSpaces,
    space,
    starts,
    runs,
    hyphenation,
    scripts: letterCounter.getScripts(),
    leadingMarks: letterCounter.getLeadingMarks(),
  };
};

/** Add measured breaks inside words, from a hyphenation dictionary. */
export const addHyphenation = <Style>(
  prepared: Prepared<Style>,
  hyphenate: (word: string, index: number) => readonly string[],
  measure: (text: string, style: Style | undefined) => number,
): Prepared<Style> => {
  if (prepared.startProtrusions !== undefined) {
    throw new InvalidInputError("Add hyphenation before optical margins");
  }
  const letterCounter = createLetterCounter(prepared.words);
  const runs = prepared.runs;
  const starts = prepared.starts;
  const source = createSourceMeasure(runs ?? [], measure, "Invalid measured fragment width");
  const hyphenation = prepared.words.map((word, wordIndex) => {
    const existing = prepared.hyphenation?.[wordIndex];
    const parts =
      NO_BREAK_SPACE.test(word) || word.includes(SOFT_HYPHEN) ? [word] : hyphenate(word, wordIndex);
    let end = 0;
    for (let partIndex = 0; partIndex < parts.length && end >= 0; partIndex++) {
      const part = parts[partIndex];
      end = part.length > 0 && word.startsWith(part, end) ? end + part.length : -1;
    }
    if (end !== word.length)
      throw new InvalidInputError("Hyphenation must partition the source word");
    const letters = parts.length > 1 ? new Float64Array(word.length + 1) : undefined;
    letterCounter.count(word, letters);
    if (letters === undefined) return existing;
    const offsets = [0];
    let offset = 0;
    for (const part of parts) {
      offset += part.length;
      if (starts === undefined || source.isBreakableAt(starts[wordIndex] + offset)) {
        offsets.push(offset);
      }
    }
    if (offsets.length === 2) return existing;
    if (offsets.some((innerOffset) => Number.isNaN(letters[innerOffset]))) {
      throw new InvalidInputError("Hyphenation must not split a grapheme");
    }
    const explicitOffsets = new Set(
      existing?.offsets.filter((_offset, index) => existing.isExplicit?.[index]) ?? [],
    );
    return getFragments(
      prepared.widths[wordIndex + 1] - prepared.widths[wordIndex],
      explicitOffsets.size === 0
        ? offsets
        : [...new Set([...offsets, ...explicitOffsets])].sort((left, right) => left - right),
      explicitOffsets,
      letters,
      (pieceStart, pieceEnd, hasHyphen) =>
        runs === undefined || starts === undefined
          ? source.measurePiece(
              `${word.slice(pieceStart, pieceEnd)}${hasHyphen ? "-" : ""}`,
              undefined,
            )
          : source.measureSource(
              starts[wordIndex] + pieceStart,
              starts[wordIndex] + pieceEnd,
              hasHyphen,
            ),
    );
  });
  return { ...prepared, hyphenation };
};

/** Measure the kerning across each space, for renderers that set each line as one run of text. */
export const addKerning = <Style>(
  prepared: Prepared<Style>,
  measure: (text: string, style: Style | undefined) => number,
): Prepared<Style> => {
  const kerning = new Float64Array(prepared.words.length);
  const runs = prepared.runs ?? [];
  const starts = prepared.starts;
  const source = createSourceMeasure(runs, measure, "Invalid measured kerning width");
  let segmenter: Intl.Segmenter | undefined;
  const getEdgeGraphemes = (word: string) => {
    if (isPlain(word)) return [word[0], word[word.length - 1]];
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const graphemes = Array.from(segmenter.segment(word), (segment) => segment.segment);
    return [graphemes[0], graphemes[graphemes.length - 1]];
  };
  const hasOneStyle = (fromRun: number, toRun: number) => {
    for (let runIndex = fromRun + 1; runIndex <= toRun; runIndex++) {
      if (runs[runIndex].text.length > 0 && runs[runIndex].style !== runs[fromRun].style) {
        return false;
      }
    }
    return true;
  };
  for (let wordIndex = 1; wordIndex < prepared.words.length; wordIndex++) {
    const word = prepared.words[wordIndex - 1];
    const last = getEdgeGraphemes(word)[1];
    const first = getEdgeGraphemes(prepared.words[wordIndex])[0];
    const wordEnd = starts === undefined ? 0 : starts[wordIndex - 1] + word.length;
    const spaceRun = source.getRunIndex(wordEnd);
    const isKernedBefore = hasOneStyle(source.getRunIndex(wordEnd - last.length), spaceRun);
    const isKernedAfter = hasOneStyle(
      spaceRun,
      starts === undefined ? 0 : source.getRunIndex(starts[wordIndex] + first.length - 1),
    );
    const style = runs[spaceRun]?.style;
    kerning[wordIndex] =
      isKernedBefore && isKernedAfter
        ? kerning[wordIndex - 1] +
          source.measurePiece(`${last} ${first}`, style) -
          source.measurePiece(last, style) -
          source.measurePiece(" ", style) -
          source.measurePiece(first, style)
        : kerning[wordIndex - 1] +
          (isKernedBefore
            ? source.measurePiece(`${last} `, style) -
              source.measurePiece(last, style) -
              source.measurePiece(" ", style)
            : 0) +
          (isKernedAfter
            ? source.measurePiece(` ${first}`, style) -
              source.measurePiece(" ", style) -
              source.measurePiece(first, style)
            : 0);
    if (!Number.isFinite(kerning[wordIndex])) {
      throw new InvalidInputError("Invalid measured kerning width");
    }
  }
  return { ...prepared, kerning };
};

/** Add font-aware optical margins, measured on words, word endings and the hyphen. */
export const addOpticalMargins = <Style>(
  prepared: Prepared<Style>,
  measure: (text: string, wordIndex: number) => OpticalMargins,
): Prepared<Style> => {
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
