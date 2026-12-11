import { prepare, type Run } from "fast-justify";
import type { Segment } from "./languages";
import { appendRun, createElement } from "./render";

export const getMeasure = (host: HTMLElement, runs: readonly Run<Segment>[]) => {
  const widths = new Map<Segment | undefined, Map<string, number>>();
  const measureRuns = (pieces: readonly Run<Segment>[]) => {
    const probes = pieces.map((piece) => {
      const probe = createElement("span", "probe");
      appendRun(probe, piece, { isFocusable: false });
      return probe;
    });
    host.append(...probes);
    for (const [index, piece] of pieces.entries()) {
      const styleWidths = widths.get(piece.style) ?? new Map<string, number>();
      styleWidths.set(piece.text, probes[index].getBoundingClientRect().width);
      widths.set(piece.style, styleWidths);
    }
    for (const probe of probes) probe.remove();
  };
  const requested: Run<Segment>[] = [];
  prepare(runs, (text, style) => {
    requested.push({ text, style });
    return 1;
  });
  measureRuns(requested);
  return (text: string, style: Segment | undefined) => {
    if (!widths.get(style)?.has(text)) measureRuns([{ text, style }]);
    return widths.get(style)?.get(text) ?? Number.NaN;
  };
};
