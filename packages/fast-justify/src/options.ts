import { InvalidInputError } from "./errors";

export interface Options {
  /** Word spacing stretch relative to a measured space. Balanced mode may exceed it. */
  stretch: number;
  /** Word spacing shrink relative to a measured space, at most 1. */
  shrink: number;
  /** `strict` keeps the stretch and shrink limits hard. */
  mode: "balanced" | "strict";
  /** Largest letter spacing in pixels per grapheme. */
  letterSpacing: number;
  /** Fraction of trailing punctuation that may hang past the right margin. */
  hangPunctuation: number;
  /** Fraction of a leading quote that may hang past the left margin. */
  hangQuotes: number;
  /** Strength of supplied optical margins, from 0 to 1. */
  protrusion: number;
  /** Fraction of the measure the last line should fill. */
  lastLineFill: number;
  /** Set exactly this many lines, or as many as the paragraph takes set ragged. */
  lineCount?: number | "ragged";
}

export const defaultOptions: Options = {
  stretch: 0.6,
  shrink: 0.25,
  mode: "balanced",
  letterSpacing: 0.3,
  hangPunctuation: 1,
  hangQuotes: 0.3,
  protrusion: 1,
  lastLineFill: 0.33,
};

const OPTION_KEYS = new Set([...Object.keys(defaultOptions), "lineCount"]);

/** One column width, or one width per line with the last repeating. */
export type Measure = number | readonly number[];

export const isFiniteNonnegative = (value: number) => Number.isFinite(value) && value >= 0;

export const getWidths = (measure: Measure): readonly number[] => {
  const widths = typeof measure === "number" ? [measure] : measure;
  if (!Array.isArray(widths) || widths.length === 0) {
    throw new InvalidInputError("Measure must be positive");
  }
  for (let index = 0; index < widths.length; index++) {
    if (!(Number.isFinite(widths[index]) && widths[index] > 0)) {
      throw new InvalidInputError("Measure must be positive");
    }
  }
  return widths;
};

export const resolveOptions = (policy: Partial<Options>): Options => {
  for (const key of Object.keys(policy)) {
    if (!OPTION_KEYS.has(key)) throw new InvalidInputError(`Unknown option: ${key}`);
  }
  const options: Options = {
    stretch: policy.stretch === undefined ? defaultOptions.stretch : policy.stretch,
    shrink: policy.shrink === undefined ? defaultOptions.shrink : policy.shrink,
    mode: policy.mode === undefined ? defaultOptions.mode : policy.mode,
    letterSpacing:
      policy.letterSpacing === undefined ? defaultOptions.letterSpacing : policy.letterSpacing,
    hangPunctuation:
      policy.hangPunctuation === undefined
        ? defaultOptions.hangPunctuation
        : policy.hangPunctuation,
    hangQuotes: policy.hangQuotes === undefined ? defaultOptions.hangQuotes : policy.hangQuotes,
    protrusion: policy.protrusion === undefined ? defaultOptions.protrusion : policy.protrusion,
    lastLineFill:
      policy.lastLineFill === undefined ? defaultOptions.lastLineFill : policy.lastLineFill,
    lineCount: policy.lineCount,
  };
  if (options.mode !== "balanced" && options.mode !== "strict") {
    throw new InvalidInputError("Unknown fitting mode");
  }
  if (
    options.lineCount !== undefined &&
    options.lineCount !== "ragged" &&
    !(Number.isInteger(options.lineCount) && options.lineCount > 0)
  ) {
    throw new InvalidInputError("Invalid line count");
  }
  if (
    ![
      options.stretch,
      options.shrink,
      options.letterSpacing,
      options.hangPunctuation,
      options.hangQuotes,
      options.protrusion,
      options.lastLineFill,
    ].every((value) => typeof value === "number" && isFiniteNonnegative(value))
  ) {
    throw new InvalidInputError("Policy values must be finite and nonnegative");
  }
  if (
    options.shrink > 1 ||
    options.lastLineFill > 1 ||
    options.hangPunctuation > 1 ||
    options.hangQuotes > 1 ||
    options.protrusion > 1
  ) {
    throw new InvalidInputError(
      "Shrink, lastLineFill, hangPunctuation, hangQuotes, and protrusion must be at most 1",
    );
  }
  return options;
};
