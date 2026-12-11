import "@fontsource-variable/eb-garamond";
import "@fontsource/caveat/400.css";
import "@fontsource/inter/400.css";
import "@fontsource/nanum-myeongjo/400.css";
import "@fontsource/noto-naskh-arabic/400.css";
import "@fontsource/noto-serif-devanagari/400.css";
import { breakLines, prepare, type Run } from "fast-justify";
import { getRuns, getWordRuns, languages, type Language, type Segment } from "./languages";
import { getFrames, type Frames, type Mode } from "./layout";
import { getMeasure } from "./measure";
import {
  appendRun,
  createElement,
  createLayer,
  fadeOut,
  setWords,
  showFrame,
  type Layer,
  type Motion,
} from "./render";
import "./style.css";

interface Tab {
  mode: Mode;
  label: string;
  note: string;
}

interface TabView {
  mode: Mode;
  button: HTMLButtonElement;
  progress: HTMLElement;
  note: HTMLElement;
}

interface Paragraph {
  language: Language;
  layer: Layer;
  measure: (text: string, style: Segment | undefined) => number;
  lineHeight: number;
  figures: Intl.NumberFormat;
}

interface Layout {
  milliseconds: number;
  runs: Run<Segment>[];
  words: Run<Segment>[][];
  languageWord: number;
  frames: Frames;
}

interface Page {
  stage: HTMLElement;
  text: HTMLElement;
  select: HTMLSelectElement;
  tabs: TabView[];
  mode: Mode;
  language: Language;
  paragraph: Paragraph;
  layout: Layout;
  width: number;
  autoplay: Animation | undefined;
}

const TABS = [
  { mode: "ragged", label: "normal", note: "ragged edge" },
  { mode: "justified", label: "text-align: justify", note: "gaps too wide" },
  { mode: "fitted", label: "fast-justify", note: "even gaps" },
] satisfies Tab[];

const DWELL_MILLISECONDS = 2600;
const MIN_COLUMN_WIDTH = 160;
const WARM_UP_RUNS = 8;
const SAMPLE_MILLISECONDS = 2;
const FIGURES = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  numberingSystem: "latn",
} satisfies Intl.NumberFormatOptions;

// Chromium coarsens performance.now() to 100 µs without cross-origin isolation.
const getMilliseconds = (run: () => unknown) => {
  for (let warmUp = 0; warmUp < WARM_UP_RUNS; warmUp++) run();
  let samples = 0;
  const startedAt = performance.now();
  while (performance.now() - startedAt < SAMPLE_MILLISECONDS) {
    run();
    samples++;
  }
  return (performance.now() - startedAt) / samples;
};

const waitForStyleSheets = () =>
  Promise.all(
    Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'), (link) =>
      link.sheet === null
        ? new Promise((resolve, reject) => {
            link.addEventListener("load", resolve);
            link.addEventListener("error", reject);
          })
        : undefined,
    ),
  );

const loadFont = (language: Language) =>
  document.fonts.load(
    `1em ${language.family}`,
    getRuns(language, "0")
      .map((run) => run.text)
      .join(""),
  );

const createParagraph = (stage: HTMLElement, language: Language): Paragraph => {
  const layer = createLayer(stage, language);
  const figures = new Intl.NumberFormat(language.id, FIGURES);
  return {
    language,
    layer,
    measure: getMeasure(layer.element, getRuns(language, figures.format(0))),
    lineHeight: Number.parseFloat(getComputedStyle(layer.element).lineHeight),
    figures,
  };
};

const getLayout = (paragraph: Paragraph, width: number): Layout => {
  const language = paragraph.language;
  const placeholder = getRuns(language, paragraph.figures.format(0));
  const milliseconds = getMilliseconds(() =>
    breakLines(prepare(placeholder, paragraph.measure), width, language.options),
  );
  const runs = getRuns(language, paragraph.figures.format(milliseconds));
  const prepared = prepare(runs, paragraph.measure);
  const words = getWordRuns(runs, prepared.words);
  return {
    milliseconds,
    runs,
    words,
    languageWord: words.findIndex((wordRuns) =>
      wordRuns.some((run) => run.style?.kind === "language"),
    ),
    frames: getFrames(
      prepared,
      breakLines(prepared, width, language.options).lines,
      width,
      paragraph.lineHeight,
      language.direction === "rtl",
    ),
  };
};

const setText = (element: HTMLElement, language: Language, runs: readonly Run<Segment>[]) => {
  element.lang = language.id;
  element.dir = language.direction;
  element.replaceChildren();
  for (const run of runs) appendRun(element, run, true);
};

const showNotes = (page: Page) => {
  for (const tab of page.tabs) {
    const mark = page.layout.frames[tab.mode].marks.at(0);
    tab.note.classList.toggle("is-visible", tab.mode === page.mode && mark !== undefined);
    if (mark !== undefined) tab.note.style.setProperty("--note-y", `${mark.y}px`);
  }
};

const showMode = (page: Page, motion: Motion) => {
  const frame = page.layout.frames[page.mode];
  const placement = frame.placements[page.layout.languageWord];
  page.select.style.transform = `translate(${placement.x}px, ${placement.y}px)`;
  page.select.style.width = `${placement.width}px`;
  page.select.style.height = `${page.paragraph.lineHeight}px`;
  showFrame(page.paragraph.layer, frame, motion);
};

const render = (page: Page, motion: Motion) => {
  const frames = page.layout.frames;
  const height = Math.max(frames.ragged.height, frames.justified.height, frames.fitted.height);
  page.stage.style.height = `${height}px`;
  for (const element of page.text.getElementsByClassName("milliseconds")) {
    element.textContent = page.paragraph.figures.format(page.layout.milliseconds);
  }
  setWords(page.paragraph.layer, page.layout.words);
  showNotes(page);
  showMode(page, motion);
};

const selectMode = (page: Page, mode: Mode) => {
  if (page.mode === mode) return;
  page.mode = mode;
  page.stage.dataset.mode = mode;
  for (const tab of page.tabs) tab.button.setAttribute("aria-pressed", String(tab.mode === mode));
  showNotes(page);
  showMode(page, "morph");
};

const play = (page: Page, tabIndex: number) => {
  selectMode(page, page.tabs[tabIndex].mode);
  if (tabIndex === page.tabs.length - 1) return;
  page.autoplay = page.tabs[tabIndex].progress.animate(
    [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
    { duration: DWELL_MILLISECONDS, easing: "linear" },
  );
  page.autoplay.onfinish = () => play(page, tabIndex + 1);
};

const changeLanguage = async (page: Page, language: Language) => {
  page.language = language;
  await loadFont(language);
  if (page.language !== language) return;
  fadeOut(page.paragraph.layer.element);
  page.stage.dir = language.direction;
  page.paragraph = createParagraph(page.stage, language);
  page.layout = getLayout(page.paragraph, page.width);
  setText(page.text, language, page.layout.runs);
  render(page, "enter");
};

const createTabs = (stage: HTMLElement) =>
  TABS.map((tab) => {
    const button = createElement("button", "tab", tab.label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(tab.mode === TABS[0].mode));
    const progress = createElement("span", "progress");
    button.append(progress);
    const note = createElement("span", `note note-${tab.mode}`, tab.note);
    stage.append(note);
    return { mode: tab.mode, button, progress, note };
  });

const createLanguageSelect = () => {
  const select = createElement("select", "language-select");
  select.setAttribute("aria-label", "Language");
  for (const language of languages) {
    const option = createElement("option", undefined, language.name);
    option.lang = language.id;
    select.append(option);
  }
  return select;
};

const listenForFocus = (page: Page) => {
  const setFocused = (target: EventTarget | null, isFocused: boolean) => {
    if (!(target instanceof HTMLAnchorElement)) return;
    for (const link of page.paragraph.layer.element.querySelectorAll("a")) {
      link.classList.toggle("is-focused", isFocused && link.href === target.href);
    }
  };
  page.text.addEventListener("focusin", (event) => setFocused(event.target, true));
  page.text.addEventListener("focusout", (event) => setFocused(event.target, false));
};

const listenForResize = (page: Page, app: HTMLElement) => {
  for (const side of ["left", "right"]) {
    const direction = side === "left" ? -1 : 1;
    const handle = createElement("span", `resize-handle resize-${side}`);
    page.stage.append(handle);
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const startX = event.clientX;
      const startWidth = page.width;
      const resize = (moveEvent: PointerEvent) => {
        const width = startWidth + 2 * direction * (moveEvent.clientX - startX);
        app.style.setProperty("--column", `${Math.max(MIN_COLUMN_WIDTH, width)}px`);
      };
      page.stage.classList.add("is-resizing");
      handle.addEventListener("pointermove", resize);
      handle.addEventListener(
        "lostpointercapture",
        () => {
          handle.removeEventListener("pointermove", resize);
          page.stage.classList.remove("is-resizing");
        },
        { once: true },
      );
    });
  }
};

const start = async (app: HTMLElement) => {
  const language = languages[0];
  const stage = createElement("div", "stage");
  stage.dataset.mode = TABS[0].mode;
  stage.setAttribute("aria-hidden", "true");
  const text = createElement("p", "visually-hidden");
  const select = createLanguageSelect();
  const tabs = createTabs(stage);
  const nav = createElement("nav", "tabs");
  nav.setAttribute("aria-label", "Alignment");
  nav.append(...tabs.map((tab) => tab.button));
  const article = createElement("article", "paragraph");
  article.append(select, text, stage);
  app.append(nav, article);
  await waitForStyleSheets();
  await Promise.all([
    loadFont(language),
    document.fonts.load("12px Inter"),
    document.fonts.load("20px Caveat", TABS.map((tab) => tab.note).join(" ")),
  ]);
  const paragraph = createParagraph(stage, language);
  const width = stage.getBoundingClientRect().width;
  const page: Page = {
    stage,
    text,
    select,
    tabs,
    mode: TABS[0].mode,
    language,
    paragraph,
    layout: getLayout(paragraph, width),
    width,
    autoplay: undefined,
  };
  setText(text, language, page.layout.runs);
  render(page, "enter");
  document.body.classList.add("ready");
  select.addEventListener("change", () => {
    void changeLanguage(page, languages[select.selectedIndex]);
  });
  for (const tab of tabs) {
    tab.button.addEventListener("click", () => {
      page.autoplay?.cancel();
      selectMode(page, tab.mode);
    });
  }
  listenForFocus(page);
  listenForResize(page, app);
  new ResizeObserver((entries) => {
    const nextWidth = entries[0].contentRect.width;
    if (nextWidth === page.width) return;
    page.width = nextWidth;
    page.layout = getLayout(page.paragraph, nextWidth);
    render(page, "instant");
  }).observe(stage);
  play(page, 0);
};

const app = document.getElementById("app");
if (app !== null) void start(app);
