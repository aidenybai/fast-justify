import type { Line } from "./fit";
import { defaultOptions, type Options } from "./options";
import { countGraphemes, type Prepared } from "./prepare";
import { InvalidInputError } from "./errors";
import { getLineText, solve } from "./solve";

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
  const options = { ...defaultOptions, ...policy };
  const tracking = formatNumber(options.tracking);
  return {
    "--j-cap": "1000000px",
    "--j-left": "0px",
    "--j-d": "min(var(--j-cap), calc(100cqw - var(--j-n)))",
    "--j-t": `clamp(-${tracking}px, calc(min(0px, var(--j-d)) * var(--j-m) + max(0px, var(--j-d)) * var(--j-p)), ${tracking}px)`,
    "--j-s": `max(-${formatNumber(prepared.space * options.shrink)}px, calc((var(--j-d) - var(--j-t) * var(--j-c)) / var(--j-g)))`,
    "--j-gap": `calc(${formatNumber(prepared.space)}px + var(--j-t) + var(--j-s))`,
  };
};

const getStaticLine = (prepared: Prepared, line: Line, options: Options): StaticLine => {
  const gaps = line.end - line.start - 1;
  const characters = countGraphemes(getLineText(prepared, line));
  const loose = gaps * prepared.space * options.stretch + characters * options.tracking;
  const tight = gaps * prepared.space * options.shrink + characters * options.tracking;
  const natural = formatNumber(line.natural - line.hanging - line.opening);
  const properties: Record<string, string> = {
    "--j-n": `${natural}px`,
    "--j-m": formatCoefficient(tight ? options.tracking / tight : 0),
    "--j-p": formatCoefficient(loose ? options.tracking / loose : 0),
    "--j-c": String(characters),
    "--j-g": String(Math.max(1, gaps)),
  };
  if (line.opening) properties["--j-left"] = `${formatNumber(-line.opening)}px`;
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
  const options = { ...defaultOptions, ...policy };
  const bands: StaticBand[] = [];
  let previousPlan = "";
  for (
    let width = min;
    width <= max + 1e-8;
    width = min + Math.round((width - min) / step + 1) * step
  ) {
    const layout = solve(prepared, width, policy);
    const isFitted = !layout.lines.some((line) => Math.abs(line.residual) > 0.5);
    const plan = isFitted
      ? JSON.stringify(
          layout.lines.map((line) => [line.start, line.end, line.startOffset, line.endOffset]),
        )
      : "native";
    const lastBand = bands.at(-1);
    if (lastBand && plan === previousPlan) lastBand.max = width + step;
    else {
      bands.push({
        min: width,
        max: width + step,
        lines: isFitted ? layout.lines.map((line) => getStaticLine(prepared, line, options)) : null,
      });
    }
    previousPlan = plan;
  }
  return bands;
};
