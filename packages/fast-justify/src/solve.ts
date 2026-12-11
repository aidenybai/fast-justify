import {
  createLine,
  fitLine,
  getEmergencyLooseFloor,
  getOverflowCost,
  isClearlyTooLoose,
  isClearlyTooTight,
  isTooLoose,
  type Line,
} from "./fit";
import { InvalidInputError } from "./errors";
import { createLeadingMarkTest } from "./letters";
import { getWidths, resolveOptions, type Measure, type Options } from "./options";
import type { Prepared, WordFragments } from "./prepare";

export interface Layout {
  lines: Line[];
  demerits: number;
  /** Number of lines the search scored. */
  candidates: number;
}

type Pass = "fit" | "emergency" | "overflow";

interface Search {
  widths: readonly number[];
  lineCount: number;
  stateCount: number;
  openLineCount: number;
  finalOffset: number;
  finalCount: number;
  costs: Float64Array;
  previous: Int32Array;
  candidates: number;
}

const FITNESS_CLASSES = 4;
const ADJACENT_PENALTY = 100;
const HYPHEN_PENALTY = 50;
const CONSECUTIVE_HYPHEN_PENALTY = 200;
const FINAL_HYPHEN_PENALTY = 200;
const EXPLICIT_HYPHEN_PENALTY = 20;
const DOMINANCE_MARGIN = 1e-9;

const getLineWidth = (widths: readonly number[], lineIndex: number) =>
  widths[Math.min(lineIndex, widths.length - 1)];

const createArrays = (length: number, floatCount: number, intCount: number, byteCount: number) => {
  let floatOffset = 0;
  let intOffset = floatCount * length * Float64Array.BYTES_PER_ELEMENT;
  let byteOffset = intOffset + intCount * length * Int32Array.BYTES_PER_ELEMENT;
  const buffer = new ArrayBuffer(byteOffset + byteCount * length);
  return {
    takeFloats: () => {
      const view = new Float64Array(buffer, floatOffset, length);
      floatOffset += length * Float64Array.BYTES_PER_ELEMENT;
      return view;
    },
    takeInts: () => {
      const view = new Int32Array(buffer, intOffset, length);
      intOffset += length * Int32Array.BYTES_PER_ELEMENT;
      return view;
    },
    takeBytes: () => {
      const view = new Uint8Array(buffer, byteOffset, length);
      byteOffset += length;
      return view;
    },
  };
};

const createSearch = (
  widths: readonly number[],
  targetLines: number,
  breakCount: number,
): Search => {
  const lineCount = targetLines > 0 ? targetLines + 1 : widths.length;
  const stateCount = FITNESS_CLASSES * lineCount;
  const arrays = createArrays((breakCount + 1) * stateCount, 1, 1, 0);
  return {
    widths,
    lineCount,
    stateCount,
    openLineCount: targetLines > 0 ? targetLines : lineCount,
    finalOffset: targetLines * FITNESS_CLASSES,
    finalCount: targetLines > 0 ? FITNESS_CLASSES : stateCount,
    costs: arrays.takeFloats(),
    previous: arrays.takeInts(),
    candidates: 0,
  };
};

const resetSearch = (search: Search) => {
  search.costs.fill(Infinity);
  search.costs[1] = 0;
};

const hasFiniteCost = (costs: Float64Array, from: number, count: number) => {
  for (let slot = from; slot < from + count; slot++) if (costs[slot] !== Infinity) return true;
  return false;
};

const hasReachedEnd = (search: Search, lastBreak: number) =>
  hasFiniteCost(
    search.costs,
    lastBreak * search.stateCount + search.finalOffset,
    search.finalCount,
  );

const addCandidate = (
  costs: Float64Array,
  previous: Int32Array,
  base: number,
  target: number,
  line: Line,
  isContinued: boolean,
) => {
  for (let fitness = 0; fitness < FITNESS_CLASSES; fitness++) {
    const cost =
      costs[base + fitness] +
      line.demerits +
      (isContinued && Math.abs(fitness - line.fitness) > 1 ? ADJACENT_PENALTY : 0);
    if (cost < costs[target]) {
      costs[target] = cost;
      previous[target] = base + fitness;
    }
  }
};

const getCheapestSlot = (costs: Float64Array, from: number, count: number) => {
  let cheapest = from;
  for (let slot = from + 1; slot < from + count; slot++) {
    if (costs[slot] < costs[cheapest]) cheapest = slot;
  }
  return cheapest;
};

const traceLayout = (
  search: Search,
  lastBreak: number,
  fitCandidate: (start: number, end: number, width: number) => Line,
): Layout => {
  const terminal = getCheapestSlot(
    search.costs,
    lastBreak * search.stateCount + search.finalOffset,
    search.finalCount,
  );
  const lines: Line[] = [];
  for (let slot = terminal; slot >= search.stateCount; slot = search.previous[slot]) {
    const source = search.previous[slot];
    const start = Math.floor(source / search.stateCount);
    const lineIndex = Math.floor((source % search.stateCount) / FITNESS_CLASSES);
    const line = {
      ...fitCandidate(
        start,
        Math.floor(slot / search.stateCount),
        getLineWidth(search.widths, lineIndex),
      ),
    };
    if (start > 0 && Math.abs((source % FITNESS_CLASSES) - line.fitness) > 1) {
      line.demerits += ADJACENT_PENALTY;
    }
    lines.push(line);
  }
  return {
    lines: lines.reverse(),
    demerits: search.costs[terminal],
    candidates: search.candidates,
  };
};

const hasMonotoneWidths = (prepared: Prepared, options: Options) => {
  if (!(prepared.space * (1 - options.shrink) >= options.letterSpacing)) return false;
  const kerning = prepared.kerning;
  const spaceDeltas = prepared.spaceDeltas;
  for (
    let wordIndex = 1;
    (kerning !== undefined || spaceDeltas !== undefined) && wordIndex < prepared.words.length;
    wordIndex++
  ) {
    const adjustment =
      (kerning === undefined ? 0 : kerning[wordIndex] - kerning[wordIndex - 1]) +
      (spaceDeltas === undefined ? 0 : spaceDeltas[wordIndex] - spaceDeltas[wordIndex - 1]);
    if (!(prepared.space * (1 - options.shrink) + adjustment >= options.letterSpacing)) {
      return false;
    }
  }
  const noBreakSpaces = prepared.noBreakSpaces;
  for (let wordIndex = 0; wordIndex < prepared.words.length; wordIndex++) {
    const width = prepared.widths[wordIndex + 1] - prepared.widths[wordIndex];
    const characters = prepared.characters[wordIndex + 1] - prepared.characters[wordIndex];
    const shrinkableSpaces =
      noBreakSpaces === undefined
        ? 0
        : (noBreakSpaces[wordIndex + 1] - noBreakSpaces[wordIndex]) * prepared.space;
    if (!(width >= characters * options.letterSpacing + shrinkableSpaces * options.shrink)) {
      return false;
    }
  }
  return true;
};

const getWidest = (widths: readonly number[]) => {
  let widest = widths[0];
  for (let index = 1; index < widths.length; index++) widest = Math.max(widest, widths[index]);
  return widest;
};

const getNarrowest = (widths: readonly number[]) => {
  let narrowest = widths[0];
  for (let index = 1; index < widths.length; index++) {
    narrowest = Math.min(narrowest, widths[index]);
  }
  return narrowest;
};

const getCheapestCost = (costs: Float64Array, from: number) =>
  Math.min(costs[from], costs[from + 1], costs[from + 2], costs[from + 3]);

const getOverflowThreshold = (search: Search, start: number, end: number) => {
  let worst = 0;
  const last = Math.min(start, search.lineCount - 1);
  for (let lineIndex = Math.min(2, search.lineCount - 1); lineIndex <= last; lineIndex++) {
    const from = end * search.stateCount + lineIndex * FITNESS_CLASSES;
    worst = Math.max(
      worst,
      Math.min(
        search.costs[from],
        (getCheapestCost(search.costs, from) + ADJACENT_PENALTY) * (1 + DOMINANCE_MARGIN),
      ),
    );
  }
  return worst;
};

const hasMonotoneFragments = (
  hyphenation: readonly (WordFragments | undefined)[] | undefined,
  options: Options,
) => {
  if (hyphenation === undefined) return true;
  for (const fragments of hyphenation) {
    if (fragments === undefined) continue;
    const count = fragments.offsets.length;
    for (let endIndex = 1; endIndex < count; endIndex++) {
      for (let startIndex = 0; startIndex < endIndex; startIndex++) {
        const cell = startIndex * count + endIndex;
        const characters = fragments.characters[cell];
        if (!(fragments.widths[cell] >= characters * options.letterSpacing)) return false;
        if (startIndex === 0) continue;
        const previous = cell - count;
        const addedCharacters = fragments.characters[previous] - characters;
        if (
          !(
            fragments.widths[previous] - fragments.widths[cell] >=
            addedCharacters * options.letterSpacing
          ) ||
          (endIndex < count - 1 &&
            !(
              fragments.hyphenWidths[previous] - fragments.hyphenWidths[cell] >=
              addedCharacters * options.letterSpacing
            ))
        ) {
          return false;
        }
      }
    }
  }
  return true;
};

interface Reach {
  widest: number;
  narrowest: number;
  maxOpening: number;
  isRejecting: boolean;
}

const isBeyondReach = (
  search: Search,
  options: Options,
  line: Line,
  start: number,
  end: number,
  reach: Reach,
) => {
  const overflowBound =
    line.residual + (reach.widest - line.width) + reach.maxOpening - line.startHang;
  return (
    overflowBound < -0.01 &&
    (reach.isRejecting ||
      1 + getOverflowCost(overflowBound, options.mode) >= getOverflowThreshold(search, start, end))
  );
};

interface BreakGraph {
  lastBreak: number;
  /** The word a line starting at each break begins in. */
  words: Int32Array;
  parts: Int32Array;
  offsets: Int32Array;
  isExplicit: Uint8Array;
  /** The word a line ending at each break ends in. */
  lastWords: Int32Array;
  startNaturals: Float64Array;
  endNaturals: Float64Array;
  startCharacters: Float64Array;
  endCharacters: Float64Array;
  startSpaces: Int32Array;
  endSpaces: Int32Array;
}

const getCell = (fragments: WordFragments, startIndex: number, endIndex: number) =>
  startIndex * fragments.offsets.length + endIndex;

const createBreakGraph = (prepared: Prepared): BreakGraph => {
  const hyphenation = prepared.hyphenation;
  const wordCount = prepared.words.length;
  let lastBreak = wordCount;
  for (let wordIndex = 0; hyphenation !== undefined && wordIndex < wordCount; wordIndex++) {
    const fragments = hyphenation[wordIndex];
    if (fragments !== undefined) lastBreak += fragments.offsets.length - 2;
  }
  const size = lastBreak + 1;
  const noBreakSpaces = prepared.noBreakSpaces;
  const arrays = createArrays(size, 4, noBreakSpaces === undefined ? 4 : 6, 1);
  const words = arrays.takeInts();
  const lastWords = arrays.takeInts();
  const graph: BreakGraph = {
    lastBreak,
    words,
    parts: arrays.takeInts(),
    offsets: arrays.takeInts(),
    isExplicit: arrays.takeBytes(),
    lastWords,
    startNaturals: arrays.takeFloats(),
    endNaturals: arrays.takeFloats(),
    startCharacters: arrays.takeFloats(),
    endCharacters: arrays.takeFloats(),
    startSpaces: noBreakSpaces === undefined ? words : arrays.takeInts(),
    endSpaces: noBreakSpaces === undefined ? lastWords : arrays.takeInts(),
  };
  const widths = prepared.widths;
  const characters = prepared.characters;
  const kerning = prepared.kerning;
  const spaceDeltas = prepared.spaceDeltas;
  const hasLeadingMark = createLeadingMarkTest();
  let node = 0;
  let leadingMarks = 0;
  for (let wordIndex = 0; wordIndex < wordCount; wordIndex++) {
    const kern =
      (kerning === undefined ? 0 : kerning[wordIndex]) +
      (spaceDeltas === undefined ? 0 : spaceDeltas[wordIndex]);
    const spacesBefore = wordIndex + (noBreakSpaces === undefined ? 0 : noBreakSpaces[wordIndex]);
    if (hasLeadingMark(prepared.words[wordIndex])) leadingMarks++;
    const charactersBefore = characters[wordIndex] + wordIndex - leadingMarks;
    graph.startNaturals[node] = widths[wordIndex] + kern;
    graph.startCharacters[node] = charactersBefore;
    if (noBreakSpaces !== undefined) graph.startSpaces[node] = spacesBefore;
    node++;
    const fragments = hyphenation?.[wordIndex];
    const count = fragments === undefined ? 0 : fragments.offsets.length;
    for (let partIndex = 1; fragments !== undefined && partIndex < count - 1; partIndex++) {
      const isExplicit = fragments.isExplicit?.[partIndex] ? 1 : 0;
      const head = getCell(fragments, partIndex, count - 1);
      const tail = getCell(fragments, 0, partIndex);
      graph.words[node] = wordIndex;
      graph.lastWords[node] = wordIndex;
      graph.parts[node] = partIndex;
      graph.offsets[node] = fragments.offsets[partIndex];
      graph.isExplicit[node] = isExplicit;
      graph.startNaturals[node] = widths[wordIndex + 1] - fragments.widths[head] + kern;
      graph.startCharacters[node] =
        characters[wordIndex + 1] - fragments.characters[head] + wordIndex - leadingMarks;
      graph.endNaturals[node] = widths[wordIndex] + fragments.hyphenWidths[tail] + kern;
      graph.endCharacters[node] = charactersBefore + fragments.characters[tail] + 1 - isExplicit;
      if (noBreakSpaces !== undefined) {
        graph.startSpaces[node] = spacesBefore;
        graph.endSpaces[node] = spacesBefore;
      }
      node++;
    }
    graph.words[node] = wordIndex + 1;
    graph.lastWords[node] = wordIndex;
    graph.endNaturals[node] = widths[wordIndex + 1] + kern;
    graph.endCharacters[node] = characters[wordIndex + 1] + wordIndex - leadingMarks;
    if (noBreakSpaces !== undefined) {
      graph.endSpaces[node] = wordIndex + noBreakSpaces[wordIndex + 1];
    }
  }
  return graph;
};

const getPieceCell = (graph: BreakGraph, fragments: WordFragments, start: number, end: number) =>
  getCell(
    fragments,
    graph.parts[start],
    graph.offsets[end] > 0 ? graph.parts[end] : fragments.offsets.length - 1,
  );

const getPieceNatural = (prepared: Prepared, graph: BreakGraph, start: number, end: number) => {
  const fragments = prepared.hyphenation?.[graph.words[start]];
  if (fragments === undefined) return 0;
  const cell = getPieceCell(graph, fragments, start, end);
  return graph.offsets[end] > 0 ? fragments.hyphenWidths[cell] : fragments.widths[cell];
};

const getNatural = (prepared: Prepared, graph: BreakGraph, start: number, end: number) => {
  const gaps = graph.lastWords[end] - graph.words[start];
  return gaps === 0 && graph.offsets[start] + graph.offsets[end] > 0
    ? getPieceNatural(prepared, graph, start, end)
    : graph.endNaturals[end] - graph.startNaturals[start] + gaps * prepared.space;
};

const countCharacters = (prepared: Prepared, graph: BreakGraph, start: number, end: number) =>
  graph.lastWords[end] === graph.words[start] && graph.offsets[start] + graph.offsets[end] > 0
    ? countPieceCharacters(prepared, graph, start, end)
    : graph.endCharacters[end] - graph.startCharacters[start];

const countRaggedLines = (prepared: Prepared, graph: BreakGraph, widths: readonly number[]) => {
  let count = 0;
  for (let start = 0; start < graph.lastBreak; count++) {
    let end = start + 1;
    while (
      end < graph.lastBreak &&
      getNatural(prepared, graph, start, end + 1) <= getLineWidth(widths, count)
    ) {
      end++;
    }
    start = end;
  }
  return count;
};

const getTargetLineCount = (
  prepared: Prepared,
  graph: BreakGraph,
  widths: readonly number[],
  options: Options,
) => {
  const count =
    options.lineCount === "ragged"
      ? countRaggedLines(prepared, graph, widths)
      : (options.lineCount ?? 0);
  return count <= graph.lastBreak ? count : 0;
};

const countPieceCharacters = (
  prepared: Prepared,
  graph: BreakGraph,
  start: number,
  end: number,
) => {
  const fragments = prepared.hyphenation?.[graph.words[start]];
  if (fragments === undefined) return 0;
  return (
    fragments.characters[getPieceCell(graph, fragments, start, end)] +
    (graph.offsets[end] > 0 ? 1 - graph.isExplicit[end] : 0)
  );
};

const fillStartHangs = (
  hangs: Float64Array,
  prepared: Prepared,
  graph: BreakGraph,
  options: Options,
) => {
  for (let index = 0; index < graph.lastBreak; index++) {
    const firstWord = graph.words[index];
    const isPiece = graph.offsets[index] > 0;
    hangs[index] = Math.max(
      (isPiece ? 0 : prepared.startHangs[firstWord]) * options.hangQuotes,
      ((isPiece
        ? prepared.hyphenation?.[firstWord]?.startProtrusions?.[graph.parts[index]]
        : prepared.startProtrusions?.[firstWord]) ?? 0) * options.protrusion,
    );
  }
};

const fillEndHangs = (
  hangs: Float64Array,
  prepared: Prepared,
  graph: BreakGraph,
  options: Options,
) => {
  for (let index = 1; index <= graph.lastBreak; index++) {
    const lastWord = graph.lastWords[index];
    const isPiece = graph.offsets[index] > 0;
    hangs[index] = Math.max(
      (isPiece ? 0 : prepared.endHangs[lastWord]) * options.hangPunctuation,
      ((isPiece
        ? prepared.hyphenation?.[lastWord]?.hyphenProtrusion
        : prepared.endProtrusions?.[lastWord]) ?? 0) * options.protrusion,
    );
  }
};

const getHyphenPenalty = (graph: BreakGraph, start: number, end: number) => {
  const isAfterHyphen = graph.offsets[start] > 0;
  if (graph.offsets[end] === 0)
    return end === graph.lastBreak && isAfterHyphen ? FINAL_HYPHEN_PENALTY : 0;
  return (
    (graph.isExplicit[end] === 0 ? HYPHEN_PENALTY : EXPLICIT_HYPHEN_PENALTY) +
    (isAfterHyphen ? CONSECUTIVE_HYPHEN_PENALTY : 0)
  );
};

const getWidestHang = (hangs: Float64Array) => {
  let widest = 0;
  for (let index = 0; index < hangs.length; index++) widest = Math.max(widest, hangs[index]);
  return widest;
};

export const createSolver = (prepared: Prepared, options: Options) => {
  const graph = createBreakGraph(prepared);
  const lastBreak = graph.lastBreak;
  const words = graph.words;
  const lastWords = graph.lastWords;
  const offsets = graph.offsets;
  const startNaturals = graph.startNaturals;
  const endNaturals = graph.endNaturals;
  const startCharacters = graph.startCharacters;
  const endCharacters = graph.endCharacters;
  const startSpaces = graph.startSpaces;
  const endSpaces = graph.endSpaces;
  const space = prepared.space;
  const arrays = createArrays(lastBreak + 1, 4, 3, 0);
  const startHangs = arrays.takeFloats();
  const endHangs = arrays.takeFloats();
  fillStartHangs(startHangs, prepared, graph, options);
  fillEndHangs(endHangs, prepared, graph, options);
  const scratch = createLine();
  const maxOpening = getWidestHang(startHangs);
  const isMonotone =
    hasMonotoneWidths(prepared, options) && hasMonotoneFragments(prepared.hyphenation, options);
  const reachable = arrays.takeInts();
  const firstLines = arrays.takeInts();
  const lastLines = arrays.takeInts();
  const cheapest = arrays.takeFloats();
  const cheapestAfter = arrays.takeFloats();
  const fitCandidate = (
    start: number,
    end: number,
    width: number,
    natural: number,
    characters: number,
    isEmergency: boolean,
  ) => {
    const line = fitLine(
      scratch,
      width,
      natural,
      characters,
      endSpaces[end] - startSpaces[start],
      endHangs[end],
      startHangs[start],
      end === lastBreak,
      start > 0,
      space,
      options,
      isEmergency,
    );
    if (offsets[start] + offsets[end] > 0) line.demerits += getHyphenPenalty(graph, start, end);
    return line;
  };
  return (widths: readonly number[]): Layout => {
    const search = createSearch(
      widths,
      getTargetLineCount(prepared, graph, widths, options),
      lastBreak,
    );
    const reach: Reach = {
      widest: getWidest(widths),
      narrowest: getNarrowest(widths),
      maxOpening,
      isRejecting: false,
    };
    const costs = search.costs;
    const previous = search.previous;
    const stateCount = search.stateCount;
    const lineCount = search.lineCount;
    const openLineCount = search.openLineCount;
    const narrowest = reach.narrowest;
    const runPass = (pass: Pass) => {
      const isEmergency = pass !== "fit";
      const isRejecting = !isEmergency && options.mode === "balanced";
      const isRejectingOverflow = isRejecting || pass === "emergency";
      reach.isRejecting = isRejectingOverflow;
      resetSearch(search);
      let candidates = 0;
      let reachableCount = 1;
      let looseFrom = 1;
      reachable[0] = 0;
      for (let end = 1; end <= lastBreak; end++) {
        const isSkippingLoose = isRejecting && end < lastBreak;
        const isBoundingLoose = isEmergency && isMonotone && lineCount === 1 && end < lastBreak;
        const lastWord = lastWords[end];
        const endNatural = endNaturals[end];
        const endCharacter = endCharacters[end];
        const endSpace = endSpaces[end];
        const room = widths[0] + endHangs[end] + maxOpening;
        if ((isSkippingLoose && isMonotone) || isBoundingLoose) {
          while (looseFrom < reachableCount) {
            const start = reachable[looseFrom];
            const gaps = lastWord - words[start];
            const isPiece = gaps === 0 && offsets[start] + offsets[end] > 0;
            if (
              isClearlyTooLoose(
                space,
                endSpace - startSpaces[start],
                isPiece
                  ? getPieceNatural(prepared, graph, start, end)
                  : endNatural - startNaturals[start] + gaps * space,
                isPiece
                  ? countPieceCharacters(prepared, graph, start, end)
                  : endCharacter - startCharacters[start],
                narrowest,
                options,
              )
            ) {
              break;
            }
            looseFrom++;
          }
        } else {
          looseFrom = reachableCount;
        }
        for (let index = looseFrom - 1; index >= 0; index--) {
          const start = reachable[index];
          const gaps = lastWord - words[start];
          const isPiece = gaps === 0 && offsets[start] + offsets[end] > 0;
          const natural = isPiece
            ? getPieceNatural(prepared, graph, start, end)
            : endNatural - startNaturals[start] + gaps * space;
          const characters = isPiece
            ? countPieceCharacters(prepared, graph, start, end)
            : endCharacter - startCharacters[start];
          if (
            isSkippingLoose &&
            isTooLoose(
              space,
              endSpace - startSpaces[start],
              natural,
              characters,
              narrowest,
              options,
            )
          ) {
            continue;
          }
          if (
            lineCount === 1 &&
            isRejectingOverflow &&
            index > 0 &&
            isMonotone &&
            natural > room &&
            isClearlyTooTight(
              space,
              endSpace - startSpaces[start],
              natural,
              characters,
              room,
              options,
            )
          ) {
            candidates++;
            break;
          }
          let line: Line | undefined;
          const lastOpenLine = lineCount > 1 ? Math.min(lastLines[start], openLineCount - 1) : 0;
          for (
            let lineIndex = lineCount > 1 ? firstLines[start] : 0;
            lineIndex <= lastOpenLine;
            lineIndex++
          ) {
            const base = start * stateCount + lineIndex * FITNESS_CLASSES;
            if (lineCount > 1 && !hasFiniteCost(costs, base, FITNESS_CLASSES)) continue;
            line = fitCandidate(
              start,
              end,
              getLineWidth(widths, lineIndex),
              natural,
              characters,
              isEmergency,
            );
            candidates++;
            if (line.demerits === Infinity || (pass === "emergency" && line.residual < -0.01)) {
              continue;
            }
            addCandidate(
              costs,
              previous,
              base,
              end * stateCount +
                Math.min(lineIndex + 1, lineCount - 1) * FITNESS_CLASSES +
                line.fitness,
              line,
              start > 0,
            );
          }
          if (line === undefined) continue;
          if (index > 0 && isMonotone && isBeyondReach(search, options, line, start, end, reach)) {
            if (isRejectingOverflow || lineCount <= 2) break;
            index = 1;
          }
        }
        if (isBoundingLoose) {
          let windowCheapest = Infinity;
          for (let index = reachableCount - 1; index >= looseFrom; index--) {
            windowCheapest = Math.min(windowCheapest, cheapest[reachable[index]]);
            cheapestAfter[index] = windowCheapest;
          }
          for (let index = looseFrom; index < reachableCount; index++) {
            const start = reachable[index];
            const natural = getNatural(prepared, graph, start, end);
            const characters = countCharacters(prepared, graph, start, end);
            const line = fitCandidate(start, end, widths[0], natural, characters, true);
            candidates++;
            addCandidate(
              costs,
              previous,
              start * stateCount,
              end * stateCount + line.fitness,
              line,
              start > 0,
            );
            if (
              index + 1 < reachableCount &&
              cheapestAfter[index + 1] +
                getEmergencyLooseFloor(
                  widths[0],
                  natural,
                  characters,
                  endSpaces[end] - startSpaces[start],
                  endHangs[end],
                  space,
                  options,
                ) >
                (getCheapestCost(costs, end * stateCount) + ADJACENT_PENALTY) *
                  (1 + DOMINANCE_MARGIN)
            ) {
              break;
            }
          }
        }
        if (lineCount > 1) {
          let firstLine = 0;
          while (
            firstLine < lineCount &&
            !hasFiniteCost(costs, end * stateCount + firstLine * FITNESS_CLASSES, FITNESS_CLASSES)
          ) {
            firstLine++;
          }
          if (firstLine < lineCount) {
            let lastLine = lineCount - 1;
            while (
              !hasFiniteCost(costs, end * stateCount + lastLine * FITNESS_CLASSES, FITNESS_CLASSES)
            ) {
              lastLine--;
            }
            firstLines[end] = firstLine;
            lastLines[end] = lastLine;
            reachable[reachableCount++] = end;
          }
        } else if (hasFiniteCost(costs, end * stateCount, stateCount)) {
          if (isBoundingLoose) cheapest[end] = getCheapestCost(costs, end * stateCount);
          reachable[reachableCount++] = end;
        }
      }
      search.candidates += candidates;
      return hasReachedEnd(search, lastBreak);
    };
    const isEmergency = !runPass("fit");
    if (isEmergency && !runPass("emergency") && !runPass("overflow")) {
      throw new InvalidInputError("Measurements are too large to score");
    }
    return traceLayout(search, lastBreak, (start, end, width) => {
      const line = fitCandidate(
        start,
        end,
        width,
        getNatural(prepared, graph, start, end),
        countCharacters(prepared, graph, start, end),
        isEmergency,
      );
      line.start = graph.words[start];
      line.end = graph.lastWords[end] + 1;
      line.startOffset = graph.offsets[start] > 0 ? graph.offsets[start] : undefined;
      line.endOffset = graph.offsets[end] > 0 ? graph.offsets[end] : undefined;
      line.isHyphenated = graph.offsets[end] > 0 && graph.isExplicit[end] === 0;
      return line;
    });
  };
};

/** Choose every break in a paragraph together. */
export const breakLines = (
  prepared: Prepared,
  measure: Measure,
  policy: Partial<Options> = {},
): Layout => {
  const widths = getWidths(measure);
  return createSolver(prepared, resolveOptions(policy))(widths);
};

/** The text a line displays, with its generated hyphen. */
export const getLineText = (prepared: Prepared, line: Line): string => {
  const words = prepared.words.slice(line.start, line.end);
  if (words.length === 0) return "";
  if (line.endOffset !== undefined) {
    words[words.length - 1] = words[words.length - 1].slice(0, line.endOffset);
  }
  if (line.startOffset !== undefined) words[0] = words[0].slice(line.startOffset);
  return `${words.join(" ")}${line.isHyphenated ? "-" : ""}`;
};
