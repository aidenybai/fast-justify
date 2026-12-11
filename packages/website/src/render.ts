import type { Run } from "fast-justify";
import { getText, type Language, type Segment } from "./languages";
import type { Frame, Mark, Placement } from "./layout";

export type Motion = "instant" | "morph" | "enter";

interface MarkView {
  element: HTMLElement;
  line: HTMLElement;
  start: HTMLElement;
  end: HTMLElement;
}

export interface Layer {
  element: HTMLElement;
  words: HTMLElement[];
  marks: Map<number, MarkView>;
  guides: MarkView[];
}

interface AppendOptions {
  isFocusable: boolean;
}

interface Snapshot {
  x: number;
  y: number;
  opacity: number;
}

const MORPH = { duration: 700, easing: "cubic-bezier(0.645, 0.045, 0.355, 1)" };
const REVEAL = { duration: 500, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const EXIT = { duration: 200, easing: "ease-out" };
const ENTER_RISE = 6;
const ENTER_BLUR = 4;
const ENTER_DELAY = 40;
const ENTER_STAGGER_PER_PIXEL = 0.8;
const WRAP_SHIFT = 10;
const MARK_INSET = 0.75;
const MARK_DELAY_AFTER_MORPH = 420;
const MARK_DELAY_AFTER_ENTER = 460;
const GUIDE_DELAY_AFTER_ENTER = 160;
const GUIDE_CLASSES = ["mark guide", "mark guide guide-end"];

export const createElement = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className?: string,
  text?: string,
) => {
  const element = document.createElement(tag);
  if (className !== undefined) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

export const appendRun = (parent: HTMLElement, run: Run<Segment>, options: AppendOptions) => {
  if (run.style === undefined) {
    parent.append(run.text);
    return;
  }
  if (run.style.kind !== "link") {
    parent.append(
      createElement(run.style.kind === "code" ? "code" : "span", run.style.kind, run.text),
    );
    return;
  }
  const link = createElement("a", undefined, run.text);
  link.href = run.style.href;
  if (!options.isFocusable) link.tabIndex = -1;
  parent.append(link);
};

export const fadeOut = (element: HTMLElement) => {
  const animation = element.animate([{ opacity: 1 }, { opacity: 0 }], {
    ...EXIT,
    fill: "forwards",
  });
  animation.onfinish = () => element.remove();
};

export const getTranslate = (x: number, y: number) => `translate(${x}px, ${y}px)`;

const setTransforms = (
  elements: HTMLElement[],
  transforms: string[],
  timing: KeyframeAnimationOptions | undefined,
) => {
  const currents =
    timing === undefined ? [] : elements.map((element) => getComputedStyle(element).transform);
  for (const [index, element] of elements.entries()) {
    for (const animation of element.getAnimations()) animation.cancel();
    element.style.transform = transforms[index];
    if (timing !== undefined) {
      element.animate([{ transform: currents[index] }, { transform: transforms[index] }], timing);
    }
  }
};

export const createLayer = (parent: HTMLElement, language: Language): Layer => {
  const element = createElement("div", "layer");
  element.lang = language.id;
  element.dir = language.direction;
  element.style.fontFamily = `${language.family}, serif`;
  parent.append(element);
  return { element, words: [], marks: new Map(), guides: [] };
};

export const setWords = (layer: Layer, words: readonly Run<Segment>[][]) => {
  if (layer.words.length === 0) {
    layer.words = words.map(() => createElement("span", "word"));
    layer.element.append(...layer.words);
  }
  for (const [index, runs] of words.entries()) {
    const element = layer.words[index];
    if (element.textContent === getText(runs)) continue;
    element.replaceChildren();
    for (const run of runs) appendRun(element, run, { isFocusable: false });
  }
};

const createMarkView = (className: string): MarkView => {
  const view = {
    element: createElement("span", className),
    line: createElement("span", "mark-line"),
    start: createElement("span", "mark-tick"),
    end: createElement("span", "mark-tick"),
  };
  view.element.append(view.line, view.start, view.end);
  return view;
};

const createMark = (layer: Layer, afterWord: number) => {
  const view = createMarkView("mark");
  layer.element.append(view.element);
  layer.marks.set(afterWord, view);
  return view;
};

const drawMark = (view: MarkView, width: number, delay: number, isReduced: boolean) => {
  const timing = { ...REVEAL, delay, fill: "backwards" } satisfies KeyframeAnimationOptions;
  view.element.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  if (isReduced) return;
  const middle = `translateX(${width / 2}px)`;
  view.line.animate(
    [{ transform: `${middle} scaleX(0)` }, { transform: `scaleX(${width})` }],
    timing,
  );
  view.start.animate([{ transform: middle }, { transform: "translateX(0px)" }], timing);
  view.end.animate([{ transform: middle }, { transform: `translateX(${width}px)` }], timing);
};

const showMarks = (layer: Layer, marks: Mark[], motion: Motion, isReduced: boolean) => {
  const kept = new Set(marks.map((mark) => mark.afterWord));
  for (const [afterWord, view] of layer.marks) {
    if (kept.has(afterWord)) continue;
    layer.marks.delete(afterWord);
    if (motion === "instant") view.element.remove();
    else fadeOut(view.element);
  }
  for (const mark of marks) {
    const width = Math.max(0, mark.width - 2 * MARK_INSET);
    const transforms = [
      getTranslate(mark.x + MARK_INSET, mark.y),
      `scaleX(${width})`,
      "translateX(0px)",
      `translateX(${width}px)`,
    ];
    const existing = layer.marks.get(mark.afterWord);
    const view = existing ?? createMark(layer, mark.afterWord);
    const isMorphing = existing !== undefined && motion === "morph" && !isReduced;
    setTransforms(
      [view.element, view.line, view.start, view.end],
      transforms,
      isMorphing ? MORPH : undefined,
    );
    if (existing !== undefined || motion === "instant") continue;
    drawMark(
      view,
      width,
      motion === "morph" ? MARK_DELAY_AFTER_MORPH : MARK_DELAY_AFTER_ENTER,
      isReduced,
    );
  }
};

const showGuides = (layer: Layer, height: number, motion: Motion, isReduced: boolean) => {
  const isNew = layer.guides.length === 0;
  if (isNew) {
    layer.guides = GUIDE_CLASSES.map(createMarkView);
    layer.element.prepend(...layer.guides.map((guide) => guide.element));
  }
  for (const guide of layer.guides) {
    setTransforms(
      [guide.line, guide.end],
      [`scaleX(${height})`, `translateX(${height}px)`],
      !isNew && motion === "morph" && !isReduced ? MORPH : undefined,
    );
    if (isNew && motion !== "instant") {
      drawMark(guide, height, GUIDE_DELAY_AFTER_ENTER, isReduced);
    }
  }
};

const getSnapshot = (element: HTMLElement): Snapshot => {
  const style = getComputedStyle(element);
  const matrix = new DOMMatrixReadOnly(style.transform);
  return { x: matrix.e, y: matrix.f, opacity: Number(style.opacity) };
};

const getMorphKeyframes = (from: Snapshot, placement: Placement, shift: number) => {
  const start = { transform: getTranslate(from.x, from.y), opacity: from.opacity };
  const end = { transform: getTranslate(placement.x, placement.y), opacity: 1 };
  if (Math.abs(placement.y - from.y) <= ENTER_RISE) return [start, end];
  const step = Math.sign(placement.y - from.y) * shift;
  return [
    start,
    { offset: 0.5, transform: getTranslate(from.x + step, from.y), opacity: 0 },
    { offset: 0.5, transform: getTranslate(placement.x - step, placement.y), opacity: 0 },
    end,
  ];
};

const getEnterKeyframes = (placement: Placement, isReduced: boolean) =>
  isReduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        {
          opacity: 0,
          filter: `blur(${ENTER_BLUR}px)`,
          transform: getTranslate(placement.x, placement.y + ENTER_RISE),
        },
        { opacity: 1, filter: "blur(0px)", transform: getTranslate(placement.x, placement.y) },
      ];

export const showFrame = (layer: Layer, frame: Frame, motion: Motion) => {
  const isReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isMorphing = motion === "morph" && !isReduced;
  const shift = layer.element.dir === "rtl" ? -WRAP_SHIFT : WRAP_SHIFT;
  const snapshots = isMorphing ? layer.words.map(getSnapshot) : [];
  for (const [index, element] of layer.words.entries()) {
    const placement = frame.placements[index];
    for (const animation of element.getAnimations()) animation.cancel();
    element.style.transform = getTranslate(placement.x, placement.y);
    element.style.wordSpacing = `${placement.wordSpacing}px`;
    element.style.letterSpacing = `${placement.letterSpacing}px`;
    if (isMorphing) element.animate(getMorphKeyframes(snapshots[index], placement, shift), MORPH);
    if (motion !== "enter") continue;
    element.animate(getEnterKeyframes(placement, isReduced), {
      ...REVEAL,
      delay: ENTER_DELAY + placement.y * ENTER_STAGGER_PER_PIXEL,
      fill: "backwards",
    });
  }
  showGuides(layer, frame.height, motion, isReduced);
  showMarks(layer, frame.marks, motion, isReduced);
};
