import { InvalidInputError } from "./errors";

export interface Options {
  /** Word spacing stretch relative to a measured space. Balanced mode may exceed it. */
  stretch: number;
  /** Word spacing shrink relative to a measured space, at most 1. */
  shrink: number;
  /** `strict` keeps the stretch and shrink limits hard. */
  mode: "balanced" | "strict";
  /** Largest letter spacing in pixels per grapheme. */
  tracking: number;
  /** Cost multiplier for tightening a line rather than opening it. */
  compressionPenalty: number;
  /** Fallback scoring capacity as a fraction of the width, used when nothing fits. */
  emergencyStretch: number;
  /** Fraction of trailing punctuation that may hang past the right margin. */
  hanging: number;
  /** Fraction of a leading quote that may hang past the left margin. */
  opening: number;
  /** Strength of supplied optical margins, from 0 to 1. */
  protrusion: number;
  /** Cost when neighbouring lines differ by more than one fitness class. */
  adjacentPenalty: number;
  /** Fraction of the measure the last line should fill. */
  lastLine: number;
  /** `soft` prices a short last line by its missing width, `fit` by its flexibility. */
  ending: "soft" | "fit";
  widowPenalty: number;
  hyphenPenalty: number;
  consecutiveHyphenPenalty: number;
  /** Cost of a hyphen on the line before the last. */
  finalHyphenPenalty: number;
  /** Cost of breaking after a hyphen the source already has, as in "well-known". */
  explicitHyphenPenalty: number;
  /** Set exactly this many lines, or as many as the paragraph takes set ragged. */
  lines?: number | "ragged";
}

export const defaultOptions: Options = {
  stretch: 0.6,
  shrink: 0.25,
  mode: "balanced",
  tracking: 0.3,
  compressionPenalty: 2,
  emergencyStretch: 0.15,
  hanging: 1,
  opening: 0.3,
  protrusion: 1,
  adjacentPenalty: 100,
  lastLine: 0.33,
  ending: "fit",
  widowPenalty: 300,
  hyphenPenalty: 50,
  consecutiveHyphenPenalty: 200,
  finalHyphenPenalty: 200,
  explicitHyphenPenalty: 20,
};

/** One column width, or one width per line with the last repeating. */
export type Measure = number | readonly number[];

export const isFiniteNonnegative = (value: number) => Number.isFinite(value) && value >= 0;

export const getWidths = (measure: Measure): readonly number[] => {
  const widths = typeof measure === "number" ? [measure] : measure;
  if (widths.length === 0 || widths.some((width) => !Number.isFinite(width) || width <= 0)) {
    throw new InvalidInputError("Measure must be positive");
  }
  return widths;
};

export const resolveOptions = (policy: Partial<Options>): Options => {
  const options = { ...defaultOptions, ...policy };
  if (options.mode !== "balanced" && options.mode !== "strict") {
    throw new InvalidInputError("Unknown fitting mode");
  }
  if (
    options.lines !== undefined &&
    options.lines !== "ragged" &&
    !(Number.isInteger(options.lines) && options.lines > 0)
  ) {
    throw new InvalidInputError("Invalid line count");
  }
  if (options.ending !== "soft" && options.ending !== "fit") {
    throw new InvalidInputError("Unknown ending model");
  }
  for (const [key, value] of Object.entries(options)) {
    if (key === "mode" || key === "ending" || key === "lines") continue;
    if (typeof value !== "number" || !isFiniteNonnegative(value)) {
      throw new InvalidInputError("Policy values must be finite and nonnegative");
    }
  }
  if (
    options.shrink > 1 ||
    options.lastLine > 1 ||
    options.hanging > 1 ||
    options.opening > 1 ||
    options.protrusion > 1
  ) {
    throw new InvalidInputError(
      "Shrink, lastLine, hanging, opening, and protrusion must be at most 1",
    );
  }
  return options;
};
