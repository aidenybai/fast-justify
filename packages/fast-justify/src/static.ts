import type { Line } from "./fit";
import { countLetters } from "./letters";
import { resolveOptions, type Options } from "./options";
import type { Prepared } from "./prepare";
import { InvalidInputError } from "./errors";
import { createSolver, getLineText } from "./solve";

export interface StaticLine {
  line: Line;
  /** CSS custom properties that fit the line to its container. */
  properties: Record<string, string>;
}

export interface StaticBand {
  min: number;
  max: number;
  /** The band's lines, or null where the paragraph doesn't fit and native wrapping stays. */
  lines: StaticLine[] | null;
}

const formatNumber = (value: number) => String(Number(value.toFixed(10)));
const formatCoefficient = (value: number) => String(Number(value.toFixed(7)));

/** CSS custom properties to declare once on the paragraph. */
export const getStaticSpacing = (
  prepared: Prepared,
  policy: Partial<Options> = {},
): Record<string, string> => {
  const options = resolveOptions(policy);
  const letterSpacing = formatNumber(options.letterSpacing);
  return {
    "--j-cap": "1000000px",
    "--j-left": "0px",
    "--j-d": "min(var(--j-cap), calc(100cqw - var(--j-n)))",
    "--j-t": `clamp(-${letterSpacing}px, calc(min(0px, var(--j-d)) * var(--j-m) + max(0px, var(--j-d)) * var(--j-p)), ${letterSpacing}px)`,
    "--j-s": `max(-${formatNumber(prepared.space * options.shrink)}px, calc((var(--j-d) - var(--j-t) * var(--j-c)) / var(--j-g)))`,
    "--j-gap": `calc(${formatNumber(prepared.space)}px + var(--j-t) + var(--j-s))`,
  };
};

const WORD_SPACE = /[ \u00a0]/g;

const getStaticLine = (prepared: Prepared, line: Line, options: Options): StaticLine => {
  const text = getLineText(prepared, line);
  const gaps = text.match(WORD_SPACE)?.length ?? 0;
  const characters = countLetters(text);
  const loose = gaps * prepared.space * options.stretch + characters * options.letterSpacing;
  const tight = gaps * prepared.space * options.shrink + characters * options.letterSpacing;
  const natural = formatNumber(line.naturalWidth - line.endHang - line.startHang);
  const properties: Record<string, string> = {
    "--j-n": `${natural}px`,
    "--j-m": formatCoefficient(tight ? options.letterSpacing / tight : 0),
    "--j-p": formatCoefficient(loose ? options.letterSpacing / loose : 0),
    "--j-c": String(characters),
    "--j-g": String(Math.max(1, gaps)),
  };
  if (line.startHang) properties["--j-left"] = `${formatNumber(-line.startHang)}px`;
  if (line.isLast) properties["--j-cap"] = "0px";
  if (gaps === 0) properties["--j-s"] = "0px";
  else if (options.mode === "strict") {
    const target = `calc(100cqw - ${natural}px)`;
    const delta = line.isLast ? `min(0px, ${target})` : target;
    const shrink = tight
      ? `clamp(-${formatNumber(prepared.space * options.shrink)}px, calc(${delta} * ${formatNumber((prepared.space * options.shrink) / tight)}), 0px)`
      : "0px";
    const stretch = loose
      ? `clamp(0px, calc(${delta} * ${formatNumber((prepared.space * options.stretch) / loose)}), ${formatNumber(prepared.space * options.stretch)}px)`
      : "0px";
    properties["--j-s"] = `calc(${shrink} + ${stretch})`;
  }
  return { line, properties };
};

const hasSameBreaks = (left: readonly Line[] | null, right: readonly Line[] | null) => {
  if (left === null || right === null) return left === right;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) {
    if (
      left[index].start !== right[index].start ||
      left[index].end !== right[index].end ||
      left[index].startOffset !== right[index].startOffset ||
      left[index].endOffset !== right[index].endOffset
    ) {
      return false;
    }
  }
  return true;
};

/** Solve a paragraph at every `step` pixels from `min` to `max`, and merge equal break plans. */
export const compileStatic = (
  prepared: Prepared,
  min: number,
  max: number,
  step = 1,
  policy: Partial<Options> = {},
): StaticBand[] => {
  if (
    !(min > 0) ||
    !(max >= min) ||
    !(step > 0) ||
    ![min, max, step].every(Number.isFinite) ||
    min + step === min ||
    max + step === max
  ) {
    throw new InvalidInputError("Invalid static measure range");
  }
  const options = resolveOptions(policy);
  const solveAt = createSolver(prepared, options);
  const bands: StaticBand[] = [];
  let previousLines: Line[] | null = null;
  for (
    let width = min;
    width <= max + 1e-8;
    width = min + Math.round((width - min) / step + 1) * step
  ) {
    const layout = solveAt([width]);
    const lines = layout.lines.some((line) => Math.abs(line.residual) > 0.5) ? null : layout.lines;
    const lastBand = bands.at(-1);
    if (lastBand && hasSameBreaks(previousLines, lines)) lastBand.max = width + step;
    else {
      bands.push({
        min: width,
        max: width + step,
        lines: lines && lines.map((line) => getStaticLine(prepared, line, options)),
      });
    }
    previousLines = lines;
  }
  return bands;
};
