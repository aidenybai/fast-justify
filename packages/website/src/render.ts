import { LINKS, type Language } from "./languages";
import type { Frame, Mark } from "./layout";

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
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const MORPH = { duration: 700, easing: "cubic-bezier(0.645, 0.045, 0.355, 1)" };
const REVEAL = { duration: 520, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const EXIT = { duration: 200, easing: "ease-out" };
const ENTER_RISE = 6;
const ENTER_STAGGER_PER_PIXEL = 1.2;
const MARK_INSET = 0.75;
const MARK_DELAY_AFTER_MORPH = 420;
const MARK_DELAY_AFTER_ENTER = 520;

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

export const isReducedMotion = () => matchMedia(REDUCED_MOTION).matches;

export const appendWord = (parent: HTMLElement, word: string, isFocusable: boolean) => {
  for (const [text, href] of LINKS) {
    const index = word.indexOf(text);
    if (index === -1) continue;
    const link = createElement("a", undefined, text);
    link.href = href;
    if (!isFocusable) link.tabIndex = -1;
    parent.append(word.slice(0, index), link, word.slice(index + text.length));
    return;
  }
  parent.append(word);
};

export const fadeOut = (element: HTMLElement) => {
  const animation = element.animate([{ opacity: 1 }, { opacity: 0 }], {
    ...EXIT,
    fill: "forwards",
  });
  animation.onfinish = () => element.remove();
};

const getTranslate = (x: number, y: number) => `translate(${x}px, ${y}px)`;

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
  return { element, words: [], marks: new Map() };
};

export const setWords = (layer: Layer, words: string[]) => {
  layer.words = words.map((word) => {
    const element = createElement("span", "word");
    appendWord(element, word, false);
    return element;
  });
  layer.element.append(...layer.words);
};

const createMark = (layer: Layer, afterWord: number) => {
  const view = {
    element: createElement("span", "mark"),
    line: createElement("span", "mark-line"),
    start: createElement("span", "mark-tick"),
    end: createElement("span", "mark-tick"),
  };
  view.element.append(view.line, view.start, view.end);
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

export const showFrame = (layer: Layer, frame: Frame, motion: Motion) => {
  const isReduced = isReducedMotion();
  const transforms = frame.placements.map((placement) => getTranslate(placement.x, placement.y));
  setTransforms(layer.words, transforms, motion === "morph" && !isReduced ? MORPH : undefined);
  for (const [index, element] of layer.words.entries()) {
    const placement = frame.placements[index];
    element.style.letterSpacing = `${placement.letterSpacing}px`;
    if (motion !== "enter") continue;
    const timing = {
      ...REVEAL,
      delay: placement.y * ENTER_STAGGER_PER_PIXEL,
      fill: "backwards",
    } satisfies KeyframeAnimationOptions;
    element.animate(
      isReduced
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: getTranslate(placement.x, placement.y + ENTER_RISE) },
            { opacity: 1, transform: transforms[index] },
          ],
      timing,
    );
  }
  showMarks(layer, frame.marks, motion, isReduced);
};

export const slideFrom = (element: HTMLElement, offset: number) => {
  if (offset === 0 || isReducedMotion()) return;
  element.animate(
    [{ transform: `translateY(${offset}px)` }, { transform: "translateY(0px)" }],
    MORPH,
  );
};
