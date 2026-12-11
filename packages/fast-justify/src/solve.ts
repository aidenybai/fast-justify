import {
  createLine,
  fitLine,
  getCapacity,
  getEmergencyLooseFloor,
  getOverflowCost,
  isClearlyTooLoose,
  isClearlyTooTight,
  isLoosenedWithout,
  isTooLoose,
  type Line,
} from "./fit";
import { InvalidInputError } from "./errors";
import type { Scripts } from "./letters";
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
  lineCount: number;
  stateCount: number;
  openLineCount: number;
  finalOffset: number;
  finalCount: number;
  costs: Float64Array;
  previous: Int32Array;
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

const getSearch = (
  widths: readonly number[],
  targetLines: number,
  breakCount: number,
  last: Search | undefined,
): Search => {
  const lineCount = targetLines > 0 ? targetLines + 1 : widths.length;
  if (last !== undefined && last.lineCount === lineCount) return last;
  const stateCount = FITNESS_CLASSES * lineCount;
  const arrays = createArrays((breakCount + 1) * stateCount, 1, 1, 0);
  return {
    lineCount,
    stateCount,
    openLineCount: targetLines > 0 ? targetLines : lineCount,
    finalOffset: targetLines * FITNESS_CLASSES,
    finalCount: targetLines > 0 ? FITNESS_CLASSES : stateCount,
    costs: arrays.takeFloats(),
    previous: arrays.takeInts(),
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
  candidates: number,
  fitCandidate: (start: number, end: number, lineIndex: number) => Line,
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
    const line = { ...fitCandidate(start, Math.floor(slot / search.stateCount), lineIndex) };
    if (start > 0 && Math.abs((source % FITNESS_CLASSES) - line.fitness) > 1) {
      line.demerits += ADJACENT_PENALTY;
    }
    lines.push(line);
  }
  return {
    lines: lines.reverse(),
    demerits: search.costs[terminal],
    candidates,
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
        if (
          endIndex < count - 1 &&
          !(fragments.hyphenWidths[cell] >= characters * options.letterSpacing)
        ) {
          return false;
        }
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

interface ScriptBounds {
  isMonotone: boolean;
  isCapacityMonotone: boolean;
}

const getScriptBounds = (
  prepared: Prepared,
  graph: BreakGraph,
  space: number,
  options: Options,
): ScriptBounds => {
  const scripts = prepared.scripts;
  const breaks = graph.scripts;
  if (scripts === undefined || breaks === undefined) {
    return { isMonotone: true, isCapacityMonotone: true };
  }
  let isCapacityMonotone = true;
  const isMonotoneStep = (natural: number, spaces: number, fewest: number, most: number) => {
    isCapacityMonotone &&= getCapacity(space, spaces, fewest, options) >= 0;
    return (
      natural - spaces * space * options.shrink >= most * options.letterSpacing &&
      isLoosenedWithout(natural, spaces, fewest, space, options)
    );
  };
  for (let node = 1; node < graph.lastBreak; node++) {
    const previous = node - 1;
    const strongs = breaks.strongs[node];
    const hasStrongAfter = strongs < scripts.isCursive.length;
    const isAddingStrong = strongs > breaks.strongs[previous];
    const join = isAddingStrong
      ? breaks.startCorrections[previous]
      : (breaks.startNeutrals[node] - breaks.startNeutrals[previous]) *
        breaks.isCursiveBefore[node];
    const reach = isAddingStrong
      ? breaks.isCursiveBefore[node] *
        (1 +
          (hasStrongAfter
            ? scripts.strongNeutrals[strongs]
            : scripts.neutrals[prepared.words.length]) -
          breaks.startNeutrals[node])
      : 0;
    const shift = hasStrongAfter
      ? breaks.startCorrections[previous] - breaks.startCorrections[node]
      : join;
    const fewest = Math.min(join - reach, shift);
    const most = Math.max(join, shift);
    if (fewest === 0 && most === 0) continue;
    const characters = graph.startCharacters[node] - graph.startCharacters[previous];
    if (
      !isMonotoneStep(
        graph.startNaturals[node] -
          graph.startNaturals[previous] +
          (graph.words[node] - graph.words[previous]) * prepared.space,
        graph.startSpaces[node] - graph.startSpaces[previous],
        characters + fewest,
        characters + most,
      )
    ) {
      return { isMonotone: false, isCapacityMonotone: false };
    }
    const fragments = prepared.hyphenation?.[graph.words[node]];
    for (
      let end = node + 1;
      fragments !== undefined && graph.offsets[node] > 0 && graph.offsets[end] > 0;
      end++
    ) {
      const cell = getCell(fragments, graph.parts[node], graph.parts[end]);
      const wider = getCell(fragments, graph.parts[previous], graph.parts[end]);
      const added = fragments.characters[wider] - fragments.characters[cell];
      if (
        !isMonotoneStep(
          fragments.hyphenWidths[wider] - fragments.hyphenWidths[cell],
          0,
          added + fewest,
          added + most,
        )
      ) {
        return { isMonotone: false, isCapacityMonotone: false };
      }
    }
  }
  return { isMonotone: true, isCapacityMonotone };
};

interface Reach {
  widest: number;
  narrowest: number;
  maxOpening: number;
}

const getFartherOverflowCost = (options: Options, line: Line, reach: Reach) => {
  const overflowBound =
    line.residual + (reach.widest - line.width) + reach.maxOpening - line.startHang;
  return overflowBound < -0.01 ? 1 + getOverflowCost(overflowBound, options.mode) : 0;
};

interface ScriptBreaks {
  strongs: Int32Array;
  neutrals: Int32Array;
  startNeutrals: Int32Array;
  startCorrections: Int32Array;
  isCursiveBefore: Uint8Array;
  endHyphens: Uint8Array;
}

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
  scripts: ScriptBreaks | undefined;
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
    scripts: undefined,
  };
  const scripts = prepared.scripts;
  const widths = prepared.widths;
  const characters = prepared.characters;
  const kerning = prepared.kerning;
  const spaceDeltas = prepared.spaceDeltas;
  let node = 0;
  let joinedMarks = 0;
  for (let wordIndex = 0; wordIndex < wordCount; wordIndex++) {
    const kern =
      (kerning === undefined ? 0 : kerning[wordIndex]) +
      (spaceDeltas === undefined ? 0 : spaceDeltas[wordIndex]);
    const spacesBefore = wordIndex + (noBreakSpaces === undefined ? 0 : noBreakSpaces[wordIndex]);
    if (
      hasLeadingMark(prepared, wordIndex) &&
      (scripts === undefined ||
        scripts.isCursive[Math.max(scripts.strongs[wordIndex] - 1, 0)] === 0)
    ) {
      joinedMarks++;
    }
    const charactersBefore = characters[wordIndex] + wordIndex - joinedMarks;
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
        characters[wordIndex + 1] - fragments.characters[head] + wordIndex - joinedMarks;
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
    graph.endCharacters[node] = characters[wordIndex + 1] + wordIndex - joinedMarks;
    if (noBreakSpaces !== undefined) {
      graph.endSpaces[node] = wordIndex + noBreakSpaces[wordIndex + 1];
    }
  }
  graph.scripts = scripts === undefined ? undefined : createScriptBreaks(prepared, scripts, graph);
  return graph;
};

const hasLeadingMark = (prepared: Prepared, wordIndex: number) =>
  prepared.leadingMarks !== undefined &&
  prepared.leadingMarks[wordIndex + 1] > prepared.leadingMarks[wordIndex];

const createScriptBreaks = (
  prepared: Prepared,
  scripts: Scripts,
  graph: BreakGraph,
): ScriptBreaks => {
  const arrays = createArrays(graph.lastBreak + 1, 0, 4, 2);
  const breaks: ScriptBreaks = {
    strongs: arrays.takeInts(),
    neutrals: arrays.takeInts(),
    startNeutrals: arrays.takeInts(),
    startCorrections: arrays.takeInts(),
    isCursiveBefore: arrays.takeBytes(),
    endHyphens: arrays.takeBytes(),
  };
  for (let node = 0; node <= graph.lastBreak; node++) {
    const wordIndex = graph.words[node];
    const offset = graph.offsets[node];
    let strongs = scripts.strongs[wordIndex];
    while (
      offset > 0 &&
      strongs < scripts.strongs[wordIndex + 1] &&
      scripts.strongOffsets[strongs] < offset
    ) {
      strongs++;
    }
    let neutrals = scripts.neutrals[wordIndex];
    while (
      offset > 0 &&
      neutrals < scripts.neutrals[wordIndex + 1] &&
      scripts.neutralOffsets[neutrals] < offset
    ) {
      neutrals++;
    }
    const isCursiveBefore = scripts.isCursive[Math.max(strongs - 1, 0)];
    const startNeutrals =
      offset === 0 && wordIndex < prepared.words.length && hasLeadingMark(prepared, wordIndex)
        ? neutrals - 1
        : neutrals;
    breaks.strongs[node] = strongs;
    breaks.neutrals[node] = neutrals;
    breaks.startNeutrals[node] = startNeutrals;
    breaks.isCursiveBefore[node] = isCursiveBefore;
    breaks.endHyphens[node] = offset > 0 && graph.isExplicit[node] === 0 ? isCursiveBefore : 0;
    breaks.startCorrections[node] =
      strongs < scripts.isCursive.length
        ? (scripts.strongNeutrals[strongs] - startNeutrals) *
          (isCursiveBefore - scripts.isCursive[strongs])
        : 0;
  }
  return breaks;
};

const getScriptCorrection = (breaks: ScriptBreaks, start: number, end: number) =>
  breaks.strongs[end] > breaks.strongs[start]
    ? breaks.startCorrections[start] - breaks.endHyphens[end]
    : (breaks.neutrals[end] - breaks.startNeutrals[start]) * breaks.isCursiveBefore[start];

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
  (graph.lastWords[end] === graph.words[start] && graph.offsets[start] + graph.offsets[end] > 0
    ? countPieceCharacters(prepared, graph, start, end)
    : graph.endCharacters[end] - graph.startCharacters[start]) +
  (graph.scripts === undefined ? 0 : getScriptCorrection(graph.scripts, start, end));

const getWidestShrunkSegment = (prepared: Prepared, graph: BreakGraph, options: Options) => {
  let widest = -Infinity;
  for (let start = 0; start < graph.lastBreak; start++) {
    if (graph.offsets[start + 1] > 0) continue;
    widest = Math.max(
      widest,
      getNatural(prepared, graph, start, start + 1) -
        (graph.endSpaces[start + 1] - graph.startSpaces[start]) * prepared.space * options.shrink -
        countCharacters(prepared, graph, start, start + 1) * options.letterSpacing,
    );
  }
  return widest;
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
  const scriptBreaks = graph.scripts;
  const space = prepared.space;
  const arrays = createArrays(lastBreak + 1, 4, 4, 0);
  const startHangs = arrays.takeFloats();
  const endHangs = arrays.takeFloats();
  fillStartHangs(startHangs, prepared, graph, options);
  fillEndHangs(endHangs, prepared, graph, options);
  const scratch = createLine();
  const maxOpening = getWidestHang(startHangs);
  const scriptBounds =
    hasMonotoneWidths(prepared, options) && hasMonotoneFragments(prepared.hyphenation, options)
      ? getScriptBounds(prepared, graph, space, options)
      : undefined;
  const isMonotone = scriptBounds !== undefined && scriptBounds.isMonotone;
  const isCapacityMonotone = scriptBounds !== undefined && scriptBounds.isCapacityMonotone;
  const isOverflowForced = (widest: number) =>
    isMonotone &&
    scriptBreaks === undefined &&
    getWidestShrunkSegment(prepared, graph, options) - getWidestHang(endHangs) - maxOpening >
      widest + 0.01;
  const reachable = arrays.takeInts();
  const firstLines = arrays.takeInts();
  const lastLines = arrays.takeInts();
  const cheapest = arrays.takeFloats();
  const cheapestAfter = arrays.takeFloats();
  const layoutEnds = arrays.takeInts();
  let layoutLineCount = 0;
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
  const getLayoutCost = (widths: readonly number[], pass: Pass) => {
    let cost = 0;
    let fitness = 1;
    let start = 0;
    for (let index = layoutLineCount - 1; index >= 0; index--) {
      const end = layoutEnds[index];
      const line = fitCandidate(
        start,
        end,
        getLineWidth(widths, layoutLineCount - 1 - index),
        getNatural(prepared, graph, start, end),
        countCharacters(prepared, graph, start, end),
        pass !== "fit",
      );
      if (line.demerits === Infinity || (pass === "emergency" && line.residual < -0.01)) {
        return Infinity;
      }
      cost =
        cost +
        line.demerits +
        (start > 0 && Math.abs(fitness - line.fitness) > 1 ? ADJACENT_PENALTY : 0);
      fitness = line.fitness;
      start = end;
    }
    return cost;
  };
  const setFirstFitLayout = (widths: readonly number[]) => {
    layoutLineCount = 0;
    for (let start = 0; start < lastBreak;) {
      let end = start + 1;
      while (
        end < lastBreak &&
        getNatural(prepared, graph, start, end + 1) <= getLineWidth(widths, layoutLineCount)
      ) {
        end++;
      }
      layoutEnds[layoutLineCount++] = end;
      start = end;
    }
    layoutEnds.subarray(0, layoutLineCount).reverse();
  };
  const setGreedyLayout = (widths: readonly number[]) => {
    for (let start = 0; start < lastBreak;) {
      const width = getLineWidth(widths, layoutLineCount);
      let end = start + 1;
      let natural = getNatural(prepared, graph, start, end);
      while (end < lastBreak) {
        const next = getNatural(prepared, graph, start, end + 1);
        if (next > width) {
          if (
            next - width < width - natural &&
            next - width <=
              (endSpaces[end + 1] - startSpaces[start]) * space * options.shrink +
                countCharacters(prepared, graph, start, end + 1) * options.letterSpacing
          ) {
            end++;
          }
          break;
        }
        natural = next;
        end++;
      }
      layoutEnds[layoutLineCount++] = end;
      start = end;
    }
    layoutEnds.subarray(0, layoutLineCount).reverse();
  };
  let lastSearch: Search | undefined;
  return (widths: readonly number[]): Layout => {
    if (options.lineCount === "ragged") setFirstFitLayout(widths);
    else if (layoutLineCount === 0) setGreedyLayout(widths);
    const lineTarget = options.lineCount === "ragged" ? layoutLineCount : (options.lineCount ?? 0);
    const targetLines = lineTarget <= lastBreak ? lineTarget : 0;
    const search = getSearch(widths, targetLines, lastBreak, lastSearch);
    lastSearch = search;
    const reach: Reach = {
      widest: getWidest(widths),
      narrowest: getNarrowest(widths),
      maxOpening,
    };
    const costs = search.costs;
    const previous = search.previous;
    const stateCount = search.stateCount;
    const lineCount = search.lineCount;
    const openLineCount = search.openLineCount;
    const narrowest = reach.narrowest;
    let scoredCandidates = 0;
    const isBounded = layoutLineCount > 0 && (targetLines === 0 || layoutLineCount === targetLines);
    const runPass = (pass: Pass) => {
      const isEmergency = pass !== "fit";
      const isRejecting = !isEmergency && options.mode === "balanced";
      const isRejectingOverflow = isRejecting || pass === "emergency";
      const costBound = isBounded ? getLayoutCost(widths, pass) * (1 + DOMINANCE_MARGIN) : Infinity;
      resetSearch(search);
      let candidates = 0;
      let reachableCount = 1;
      let looseFrom = 1;
      reachable[0] = 0;
      for (let end = 1; end <= lastBreak; end++) {
        const isSkippingLoose = isRejecting && end < lastBreak;
        const isBoundingLoose =
          isEmergency && isCapacityMonotone && lineCount === 1 && end < lastBreak;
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
            let characters = isPiece
              ? countPieceCharacters(prepared, graph, start, end)
              : endCharacter - startCharacters[start];
            if (scriptBreaks !== undefined) {
              characters += getScriptCorrection(scriptBreaks, start, end);
            }
            if (
              isClearlyTooLoose(
                space,
                endSpace - startSpaces[start],
                isPiece
                  ? getPieceNatural(prepared, graph, start, end)
                  : endNatural - startNaturals[start] + gaps * space,
                characters,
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
          let characters = isPiece
            ? countPieceCharacters(prepared, graph, start, end)
            : endCharacter - startCharacters[start];
          if (scriptBreaks !== undefined) {
            characters += getScriptCorrection(scriptBreaks, start, end);
          }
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
            if (line === undefined || lineIndex < widths.length) {
              line = fitCandidate(
                start,
                end,
                getLineWidth(widths, lineIndex),
                natural,
                characters,
                isEmergency,
              );
              candidates++;
            }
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
          if (line === undefined || index === 0 || !isMonotone) continue;
          const fartherCost = getFartherOverflowCost(options, line, reach);
          if (fartherCost > 0 && (isRejectingOverflow || fartherCost > costBound)) break;
          if (fartherCost > 0 && fartherCost >= getOverflowThreshold(search, start, end)) {
            if (lineCount <= 2) break;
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
        } else {
          const endCost = getCheapestCost(costs, end * stateCount);
          if (endCost < Infinity && endCost <= costBound) {
            if (isBoundingLoose) cheapest[end] = endCost;
            reachable[reachableCount++] = end;
          }
        }
      }
      scoredCandidates += candidates;
      return hasReachedEnd(search, lastBreak);
    };
    const isEmergency = !runPass("fit");
    if (
      isEmergency &&
      (isOverflowForced(reach.widest) || !runPass("emergency")) &&
      !runPass("overflow")
    ) {
      throw new InvalidInputError("Measurements are too large to score");
    }
    layoutLineCount = 0;
    return traceLayout(search, lastBreak, scoredCandidates, (start, end, lineIndex) => {
      layoutEnds[layoutLineCount++] = end;
      const line = fitCandidate(
        start,
        end,
        getLineWidth(widths, lineIndex),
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
