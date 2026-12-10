import type { Options } from "./options";
import type { Prepared } from "./prepare";

export interface Line {
  start: number;
  end: number;
  /** The measure this line was fitted to. */
  width: number;
  natural: number;
  wordSpacing: number;
  tracking: number;
  /** Optical credit past the right margin. */
  hanging: number;
  /** Optical credit past the left margin. Render the line at `-opening`. */
  opening: number;
  /** Width left over: positive when underfull, negative when overfull. */
  residual: number;
  /** Whether finishing the line spaced its words past the preferred limits. */
  isRelaxed: boolean;
  cost: number;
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
  natural: number;
  characters: number;
  isLast: boolean;
  isContinued: boolean;
  hanging: number;
  opening: number;
  startProtrusion: number | undefined;
  endProtrusion: number | undefined;
}

const cube = (value: number) => value * value * value;

const CUBE_ROOT_OF_TWO = Math.cbrt(2);

const getNatural = (prepared: Prepared, start: number, end: number, gaps: number) =>
  prepared.kerning === undefined
    ? prepared.widths[end] - prepared.widths[start] + gaps * prepared.space
    : prepared.widths[end] -
      prepared.widths[start] +
      gaps * prepared.space +
      (prepared.kerning[end - 1] - prepared.kerning[start]);

export const isTooLoose = (
  prepared: Prepared,
  start: number,
  end: number,
  width: number,
  options: Options,
) => {
  const gaps = end - start - 1;
  const characters = prepared.characters[end] - prepared.characters[start] + gaps;
  const capacity = gaps * prepared.space * options.stretch + characters * options.tracking;
  return width - getNatural(prepared, start, end, gaps) > capacity * CUBE_ROOT_OF_TWO + 0.01;
};

export const createLine = (): Line => ({
  start: 0,
  end: 0,
  width: 0,
  natural: 0,
  wordSpacing: 0,
  tracking: 0,
  hanging: 0,
  opening: 0,
  residual: 0,
  isRelaxed: false,
  cost: 0,
  isLast: false,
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
  const natural = fragment?.natural ?? getNatural(prepared, start, end, gaps);
  const isLast = fragment?.isLast ?? end === prepared.words.length;
  const hanging = Math.max(
    (fragment?.hanging ?? prepared.endHangs[end - 1]) * options.hanging,
    (fragment ? (fragment.endProtrusion ?? 0) : (prepared.endProtrusions?.[end - 1] ?? 0)) *
      options.protrusion,
  );
  const startProtrusion = fragment ? fragment.startProtrusion : prepared.startProtrusions?.[start];
  const opening =
    startProtrusion === undefined
      ? (fragment?.opening ?? prepared.startHangs[start]) * options.opening
      : startProtrusion * options.protrusion;
  const target = width + hanging + opening;
  const delta = isLast && natural <= target ? 0 : target - natural;
  const spaceBudget = gaps * prepared.space * (delta >= 0 ? options.stretch : options.shrink);
  const trackingBudget = characters * options.tracking;
  const capacity = spaceBudget + trackingBudget;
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
              capacity + Math.min(width * options.emergencyStretch, gaps * prepared.space),
            ),
        )
      : options.mode === "balanced"
        ? 100 *
          cube(
            ratio + Math.abs(residual) / Math.max(capacity, gaps * prepared.space, prepared.space),
          )
        : 100 * cube(ratio);
  const missing = Math.max(0, options.lastLine * width - natural);
  const endingCost =
    isLast && (fragment?.isContinued ?? start > 0)
      ? options.ending === "fit"
        ? (options.widowPenalty / 300) *
          Math.min(
            10000,
            100 *
              cube(
                missing /
                  Math.max(
                    prepared.space,
                    gaps * prepared.space * options.stretch + trackingBudget,
                  ),
              ),
          )
        : options.widowPenalty * Math.pow(missing / width, 2)
      : 0;
  const unbounded = capacity > 0 ? delta / capacity : delta === 0 ? 0 : sign * Infinity;
  line.start = start;
  line.end = end;
  line.width = width;
  line.natural = natural;
  line.wordSpacing = gaps > 0 ? (sign * ratio * spaceBudget) / gaps : 0;
  line.tracking = sign * ratio * options.tracking;
  line.hanging = hanging;
  line.opening = opening;
  line.residual = residual;
  line.isRelaxed = false;
  line.isLast = isLast;
  line.fitness = unbounded < -0.5 ? 0 : unbounded <= 0.5 ? 1 : unbounded <= 1 ? 2 : 3;
  finishLine(line, prepared, options);
  const isOverfull = Math.abs(line.residual) > 0.01;
  const isRejected =
    options.mode === "balanced" &&
    options.emergencyStretch > 0 &&
    !isEmergency &&
    (delta > capacity * CUBE_ROOT_OF_TWO + 0.01 || isOverfull);
  line.cost = isRejected
    ? Infinity
    : 1 +
      strain * (delta < 0 ? options.compressionPenalty : 1) +
      (isOverfull
        ? getOverflowCost(line.residual, line.residual < 0 ? options.mode : "strict")
        : 0) +
      endingCost;
  return line;
};
