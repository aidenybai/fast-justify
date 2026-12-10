import {
  createLine,
  fitLine,
  getNatural,
  getOverflowCost,
  isClearlyTooLoose,
  isTooLoose,
  type FragmentMetrics,
  type Line,
} from "./fit";
import { getWidths, resolveOptions, type Measure, type Options } from "./options";
import type { Prepared, WordFragments } from "./prepare";

export interface Layout {
  lines: Line[];
  demerits: number;
  /** Number of lines the search scored. */
  candidates: number;
}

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

const getLineWidth = (widths: readonly number[], lineIndex: number) =>
  widths[Math.min(lineIndex, widths.length - 1)];

const countRaggedLines = (prepared: Prepared, widths: readonly number[]) => {
  let count = 0;
  for (let start = 0; start < prepared.words.length; count++) {
    let end = start + 1;
    while (
      end < prepared.words.length &&
      prepared.widths[end + 1] - prepared.widths[start] + (end - start) * prepared.space <=
        getLineWidth(widths, count)
    ) {
      end++;
    }
    start = end;
  }
  return count;
};

const getTargetLineCount = (
  prepared: Prepared,
  widths: readonly number[],
  options: Options,
  breakCount: number,
) => {
  const count =
    options.lineCount === "ragged" ? countRaggedLines(prepared, widths) : (options.lineCount ?? 0);
  return count <= breakCount ? count : 0;
};

const createSearch = (
  widths: readonly number[],
  targetLines: number,
  breakCount: number,
): Search => {
  const lineCount = targetLines > 0 ? targetLines + 1 : widths.length;
  const stateCount = FITNESS_CLASSES * lineCount;
  const costs = new Float64Array((breakCount + 1) * stateCount);
  return {
    widths,
    lineCount,
    stateCount,
    openLineCount: targetLines > 0 ? targetLines : lineCount,
    finalOffset: targetLines * FITNESS_CLASSES,
    finalCount: targetLines > 0 ? FITNESS_CLASSES : stateCount,
    costs,
    previous: new Int32Array(costs.length),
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

const isOpen = (search: Search, start: number, lineIndex: number) =>
  hasFiniteCost(
    search.costs,
    start * search.stateCount + lineIndex * FITNESS_CLASSES,
    FITNESS_CLASSES,
  );

const hasReachedEnd = (search: Search, lastBreak: number) =>
  hasFiniteCost(
    search.costs,
    lastBreak * search.stateCount + search.finalOffset,
    search.finalCount,
  );

const addCandidate = (
  search: Search,
  start: number,
  end: number,
  lineIndex: number,
  line: Line,
) => {
  search.candidates++;
  if (line.demerits === Infinity) return;
  const base = start * search.stateCount + lineIndex * FITNESS_CLASSES;
  const target =
    end * search.stateCount +
    Math.min(lineIndex + 1, search.lineCount - 1) * FITNESS_CLASSES +
    line.fitness;
  for (let fitness = 0; fitness < FITNESS_CLASSES; fitness++) {
    const cost =
      search.costs[base + fitness] +
      line.demerits +
      (start > 0 && Math.abs(fitness - line.fitness) > 1 ? ADJACENT_PENALTY : 0);
    if (cost < search.costs[target]) {
      search.costs[target] = cost;
      search.previous[target] = base + fitness;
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
  if (kerning !== undefined) {
    for (let wordIndex = 1; wordIndex < kerning.length; wordIndex++) {
      const gapKerning = kerning[wordIndex] - kerning[wordIndex - 1];
      if (!(prepared.space * (1 - options.shrink) + gapKerning >= options.letterSpacing))
        return false;
    }
  }
  for (let wordIndex = 0; wordIndex < prepared.words.length; wordIndex++) {
    const width = prepared.widths[wordIndex + 1] - prepared.widths[wordIndex];
    const characters = prepared.characters[wordIndex + 1] - prepared.characters[wordIndex];
    if (!(width >= characters * options.letterSpacing)) return false;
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

const getWorstTightCost = (search: Search, start: number, end: number) => {
  let worst = 0;
  const last = Math.min(start, search.lineCount - 1);
  for (let lineIndex = Math.min(2, search.lineCount - 1); lineIndex <= last; lineIndex++) {
    worst = Math.max(worst, search.costs[end * search.stateCount + lineIndex * FITNESS_CLASSES]);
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

const getMaxOpening = (prepared: Prepared, options: Options) =>
  prepared.startProtrusions
    ? prepared.startProtrusions.reduce((max, value) => Math.max(max, value * options.protrusion), 0)
    : prepared.startHangs.reduce((max, value) => Math.max(max, value * options.hangQuotes), 0);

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
      1 + getOverflowCost(overflowBound, options.mode) >= getWorstTightCost(search, start, end))
  );
};

const getMaxFragmentOpening = (
  hyphenation: readonly (WordFragments | undefined)[] | undefined,
  options: Options,
) => {
  let maxOpening = 0;
  if (hyphenation === undefined) return maxOpening;
  for (const fragments of hyphenation) {
    const startProtrusions = fragments?.startProtrusions;
    if (startProtrusions === undefined) continue;
    for (let index = 0; index < startProtrusions.length; index++) {
      maxOpening = Math.max(maxOpening, startProtrusions[index] * options.protrusion);
    }
  }
  return maxOpening;
};

interface BreakGraph {
  prepared: Prepared;
  lastBreak: number;
  words: Int32Array;
  parts: Int32Array;
  offsets: Int32Array;
  isExplicit: Uint8Array;
  heads: Float64Array;
  headCharacters: Float64Array;
  tails: Float64Array;
  tailCharacters: Float64Array;
}

const getPieceCell = (fragments: WordFragments, startIndex: number, endIndex: number) =>
  startIndex * fragments.offsets.length + endIndex;

const getHead = (prepared: Prepared, wordIndex: number, partIndex: number) => {
  const fragments = prepared.hyphenation?.[wordIndex];
  return fragments === undefined
    ? prepared.widths[wordIndex + 1] - prepared.widths[wordIndex]
    : fragments.widths[getPieceCell(fragments, partIndex, fragments.offsets.length - 1)];
};

const countHeadCharacters = (prepared: Prepared, wordIndex: number, partIndex: number) => {
  const fragments = prepared.hyphenation?.[wordIndex];
  return fragments === undefined
    ? prepared.characters[wordIndex + 1] - prepared.characters[wordIndex]
    : fragments.characters[getPieceCell(fragments, partIndex, fragments.offsets.length - 1)];
};

const getLastWord = (graph: BreakGraph, node: number) =>
  graph.offsets[node] > 0 ? graph.words[node] : graph.words[node] - 1;

const createBreakGraph = (prepared: Prepared): BreakGraph => {
  const hyphenation = prepared.hyphenation;
  const wordCount = prepared.words.length;
  let lastBreak = wordCount;
  for (let wordIndex = 0; hyphenation !== undefined && wordIndex < wordCount; wordIndex++) {
    const fragments = hyphenation[wordIndex];
    if (fragments !== undefined) lastBreak += fragments.offsets.length - 2;
  }
  const pieceCount = lastBreak > wordCount ? lastBreak + 1 : 0;
  const graph: BreakGraph = {
    prepared,
    lastBreak,
    words: new Int32Array(lastBreak + 1),
    parts: new Int32Array(lastBreak + 1),
    offsets: new Int32Array(lastBreak + 1),
    isExplicit: new Uint8Array(lastBreak + 1),
    heads: new Float64Array(pieceCount),
    headCharacters: new Float64Array(pieceCount),
    tails: new Float64Array(pieceCount),
    tailCharacters: new Float64Array(pieceCount),
  };
  let node = 1;
  for (let wordIndex = 0; wordIndex < wordCount; wordIndex++) {
    const fragments = hyphenation?.[wordIndex];
    for (let partIndex = 1; fragments && partIndex < fragments.offsets.length - 1; partIndex++) {
      graph.words[node] = wordIndex;
      graph.parts[node] = partIndex;
      graph.offsets[node] = fragments.offsets[partIndex];
      graph.isExplicit[node] = fragments.isExplicit?.[partIndex] ? 1 : 0;
      node++;
    }
    graph.words[node] = wordIndex + 1;
    node++;
  }
  for (let index = 0; index < pieceCount; index++) {
    if (index < lastBreak) {
      graph.heads[index] = getHead(prepared, graph.words[index], graph.parts[index]);
      graph.headCharacters[index] = countHeadCharacters(
        prepared,
        graph.words[index],
        graph.parts[index],
      );
    }
    if (index === 0) continue;
    const lastWord = getLastWord(graph, index);
    const fragments = hyphenation?.[lastWord];
    if (graph.offsets[index] === 0 || fragments === undefined) {
      graph.tails[index] = getHead(prepared, lastWord, 0);
      graph.tailCharacters[index] = countHeadCharacters(prepared, lastWord, 0);
      continue;
    }
    const cell = getPieceCell(fragments, 0, graph.parts[index]);
    graph.tails[index] = fragments.hyphenWidths[cell];
    graph.tailCharacters[index] = fragments.characters[cell] + 1 - graph.isExplicit[index];
  }
  return graph;
};

const setPieceExtent = (
  graph: BreakGraph,
  start: number,
  end: number,
  metrics: FragmentMetrics,
) => {
  const prepared = graph.prepared;
  const firstWord = graph.words[start];
  const lastWord = getLastWord(graph, end);
  const fragments = prepared.hyphenation?.[firstWord];
  if (firstWord === lastWord && fragments !== undefined) {
    const hasHyphen = graph.offsets[end] > 0;
    const cell = getPieceCell(
      fragments,
      graph.parts[start],
      hasHyphen ? graph.parts[end] : fragments.offsets.length - 1,
    );
    metrics.naturalWidth = hasHyphen ? fragments.hyphenWidths[cell] : fragments.widths[cell];
    metrics.characters = fragments.characters[cell] + (hasHyphen ? 1 - graph.isExplicit[end] : 0);
    return;
  }
  const gaps = lastWord - firstWord;
  metrics.characters =
    graph.headCharacters[start] +
    prepared.characters[lastWord] -
    prepared.characters[firstWord + 1] +
    graph.tailCharacters[end] +
    gaps;
  metrics.naturalWidth =
    graph.heads[start] +
    prepared.widths[lastWord] -
    prepared.widths[firstWord + 1] +
    graph.tails[end] +
    gaps * prepared.space;
  if (prepared.kerning !== undefined) {
    metrics.naturalWidth += prepared.kerning[lastWord] - prepared.kerning[firstWord];
  }
};

const setExtent = (graph: BreakGraph, start: number, end: number, metrics: FragmentMetrics) => {
  if (graph.offsets[start] > 0 || graph.offsets[end] > 0) {
    setPieceExtent(graph, start, end, metrics);
    return;
  }
  const prepared = graph.prepared;
  const firstWord = graph.words[start];
  const gaps = graph.words[end] - 1 - firstWord;
  metrics.characters =
    prepared.characters[graph.words[end]] - prepared.characters[firstWord] + gaps;
  metrics.naturalWidth = getNatural(prepared, firstWord, graph.words[end], gaps);
};

const fitCandidate = (
  graph: BreakGraph,
  start: number,
  end: number,
  width: number,
  options: Options,
  scratch: Line,
  metrics: FragmentMetrics,
  isEmergency: boolean,
) => {
  const prepared = graph.prepared;
  const firstWord = graph.words[start];
  const lastWord = getLastWord(graph, end);
  const startOffset = graph.offsets[start];
  const endOffset = graph.offsets[end];
  if (startOffset === 0 && endOffset === 0) {
    const line = fitLine(prepared, firstWord, lastWord + 1, width, options, scratch, isEmergency);
    line.startOffset = undefined;
    line.endOffset = undefined;
    line.isHyphenated = false;
    return line;
  }
  setPieceExtent(graph, start, end, metrics);
  metrics.isLast = end === graph.lastBreak;
  metrics.isContinued = start > 0;
  metrics.endHang = endOffset > 0 ? 0 : prepared.endHangs[lastWord];
  metrics.startHang = startOffset > 0 ? 0 : prepared.startHangs[firstWord];
  metrics.startProtrusion =
    startOffset > 0
      ? prepared.hyphenation?.[firstWord]?.startProtrusions?.[graph.parts[start]]
      : prepared.startProtrusions?.[firstWord];
  metrics.endProtrusion =
    endOffset > 0
      ? prepared.hyphenation?.[lastWord]?.hyphenProtrusion
      : prepared.endProtrusions?.[lastWord];
  const line = fitLine(
    prepared,
    firstWord,
    lastWord + 1,
    width,
    options,
    scratch,
    isEmergency,
    metrics,
  );
  const isGenerated = endOffset > 0 && graph.isExplicit[end] === 0;
  const isAfterGeneratedHyphen = startOffset > 0 && graph.isExplicit[start] === 0;
  line.startOffset = startOffset > 0 ? startOffset : undefined;
  line.endOffset = endOffset > 0 ? endOffset : undefined;
  line.isHyphenated = isGenerated;
  line.demerits += isGenerated
    ? HYPHEN_PENALTY + (isAfterGeneratedHyphen ? CONSECUTIVE_HYPHEN_PENALTY : 0)
    : endOffset > 0
      ? EXPLICIT_HYPHEN_PENALTY
      : line.isLast && isAfterGeneratedHyphen
        ? FINAL_HYPHEN_PENALTY
        : 0;
  return line;
};

export const createSolver = (prepared: Prepared, options: Options) => {
  const graph = createBreakGraph(prepared);
  const lastBreak = graph.lastBreak;
  const scratch = createLine();
  const metrics: FragmentMetrics = {
    naturalWidth: 0,
    characters: 0,
    isLast: false,
    isContinued: false,
    endHang: 0,
    startHang: 0,
    startProtrusion: undefined,
    endProtrusion: undefined,
  };
  const maxOpening = Math.max(
    getMaxOpening(prepared, options),
    getMaxFragmentOpening(prepared.hyphenation, options),
  );
  const isMonotone =
    hasMonotoneWidths(prepared, options) && hasMonotoneFragments(prepared.hyphenation, options);
  const reachable = new Int32Array(lastBreak + 1);
  return (widths: readonly number[]): Layout => {
    const search = createSearch(
      widths,
      getTargetLineCount(prepared, widths, options, lastBreak),
      lastBreak,
    );
    const reach: Reach = {
      widest: getWidest(widths),
      narrowest: getNarrowest(widths),
      maxOpening,
      isRejecting: false,
    };
    const runPass = (isEmergency: boolean) => {
      reach.isRejecting = !isEmergency && options.mode === "balanced";
      resetSearch(search);
      let reachableCount = 1;
      let looseFrom = 1;
      reachable[0] = 0;
      for (let end = 1; end <= lastBreak; end++) {
        const isSkippingLoose = reach.isRejecting && end < lastBreak;
        const lastWord = getLastWord(graph, end);
        if (isSkippingLoose && isMonotone) {
          while (looseFrom < reachableCount) {
            const start = reachable[looseFrom];
            setExtent(graph, start, end, metrics);
            if (
              isClearlyTooLoose(
                prepared,
                lastWord - graph.words[start],
                metrics.naturalWidth,
                metrics.characters,
                reach.narrowest,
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
          if (isSkippingLoose) {
            setExtent(graph, start, end, metrics);
            if (
              isTooLoose(
                prepared,
                lastWord - graph.words[start],
                metrics.naturalWidth,
                metrics.characters,
                reach.narrowest,
                options,
              )
            ) {
              continue;
            }
          }
          let line: Line | undefined;
          for (let lineIndex = 0; lineIndex < search.openLineCount; lineIndex++) {
            if (search.lineCount > 1 && !isOpen(search, start, lineIndex)) continue;
            line = fitCandidate(
              graph,
              start,
              end,
              getLineWidth(widths, lineIndex),
              options,
              scratch,
              metrics,
              isEmergency,
            );
            addCandidate(search, start, end, lineIndex, line);
          }
          if (line === undefined) continue;
          if (index > 0 && isMonotone && isBeyondReach(search, options, line, start, end, reach)) {
            if (reach.isRejecting || search.lineCount <= 2) break;
            index = 1;
          }
        }
        if (hasFiniteCost(search.costs, end * search.stateCount, search.stateCount)) {
          reachable[reachableCount++] = end;
        }
      }
      return hasReachedEnd(search, lastBreak);
    };
    const isEmergency = !runPass(false);
    if (isEmergency) runPass(true);
    return traceLayout(search, lastBreak, (start, end, width) =>
      fitCandidate(graph, start, end, width, options, scratch, metrics, isEmergency),
    );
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
