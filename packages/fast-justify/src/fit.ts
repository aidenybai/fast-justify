import type { Options } from "./options";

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

const COMPRESSION_PENALTY = 2;
const EMERGENCY_STRETCH = 0.15;

const cube = (value: number) => value * value * value;

const getEmergencyStrain = (
  delta: number,
  capacity: number,
  width: number,
  spaces: number,
  space: number,
) =>
  100 *
  cube(delta / Math.max(space, capacity + Math.min(width * EMERGENCY_STRETCH, spaces * space)));

const CUBE_ROOT_OF_TWO = Math.cbrt(2);

const isBeyondStretch = (delta: number, capacity: number) =>
  delta > capacity * CUBE_ROOT_OF_TWO + 0.01;

export const getCapacity = (space: number, spaces: number, characters: number, options: Options) =>
  spaces * space * options.stretch + characters * options.letterSpacing;

export const isLoosenedWithout = (
  natural: number,
  spaces: number,
  characters: number,
  space: number,
  options: Options,
) => natural + getCapacity(space, spaces, characters, options) * CUBE_ROOT_OF_TWO >= 0;

export const isTooLoose = (
  space: number,
  spaces: number,
  natural: number,
  characters: number,
  width: number,
  options: Options,
) => isBeyondStretch(width - natural, getCapacity(space, spaces, characters, options));

export const isClearlyTooLoose = (
  space: number,
  spaces: number,
  natural: number,
  characters: number,
  width: number,
  options: Options,
) => {
  const capacity = getCapacity(space, spaces, characters, options);
  return isBeyondStretch(width - natural - 1e-9 * (width + natural + capacity), capacity);
};

export const isClearlyTooTight = (
  space: number,
  spaces: number,
  natural: number,
  characters: number,
  width: number,
  options: Options,
) => {
  const capacity = spaces * space * options.shrink + characters * options.letterSpacing;
  return width - natural + capacity < -0.01 - 1e-9 * (width + natural + capacity);
};

export const getEmergencyLooseFloor = (
  width: number,
  natural: number,
  characters: number,
  spaces: number,
  endHang: number,
  space: number,
  options: Options,
) => {
  const delta = width + endHang - natural;
  if (!(delta > 0)) return 1;
  return (
    1 +
    getEmergencyStrain(delta, getCapacity(space, spaces, characters, options), width, spaces, space)
  );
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

const finishLine = (line: Line, spaces: number, space: number, options: Options) => {
  if (options.mode === "strict" || spaces === 0 || line.residual === 0) return;
  const wordSpacing = Math.max(-space * options.shrink, line.wordSpacing + line.residual / spaces);
  const adjustment = wordSpacing - line.wordSpacing;
  line.isRelaxed = Math.abs(adjustment) > 1e-9;
  line.residual -= adjustment * spaces;
  if (Math.abs(line.residual) < 1e-9) line.residual = 0;
  line.wordSpacing = wordSpacing;
};

export const fitLine = (
  line: Line,
  width: number,
  natural: number,
  characters: number,
  spaces: number,
  endHang: number,
  startHang: number,
  isLast: boolean,
  isContinued: boolean,
  space: number,
  options: Options,
  isEmergency: boolean,
): Line => {
  const target = width + endHang + startHang;
  const delta = isLast && natural <= target ? 0 : target - natural;
  const spaceBudget = spaces * space * (delta >= 0 ? options.stretch : options.shrink);
  const letterSpacingBudget = characters * options.letterSpacing;
  const capacity = spaceBudget + letterSpacingBudget;
  const ratio = capacity > 0 ? Math.min(1, Math.abs(delta) / capacity) : 0;
  const sign = Math.sign(delta);
  const residual = delta - sign * ratio * capacity;
  const unbounded = capacity > 0 ? delta / capacity : delta === 0 ? 0 : sign * Infinity;
  line.width = width;
  line.naturalWidth = natural;
  line.wordSpacing = spaces > 0 ? (sign * ratio * spaceBudget) / spaces : 0;
  line.letterSpacing = sign * ratio * options.letterSpacing;
  line.endHang = endHang;
  line.startHang = startHang;
  line.residual = residual;
  line.isRelaxed = false;
  line.isLast = isLast;
  line.fitness = unbounded < -0.5 ? 0 : unbounded <= 0.5 ? 1 : unbounded <= 1 ? 2 : 3;
  finishLine(line, spaces, space, options);
  const isOverfull = Math.abs(line.residual) > 0.01;
  if (
    options.mode === "balanced" &&
    !isEmergency &&
    (isBeyondStretch(delta, capacity) || isOverfull)
  ) {
    line.demerits = Infinity;
    return line;
  }
  const strain =
    isEmergency && delta > 0
      ? getEmergencyStrain(delta, capacity, width, spaces, space)
      : options.mode === "balanced"
        ? 100 * cube(ratio + Math.abs(residual) / Math.max(capacity, spaces * space, space))
        : 100 * cube(ratio);
  const endingCost =
    isLast && isContinued
      ? Math.min(
          10000,
          100 *
            cube(
              Math.max(0, options.lastLineFill * width - natural) /
                Math.max(space, spaces * space * options.stretch + letterSpacingBudget),
            ),
        )
      : 0;
  line.demerits =
    1 +
    strain * (delta < 0 ? COMPRESSION_PENALTY : 1) +
    (isOverfull ? getOverflowCost(line.residual, line.residual < 0 ? options.mode : "strict") : 0) +
    endingCost;
  return line;
};
