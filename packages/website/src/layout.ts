import type { Prepared } from "fast-justify";

export interface SetLine {
  start: number;
  end: number;
  wordSpacing: number;
  letterSpacing: number;
  startHang: number;
}

export interface Placement {
  x: number;
  y: number;
  width: number;
  wordSpacing: number;
  letterSpacing: number;
}

export interface Mark {
  afterWord: number;
  x: number;
  y: number;
  width: number;
}

export interface Frame {
  placements: Placement[];
  marks: Mark[];
  height: number;
}

export interface Frames {
  ragged: Frame;
  justified: Frame;
  fitted: Frame;
}

export type Mode = keyof Frames;

interface Geometry {
  prepared: Prepared;
  width: number;
  lineHeight: number;
  isRtl: boolean;
}

interface Setting {
  lines: readonly SetLine[];
  starts: Float64Array;
  ends: Float64Array;
  lineIndexes: Int32Array;
}

const JUSTIFIED_LINES = 1;
const countNoBreakSpaces = (prepared: Prepared, firstWord: number, lastWord: number) =>
  prepared.noBreakSpaces === undefined
    ? 0
    : prepared.noBreakSpaces[lastWord] - prepared.noBreakSpaces[firstWord];

const getSpaceDelta = (prepared: Prepared, firstWord: number, lastWord: number) =>
  prepared.spaceDeltas === undefined
    ? 0
    : prepared.spaceDeltas[lastWord] - prepared.spaceDeltas[firstWord];

const getGreedyLines = (prepared: Prepared, width: number, isJustified: boolean) => {
  const lines: SetLine[] = [];
  let start = 0;
  while (start < prepared.words.length) {
    let end = start + 1;
    while (
      end < prepared.words.length &&
      prepared.widths[end + 1] -
        prepared.widths[start] +
        (end - start) * prepared.space +
        getSpaceDelta(prepared, start, end) <=
        width
    ) {
      end++;
    }
    const gaps = end - start - 1;
    const natural =
      prepared.widths[end] -
      prepared.widths[start] +
      gaps * prepared.space +
      getSpaceDelta(prepared, start, end - 1);
    const spaces = gaps + countNoBreakSpaces(prepared, start, end);
    const isLast = end === prepared.words.length;
    lines.push({
      start,
      end,
      wordSpacing: isJustified && !isLast && spaces > 0 ? (width - natural) / spaces : 0,
      letterSpacing: 0,
      startHang: 0,
    });
    start = end;
  }
  return lines;
};

const getSetting = (prepared: Prepared, lines: readonly SetLine[]): Setting => {
  const starts = new Float64Array(prepared.words.length);
  const ends = new Float64Array(prepared.words.length);
  const lineIndexes = new Int32Array(prepared.words.length);
  for (const [lineIndex, line] of lines.entries()) {
    let x = -line.startHang;
    for (let wordIndex = line.start; wordIndex < line.end; wordIndex++) {
      starts[wordIndex] = x;
      ends[wordIndex] =
        x +
        prepared.widths[wordIndex + 1] -
        prepared.widths[wordIndex] +
        (prepared.characters[wordIndex + 1] - prepared.characters[wordIndex]) * line.letterSpacing +
        countNoBreakSpaces(prepared, wordIndex, wordIndex + 1) * line.wordSpacing;
      lineIndexes[wordIndex] = lineIndex;
      x =
        ends[wordIndex] +
        prepared.space +
        getSpaceDelta(prepared, wordIndex, wordIndex + 1) +
        line.wordSpacing +
        line.letterSpacing;
    }
  }
  return { lines, starts, ends, lineIndexes };
};

const getGapMark = (geometry: Geometry, setting: Setting, afterWord: number): Mark => ({
  afterWord,
  x: setting.ends[afterWord],
  y: setting.lineIndexes[afterWord] * geometry.lineHeight,
  width: setting.starts[afterWord + 1] - setting.ends[afterWord],
});

const getRaggedMarks = (geometry: Geometry, setting: Setting) =>
  setting.lines
    .slice(0, -1)
    .map((line, lineIndex) => ({
      afterWord: line.end - 1,
      x: setting.ends[line.end - 1],
      y: lineIndex * geometry.lineHeight,
      width: geometry.width - setting.ends[line.end - 1],
    }))
    .filter((mark) => mark.width >= 1)
    .toSorted((left, right) => right.width - left.width);

const getJustifiedMarks = (geometry: Geometry, setting: Setting) =>
  setting.lines
    .slice(0, -1)
    .filter((line) => line.end - line.start > 1)
    .toSorted((left, right) => right.wordSpacing - left.wordSpacing)
    .slice(0, JUSTIFIED_LINES)
    .flatMap((line) =>
      Array.from({ length: line.end - line.start - 1 }, (_value, index) =>
        getGapMark(geometry, setting, line.start + index),
      ),
    );

const getFrame = (geometry: Geometry, setting: Setting, marks: Mark[]): Frame => {
  const getX = (x: number, width: number) => (geometry.isRtl ? geometry.width - x - width : x);
  return {
    placements: Array.from(setting.starts, (start, wordIndex) => {
      const width = setting.ends[wordIndex] - start;
      return {
        x: getX(start, width),
        y: setting.lineIndexes[wordIndex] * geometry.lineHeight,
        width,
        wordSpacing: setting.lines[setting.lineIndexes[wordIndex]].wordSpacing,
        letterSpacing: setting.lines[setting.lineIndexes[wordIndex]].letterSpacing,
      };
    }),
    marks: marks.map((mark) => ({ ...mark, x: getX(mark.x, mark.width) })),
    height: setting.lines.length * geometry.lineHeight,
  };
};

export const getFrames = (
  prepared: Prepared,
  fittedLines: readonly SetLine[],
  width: number,
  lineHeight: number,
  isRtl: boolean,
): Frames => {
  const geometry = { prepared, width, lineHeight, isRtl };
  const ragged = getSetting(prepared, getGreedyLines(prepared, width, false));
  const justified = getSetting(prepared, getGreedyLines(prepared, width, true));
  const fitted = getSetting(prepared, fittedLines);
  const justifiedMarks = getJustifiedMarks(geometry, justified);
  return {
    ragged: getFrame(geometry, ragged, getRaggedMarks(geometry, ragged)),
    justified: getFrame(geometry, justified, justifiedMarks),
    fitted: getFrame(
      geometry,
      fitted,
      justifiedMarks
        .filter(
          (mark) => fitted.lineIndexes[mark.afterWord] === fitted.lineIndexes[mark.afterWord + 1],
        )
        .map((mark) => getGapMark(geometry, fitted, mark.afterWord)),
    ),
  };
};
