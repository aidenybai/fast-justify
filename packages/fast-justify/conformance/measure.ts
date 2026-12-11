import { getLineText, type Line, type Prepared } from "../src/index";
import { createLineCounter } from "../src/letters";

const countLetters = createLineCounter();

export interface Case {
  prepared: Prepared;
  lines: Line[];
}

/** An element that measures and renders text in one style. */
export interface Host {
  element: HTMLElement;
  /** Client pixels per CSS pixel along the inline axis, which `zoom` and `transform` change. */
  unit: number;
  isVertical: boolean;
}

export interface Row {
  line: Line;
  text: string;
  /** Rendered minus predicted inline size in CSS pixels. */
  error: number;
}

const PROBE_SIZE = 1000;

export const createHost = (style: string, lang = ""): Host => {
  const element = document.createElement("div");
  element.lang = lang;
  element.style.cssText = `${style};position:absolute;left:0;top:0;visibility:hidden;font-kerning:normal;font-variant-ligatures:none;white-space:pre`;
  document.body.append(element);
  const isVertical = getComputedStyle(element).writingMode !== "horizontal-tb";
  const probe = document.createElement("div");
  probe.style.inlineSize = `${PROBE_SIZE}px`;
  element.append(probe);
  const rect = probe.getBoundingClientRect();
  probe.remove();
  return { element, unit: (isVertical ? rect.height : rect.width) / PROBE_SIZE, isVertical };
};

const getInlineSizes = (host: Host, elements: HTMLElement[]) => {
  host.element.replaceChildren(...elements);
  const range = document.createRange();
  const sizes = elements.map((element) => {
    range.selectNodeContents(element);
    const rect = range.getBoundingClientRect();
    return (host.isVertical ? rect.height : rect.width) / host.unit;
  });
  host.element.replaceChildren();
  return sizes;
};

/** Run `prepareAll` once to record every text it measures, then measure them in one batched read. */
export const getMeasure = (host: Host, prepareAll: (measure: (text: string) => number) => void) => {
  const requestedTexts = new Set<string>();
  prepareAll((text) => {
    requestedTexts.add(text);
    return 1;
  });
  const texts = [...requestedTexts];
  const sizes = getInlineSizes(
    host,
    texts.map((text) => {
      const element = document.createElement("div");
      element.style.inlineSize = "max-content";
      element.textContent = text;
      return element;
    }),
  );
  const sizesByText = new Map(texts.map((text, index) => [text, sizes[index]]));
  return (text: string) => {
    const size = sizesByText.get(text);
    if (size === undefined) throw new Error(`Unmeasured text: ${text}`);
    return size;
  };
};

/** Render each line as one run of text in a box of its measure, and compare it with the prediction. */
export const getRows = (host: Host, cases: Case[], lineStyle = ""): Row[] => {
  const lines = cases.flatMap((innerCase) =>
    innerCase.lines.map((line) => ({ line, text: getLineText(innerCase.prepared, line) })),
  );
  const sizes = getInlineSizes(
    host,
    lines.map((innerLine) => {
      const element = document.createElement("div");
      element.style.cssText = `inline-size:${innerLine.line.width}px;word-spacing:${innerLine.line.wordSpacing}px;letter-spacing:${innerLine.line.letterSpacing}px;${lineStyle}`;
      element.textContent = innerLine.text;
      return element;
    }),
  );
  return lines.map((innerLine, index) => {
    const line = innerLine.line;
    const predicted =
      line.naturalWidth +
      (innerLine.text.match(/[ \u00a0]/g)?.length ?? 0) * line.wordSpacing +
      countLetters(innerLine.text) * line.letterSpacing;
    return { line, text: innerLine.text, error: sizes[index] - predicted };
  });
};
