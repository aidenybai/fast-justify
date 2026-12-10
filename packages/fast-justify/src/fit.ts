import type { Options } from "./options";
import type { Prepared } from "./prepare";

export interface Line {
  start: number;
  end: number;
  /** The measure this line was fitted to. */
  width: number;
  naturalWidth: number;
  wordSpacing: number;
  letterSpacing: number;
  /** Optical credit past the right margin. */
  endHang: number;
  /** Optical credit past the left margin. Render the line at `-startHang`. */
  startHang: number;
  /** Width left over: positive when underfull, negative when overfull. */
  residual: number;
  /** Whether finishing the line spaced its words past the preferred limits. */
  isRelaxed: boolean;
  demerits: number;
  isLast: boolean;
  /** Offset in the first word where the line starts. */
  startOffset?: number;
  /** Offset in the last word where the line ends. */
  endOffset?: number;
  /** Whether to render a generated hyphen after the line. */
  isHyphenated: boolean;
  /** 0 tight, 1 decent, 2 loose, 3 very loose. */
  fitness: number;
}

export interface FragmentMetrics {
  naturalWidth: number;
  characters: number;
  isLast: boolean;
  isContinued: boolean;
  endHang: number;
  startHang: number;
  startProtrusion: number | undefined;
  endProtrusion: number | undefined;
}

const COMPRESSION_PENALTY = 2;
const EMERGENCY_STRETCH = 0.15;

const cube = (value: number) => value * value * value;

const CUBE_ROOT_OF_TWO = Math.cbrt(2);

const isBeyondStretch = (delta: number, capacity: number) =>
  delta > capacity * CUBE_ROOT_OF_TWO + 0.01;

export const getNatural = (prepared: Prepared, start: number, end: number, gaps: number) =>
  prepared.kerning === undefined
    ? prepared.widths[end] - prepared.widths[start] + gaps * prepared.space
    : prepared.widths[end] -
      prepared.widths[start] +
      gaps * prepared.space +
      (prepared.kerning[end - 1] - prepared.kerning[start]);

const getCapacity = (prepared: Prepared, gaps: number, characters: number, options: Options) =>
  gaps * prepared.space * options.stretch + characters * options.letterSpacing;

export const isTooLoose = (
  prepared: Prepared,
  gaps: number,
  natural: number,
  characters: number,
  width: number,
  options: Options,
) => isBeyondStretch(width - natural, getCapacity(prepared, gaps, characters, options));

export const isClearlyTooLoose = (
  prepared: Prepared,
  gaps: number,
  natural: number,
  characters: number,
  width: number,
  options: Options,
) => {
  const capacity = getCapacity(prepared, gaps, characters, options);
  return isBeyondStretch(width - natural - 1e-9 * (width + natural + capacity), capacity);
};

export const createLine = (): Line => ({
  start: 0,
  end: 0,
  width: 0,
  naturalWidth: 0,
  wordSpacing: 0,
  letterSpacing: 0,
  endHang: 0,
  startHang: 0,
  residual: 0,
  isRelaxed: false,
  demerits: 0,
  isLast: false,
  startOffset: undefined,
  endOffset: undefined,
  isHyphenated: false,
  fitness: 0,
});

export const getOverflowCost = (residual: number, mode: Options["mode"]) =>
  mode === "balanced" ? 1e6 + residual * residual * 1e4 : 1e4 + residual * residual * 100;

const finishLine = (line: Line, prepared: Prepared, options: Options) => {
  const gaps = line.end - line.start - 1;
  if (options.mode === "strict" || gaps === 0 || line.residual === 0) return;
  const wordSpacing = Math.max(
    -prepared.space * options.shrink,
    line.wordSpacing + line.residual / gaps,
  );
  const adjustment = wordSpacing - line.wordSpacing;
  line.isRelaxed = Math.abs(adjustment) > 1e-9;
  line.residual -= adjustment * gaps;
  if (Math.abs(line.residual) < 1e-9) line.residual = 0;
  line.wordSpacing = wordSpacing;
};

export const fitLine = (
  prepared: Prepared,
  start: number,
  end: number,
  width: number,
  options: Options,
  line: Line,
  isEmergency: boolean,
  fragment?: FragmentMetrics,
): Line => {
  const gaps = end - start - 1;
  const characters =
    fragment?.characters ?? prepared.characters[end] - prepared.characters[start] + gaps;
  const natural = fragment?.naturalWidth ?? getNatural(prepared, start, end, gaps);
  const isLast = fragment?.isLast ?? end === prepared.words.length;
  const endHang = Math.max(
    (fragment?.endHang ?? prepared.endHangs[end - 1]) * options.hangPunctuation,
    (fragment ? (fragment.endProtrusion ?? 0) : (prepared.endProtrusions?.[end - 1] ?? 0)) *
      options.protrusion,
  );
  const startProtrusion = fragment ? fragment.startProtrusion : prepared.startProtrusions?.[start];
  const startHang =
    startProtrusion === undefined
      ? (fragment?.startHang ?? prepared.startHangs[start]) * options.hangQuotes
      : startProtrusion * options.protrusion;
  const target = width + endHang + startHang;
  const delta = isLast && natural <= target ? 0 : target - natural;
  const spaceBudget = gaps * prepared.space * (delta >= 0 ? options.stretch : options.shrink);
  const letterSpacingBudget = characters * options.letterSpacing;
  const capacity = spaceBudget + letterSpacingBudget;
  const ratio = capacity > 0 ? Math.min(1, Math.abs(delta) / capacity) : 0;
  const sign = Math.sign(delta);
  const residual = delta - sign * ratio * capacity;
  const strain =
    isEmergency && delta > 0
      ? 100 *
        cube(
          delta /
            Math.max(
              prepared.space,
              capacity + Math.min(width * EMERGENCY_STRETCH, gaps * prepared.space),
            ),
        )
      : options.mode === "balanced"
        ? 100 *
          cube(
            ratio + Math.abs(residual) / Math.max(capacity, gaps * prepared.space, prepared.space),
          )
        : 100 * cube(ratio);
  const endingCost =
    isLast && (fragment?.isContinued ?? start > 0)
      ? Math.min(
          10000,
          100 *
            cube(
              Math.max(0, options.lastLineFill * width - natural) /
                Math.max(
                  prepared.space,
                  gaps * prepared.space * options.stretch + letterSpacingBudget,
                ),
            ),
        )
      : 0;
  const unbounded = capacity > 0 ? delta / capacity : delta === 0 ? 0 : sign * Infinity;
  line.start = start;
  line.end = end;
  line.width = width;
  line.naturalWidth = natural;
  line.wordSpacing = gaps > 0 ? (sign * ratio * spaceBudget) / gaps : 0;
  line.letterSpacing = sign * ratio * options.letterSpacing;
  line.endHang = endHang;
  line.startHang = startHang;
  line.residual = residual;
  line.isRelaxed = false;
  line.isLast = isLast;
  line.fitness = unbounded < -0.5 ? 0 : unbounded <= 0.5 ? 1 : unbounded <= 1 ? 2 : 3;
  finishLine(line, prepared, options);
  const isOverfull = Math.abs(line.residual) > 0.01;
  const isRejected =
    options.mode === "balanced" && !isEmergency && (isBeyondStretch(delta, capacity) || isOverfull);
  line.demerits = isRejected
    ? Infinity
    : 1 +
      strain * (delta < 0 ? COMPRESSION_PENALTY : 1) +
      (isOverfull
        ? getOverflowCost(line.residual, line.residual < 0 ? options.mode : "strict")
        : 0) +
      endingCost;
  return line;
};
