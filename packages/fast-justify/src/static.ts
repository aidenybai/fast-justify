import type { Line } from "./fit";
import { createLineCounter } from "./letters";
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

const hasUnfitLine = (lines: readonly Line[]) => {
  for (let index = 0; index < lines.length; index++) {
    if (Math.abs(lines[index].residual) > 0.5) return true;
  }
  return false;
};

const formatNumber = (value: number) => String(Number(value.toFixed(10)));
const formatCoefficient = (value: number) => String(Number(value.toFixed(7)));

/** CSS custom properties to declare once in a rule that matches every line. */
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

const getStaticLine = (
  prepared: Prepared,
  line: Line,
  options: Options,
  countLetters: (text: string) => number,
): StaticLine => {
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

const hasSameBreaks = (left: readonly StaticLine[] | null, right: readonly Line[] | null) => {
  if (left === null || right === null) return left === null && right === null;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) {
    if (
      left[index].line.start !== right[index].start ||
      left[index].line.end !== right[index].end ||
      left[index].line.startOffset !== right[index].startOffset ||
      left[index].line.endOffset !== right[index].endOffset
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
  const countLetters = createLineCounter();
  const bands: StaticBand[] = [];
  for (
    let width = min;
    width <= max + 1e-8;
    width = min + Math.round((width - min) / step + 1) * step
  ) {
    const layout = solveAt([width]);
    const lines = hasUnfitLine(layout.lines) ? null : layout.lines;
    const lastBand = bands.at(-1);
    if (lastBand && hasSameBreaks(lastBand.lines, lines)) {
      lastBand.max = width + step;
      continue;
    }
    bands.push({
      min: width,
      max: width + step,
      lines: lines && lines.map((line) => getStaticLine(prepared, line, options, countLetters)),
    });
  }
  return bands;
};

const formatStyle = (properties: Record<string, string>) =>
  Object.entries(properties)
    .map((entry) => `${entry[0]}:${entry[1]}`)
    .join(";");

const escapeText = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export interface RenderOptions<Style> {
  /** Pixels between the widths that `compileStatic` solves at. A larger step makes fewer bands and smaller HTML. */
  step?: number;
  /** The options for `breakLines`, which hang punctuation past the paragraph's edges unless `hangPunctuation` and `hangQuotes` are 0. */
  policy?: Partial<Options>;
  /** Wraps the escaped text of a run in the run's markup. A paragraph with styled runs needs it. */
  renderRun?: (html: string, style: Style | undefined) => string;
}

/** HTML for inside the paragraph's element, which sets its lines at every width from `min` to `max` with CSS and no script. */
export const renderStatic = <Style>(
  prepared: Prepared<Style>,
  min: number,
  max: number,
  options: RenderOptions<Style> = {},
): string => {
  const runs = prepared.runs;
  const starts = prepared.starts;
  if (runs === undefined || starts === undefined) {
    throw new InvalidInputError("renderStatic needs the source text that prepare records");
  }
  const renderRun = options.renderRun;
  if (renderRun === undefined && runs.some((run) => run.style !== undefined)) {
    throw new InvalidInputError("Styled runs need renderRun");
  }
  const renderSource = (start: number, end: number) => {
    let html = "";
    let runStart = 0;
    for (const run of runs) {
      const runEnd = runStart + run.text.length;
      if (start < runEnd && end > runStart) {
        const text = escapeText(
          run.text.slice(Math.max(start, runStart) - runStart, Math.min(end, runEnd) - runStart),
        );
        html += renderRun === undefined ? text : renderRun(text, run.style);
      }
      runStart = runEnd;
    }
    return html;
  };
  let rules = "";
  let bands = "";
  let bandCount = 0;
  for (const band of compileStatic(prepared, min, max, options.step, options.policy)) {
    if (band.lines === null) continue;
    bandCount++;
    rules += `@container (width>=${formatNumber(band.min)}px) and (width<${formatNumber(band.max)}px){:scope>span:nth-of-type(${bandCount}){display:block!important}:scope>span:last-child{display:none}}`;
    bands += '<span style="display:none">';
    for (const staticLine of band.lines) {
      const line = staticLine.line;
      const lastWord = line.end - 1;
      bands += `<span${line.isHyphenated ? " data-hyphen" : ""} style="${formatStyle(staticLine.properties)}">${renderSource(
        starts[line.start] + (line.startOffset ?? 0),
        starts[lastWord] + (line.endOffset ?? prepared.words[lastWord].length),
      )}</span>`;
    }
    bands += "</span>";
  }
  return `<style>@scope{:scope{container-type:inline-size}:scope>span:last-child{display:block;text-align:justify}:scope>span:not(:last-child)>span{${formatStyle(getStaticSpacing(prepared, options.policy))};display:block;white-space:nowrap;font-kerning:normal;font-variant-ligatures:none;letter-spacing:var(--j-t);word-spacing:var(--j-s);margin-left:var(--j-left)}:scope>span:not(:last-child)>[data-hyphen]::after{content:"-"}${rules}}</style>${bands}<span>${renderSource(0, Infinity)}</span>`;
};
