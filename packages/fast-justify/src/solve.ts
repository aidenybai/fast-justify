import {
  createLine,
  fitLine,
  getOverflowCost,
  isTooLoose,
  type FragmentMetrics,
  type Line,
} from "./fit";
import { getWidths, resolveOptions, type Measure, type Options } from "./options";
import type { Prepared, WordFragments } from "./prepare";

export interface Layout {
  lines: Line[];
  cost: number;
  /** Number of lines the search scored. */
  candidates: number;
}

interface Search {
  widths: readonly number[];
  fitnessCount: number;
  lineCount: number;
  stateCount: number;
  origin: number;
  openLineCount: number;
  finalOffset: number;
  finalCount: number;
  costs: Float64Array;
  previous: Int32Array;
  candidates: number;
}

interface BreakNode {
  wordIndex: number;
  partIndex: number;
  offset: number;
  isExplicit: boolean;
}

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
    options.lines === "ragged" ? countRaggedLines(prepared, widths) : (options.lines ?? 0);
  return count <= breakCount ? count : 0;
};

const createSearch = (
  widths: readonly number[],
  options: Options,
  targetLines: number,
  breakCount: number,
): Search => {
  const fitnessCount = options.adjacentPenalty > 0 ? 4 : 1;
  const lineCount = targetLines > 0 ? targetLines + 1 : widths.length;
  const stateCount = fitnessCount * lineCount;
  const costs = new Float64Array((breakCount + 1) * stateCount);
  return {
    widths,
    fitnessCount,
    lineCount,
    stateCount,
    origin: fitnessCount === 4 ? 1 : 0,
    openLineCount: targetLines > 0 ? targetLines : lineCount,
    finalOffset: targetLines * fitnessCount,
    finalCount: targetLines > 0 ? fitnessCount : stateCount,
    costs,
    previous: new Int32Array(costs.length),
    candidates: 0,
  };
};

const resetSearch = (search: Search) => {
  search.costs.fill(Infinity);
  search.costs[search.origin] = 0;
};

const hasFiniteCost = (costs: Float64Array, from: number, count: number) => {
  for (let slot = from; slot < from + count; slot++) if (costs[slot] !== Infinity) return true;
  return false;
};

const isOpen = (search: Search, start: number, lineIndex: number) =>
  hasFiniteCost(
    search.costs,
    start * search.stateCount + lineIndex * search.fitnessCount,
    search.fitnessCount,
  );

const hasReachedEnd = (search: Search, lastBreak: number) =>
  hasFiniteCost(
    search.costs,
    lastBreak * search.stateCount + search.finalOffset,
    search.finalCount,
  );

const addCandidate = (
  search: Search,
  options: Options,
  start: number,
  end: number,
  lineIndex: number,
  line: Line,
) => {
  const base = start * search.stateCount + lineIndex * search.fitnessCount;
  const target =
    end * search.stateCount +
    Math.min(lineIndex + 1, search.lineCount - 1) * search.fitnessCount +
    (search.fitnessCount === 4 ? line.fitness : 0);
  for (let fitness = 0; fitness < search.fitnessCount; fitness++) {
    const cost =
      search.costs[base + fitness] +
      line.cost +
      (start > 0 && Math.abs(fitness - line.fitness) > 1 ? options.adjacentPenalty : 0);
    if (cost < search.costs[target]) {
      search.costs[target] = cost;
      search.previous[target] = base + fitness;
    }
  }
  search.candidates++;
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
  options: Options,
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
    const lineIndex = Math.floor((source % search.stateCount) / search.fitnessCount);
    const line = {
      ...fitCandidate(
        start,
        Math.floor(slot / search.stateCount),
        getLineWidth(search.widths, lineIndex),
      ),
    };
    if (start > 0 && Math.abs((source % search.fitnessCount) - line.fitness) > 1) {
      line.cost += options.adjacentPenalty;
    }
    lines.push(line);
  }
  return { lines: lines.reverse(), cost: search.costs[terminal], candidates: search.candidates };
};

const hasMonotoneWidths = (prepared: Prepared, options: Options) => {
  if (!(prepared.space * (1 - options.shrink) >= options.tracking)) return false;
  const kerning = prepared.kerning;
  if (kerning !== undefined) {
    for (let wordIndex = 1; wordIndex < kerning.length; wordIndex++) {
      const gapKerning = kerning[wordIndex] - kerning[wordIndex - 1];
      if (!(prepared.space * (1 - options.shrink) + gapKerning >= options.tracking)) return false;
    }
  }
  for (let wordIndex = 0; wordIndex < prepared.words.length; wordIndex++) {
    const width = prepared.widths[wordIndex + 1] - prepared.widths[wordIndex];
    const characters = prepared.characters[wordIndex + 1] - prepared.characters[wordIndex];
    if (!(width >= characters * options.tracking)) return false;
  }
  return true;
};

const getWorstTightCost = (search: Search, end: number) => {
  let worst = 0;
  for (
    let lineIndex = Math.min(1, search.lineCount - 1);
    lineIndex < search.lineCount && lineIndex <= end;
    lineIndex++
  ) {
    worst = Math.max(
      worst,
      search.costs[end * search.stateCount + lineIndex * search.fitnessCount],
    );
  }
  return worst;
};

const hasMonotoneFragments = (
  hyphenation: readonly (WordFragments | undefined)[],
  options: Options,
) => {
  for (const fragments of hyphenation) {
    if (fragments === undefined) continue;
    const count = fragments.offsets.length;
    for (let endIndex = 1; endIndex < count; endIndex++) {
      for (let startIndex = 0; startIndex < endIndex; startIndex++) {
        const cell = startIndex * count + endIndex;
        const characters = fragments.characters[cell];
        if (!(fragments.widths[cell] >= characters * options.tracking)) return false;
        if (startIndex === 0) continue;
        const previous = cell - count;
        const addedCharacters = fragments.characters[previous] - characters;
        if (
          !(
            fragments.widths[previous] - fragments.widths[cell] >=
            addedCharacters * options.tracking
          ) ||
          (endIndex < count - 1 &&
            !(
              fragments.hyphenWidths[previous] - fragments.hyphenWidths[cell] >=
              addedCharacters * options.tracking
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
    : prepared.startHangs.reduce((max, value) => Math.max(max, value * options.opening), 0);

interface Reach {
  widest: number;
  narrowest: number;
  maxOpening: number;
  isRejecting: boolean;
}

const isBeyondReach = (search: Search, options: Options, line: Line, end: number, reach: Reach) => {
  const overflowBound =
    line.residual + (reach.widest - line.width) + reach.maxOpening - line.opening;
  return (
    overflowBound < -0.01 &&
    (reach.isRejecting ||
      1 + getOverflowCost(overflowBound, options.mode) >= getWorstTightCost(search, end))
  );
};

const solveWholeWords = (
  prepared: Prepared,
  widths: readonly number[],
  options: Options,
): Layout => {
  const wordCount = prepared.words.length;
  const search = createSearch(
    widths,
    options,
    getTargetLineCount(prepared, widths, options, wordCount),
    wordCount,
  );
  const reachable = new Int32Array(wordCount + 1);
  const scratch = createLine();
  const reach: Reach = {
    widest: Math.max(...widths),
    narrowest: Math.min(...widths),
    maxOpening: getMaxOpening(prepared, options),
    isRejecting: false,
  };
  const isMonotone = hasMonotoneWidths(prepared, options);
  const runPass = (isEmergency: boolean) => {
    reach.isRejecting = !isEmergency && options.mode === "balanced" && options.emergencyStretch > 0;
    resetSearch(search);
    let reachableCount = 1;
    reachable[0] = 0;
    for (let end = 1; end <= wordCount; end++) {
      for (let index = reachableCount - 1; index >= 0; index--) {
        const start = reachable[index];
        if (
          reach.isRejecting &&
          end < wordCount &&
          isTooLoose(prepared, start, end, reach.narrowest, options)
        ) {
          continue;
        }
        let line: Line | undefined;
        for (let lineIndex = 0; lineIndex < search.openLineCount; lineIndex++) {
          if (!isOpen(search, start, lineIndex)) continue;
          line = fitLine(
            prepared,
            start,
            end,
            getLineWidth(widths, lineIndex),
            options,
            scratch,
            isEmergency,
          );
          addCandidate(search, options, start, end, lineIndex, line);
        }
        if (line === undefined) continue;
        if (isMonotone && isBeyondReach(search, options, line, end, reach)) break;
      }
      if (hasFiniteCost(search.costs, end * search.stateCount, search.stateCount)) {
        reachable[reachableCount++] = end;
      }
    }
    return hasReachedEnd(search, wordCount);
  };
  const isEmergency = !runPass(false);
  if (isEmergency) runPass(true);
  return traceLayout(search, wordCount, options, (start, end, width) =>
    fitLine(prepared, start, end, width, options, scratch, isEmergency),
  );
};

const getBreakNodes = (prepared: Prepared, hyphenation: readonly (WordFragments | undefined)[]) => {
  const nodes: BreakNode[] = [{ wordIndex: 0, partIndex: 0, offset: 0, isExplicit: false }];
  for (let wordIndex = 0; wordIndex < prepared.words.length; wordIndex++) {
    const fragments = hyphenation[wordIndex];
    if (fragments) {
      for (let partIndex = 1; partIndex < fragments.offsets.length - 1; partIndex++) {
        nodes.push({
          wordIndex,
          partIndex,
          offset: fragments.offsets[partIndex],
          isExplicit: fragments.isExplicit?.[partIndex] ?? false,
        });
      }
    }
    nodes.push({ wordIndex: wordIndex + 1, partIndex: 0, offset: 0, isExplicit: false });
  }
  return nodes;
};

const solveHyphenated = (
  prepared: Prepared,
  hyphenation: readonly (WordFragments | undefined)[],
  widths: readonly number[],
  options: Options,
): Layout => {
  const nodes = getBreakNodes(prepared, hyphenation);
  const lastBreak = nodes.length - 1;
  const search = createSearch(
    widths,
    options,
    getTargetLineCount(prepared, widths, options, lastBreak),
    lastBreak,
  );
  const scratch = createLine();
  let maxOpening = getMaxOpening(prepared, options);
  for (const fragments of hyphenation) {
    const startProtrusions = fragments?.startProtrusions;
    if (startProtrusions === undefined) continue;
    for (const value of startProtrusions) {
      maxOpening = Math.max(maxOpening, value * options.protrusion);
    }
  }
  const reach: Reach = {
    widest: Math.max(...widths),
    narrowest: Math.min(...widths),
    maxOpening,
    isRejecting: false,
  };
  const isMonotone =
    hasMonotoneWidths(prepared, options) && hasMonotoneFragments(hyphenation, options);
  const metrics: FragmentMetrics = {
    natural: 0,
    characters: 0,
    isLast: false,
    isContinued: false,
    hanging: 0,
    opening: 0,
    startProtrusion: undefined,
    endProtrusion: undefined,
  };
  const getPieceWidth = (
    wordIndex: number,
    startIndex: number,
    endIndex: number | undefined,
    hasHyphen: boolean,
  ) => {
    const fragments = hyphenation[wordIndex];
    if (fragments === undefined) return prepared.widths[wordIndex + 1] - prepared.widths[wordIndex];
    const cell = startIndex * fragments.offsets.length + (endIndex ?? fragments.offsets.length - 1);
    return hasHyphen ? fragments.hyphenWidths[cell] : fragments.widths[cell];
  };
  const countPieceCharacters = (
    wordIndex: number,
    startIndex: number,
    endIndex: number | undefined,
    hasHyphen: boolean,
  ) => {
    const fragments = hyphenation[wordIndex];
    if (fragments === undefined) {
      return prepared.characters[wordIndex + 1] - prepared.characters[wordIndex];
    }
    const cell = startIndex * fragments.offsets.length + (endIndex ?? fragments.offsets.length - 1);
    const isGenerated = hasHyphen && endIndex !== undefined && !fragments.isExplicit?.[endIndex];
    return fragments.characters[cell] + (isGenerated ? 1 : 0);
  };
  const fitCandidate = (start: number, end: number, width: number, isEmergency: boolean) => {
    const first = nodes[start];
    const last = nodes[end];
    const hasHyphen = last.offset > 0;
    const isGenerated = hasHyphen && !last.isExplicit;
    const lastWord = hasHyphen ? last.wordIndex : last.wordIndex - 1;
    const endPart = hasHyphen ? last.partIndex : undefined;
    if (first.wordIndex === lastWord) {
      metrics.natural = getPieceWidth(first.wordIndex, first.partIndex, endPart, hasHyphen);
      metrics.characters = countPieceCharacters(
        first.wordIndex,
        first.partIndex,
        endPart,
        hasHyphen,
      );
    } else {
      const gaps = lastWord - first.wordIndex;
      metrics.natural =
        getPieceWidth(first.wordIndex, first.partIndex, undefined, false) +
        prepared.widths[lastWord] -
        prepared.widths[first.wordIndex + 1] +
        getPieceWidth(lastWord, 0, endPart, hasHyphen) +
        gaps * prepared.space;
      if (prepared.kerning !== undefined) {
        metrics.natural += prepared.kerning[lastWord] - prepared.kerning[first.wordIndex];
      }
      metrics.characters =
        countPieceCharacters(first.wordIndex, first.partIndex, undefined, false) +
        prepared.characters[lastWord] -
        prepared.characters[first.wordIndex + 1] +
        countPieceCharacters(lastWord, 0, endPart, hasHyphen) +
        gaps;
    }
    metrics.isLast = end === lastBreak;
    metrics.isContinued = start > 0;
    metrics.hanging = hasHyphen ? 0 : prepared.endHangs[lastWord];
    metrics.opening = first.offset > 0 ? 0 : prepared.startHangs[first.wordIndex];
    metrics.startProtrusion =
      first.offset > 0
        ? hyphenation[first.wordIndex]?.startProtrusions?.[first.partIndex]
        : prepared.startProtrusions?.[first.wordIndex];
    metrics.endProtrusion = hasHyphen
      ? hyphenation[lastWord]?.hyphenProtrusion
      : prepared.endProtrusions?.[lastWord];
    const line = fitLine(
      prepared,
      first.wordIndex,
      lastWord + 1,
      width,
      options,
      scratch,
      isEmergency,
      metrics,
    );
    line.startOffset = first.offset > 0 ? first.offset : undefined;
    line.endOffset = last.offset > 0 ? last.offset : undefined;
    line.isHyphenated = isGenerated;
    const isAfterGeneratedHyphen = first.offset > 0 && !first.isExplicit;
    line.cost += isGenerated
      ? options.hyphenPenalty + (isAfterGeneratedHyphen ? options.consecutiveHyphenPenalty : 0)
      : hasHyphen
        ? options.explicitHyphenPenalty
        : line.isLast && isAfterGeneratedHyphen
          ? options.finalHyphenPenalty
          : 0;
    return line;
  };
  const runPass = (isEmergency: boolean) => {
    reach.isRejecting = !isEmergency && options.mode === "balanced" && options.emergencyStretch > 0;
    resetSearch(search);
    for (let end = 1; end <= lastBreak; end++) {
      for (let start = end - 1; start >= 0; start--) {
        let line: Line | undefined;
        for (let lineIndex = 0; lineIndex < search.openLineCount; lineIndex++) {
          if (!isOpen(search, start, lineIndex)) continue;
          line = fitCandidate(start, end, getLineWidth(widths, lineIndex), isEmergency);
          addCandidate(search, options, start, end, lineIndex, line);
        }
        if (line === undefined) continue;
        if (isMonotone && isBeyondReach(search, options, line, end, reach)) break;
      }
    }
    return hasReachedEnd(search, lastBreak);
  };
  const isEmergency = !runPass(false);
  if (isEmergency) runPass(true);
  return traceLayout(search, lastBreak, options, (start, end, width) =>
    fitCandidate(start, end, width, isEmergency),
  );
};

/** Choose every break in a paragraph together. */
export const solve = (
  prepared: Prepared,
  measure: Measure,
  policy: Partial<Options> = {},
): Layout => {
  const widths = getWidths(measure);
  const options = resolveOptions(policy);
  const hyphenation = prepared.hyphenation;
  return hyphenation?.some((fragments) => fragments !== undefined)
    ? solveHyphenated(prepared, hyphenation, widths, options)
    : solveWholeWords(prepared, widths, options);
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
