import "@fontsource-variable/eb-garamond";
import "@fontsource/caveat/400.css";
import "@fontsource/inter/400.css";
import "@fontsource/nanum-myeongjo/400.css";
import "@fontsource/noto-naskh-arabic/400.css";
import "@fontsource/noto-serif-devanagari/400.css";
import { breakLines, prepare, type Prepared } from "fast-justify";
import { languages, type Language } from "./languages";
import { getFrames, type Frames, type Mode } from "./layout";
import { getMeasure } from "./measure";
import {
  appendWord,
  createElement,
  createLayer,
  fadeOut,
  setWords,
  showFrame,
  slideFrom,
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
  prepared: Prepared;
  layer: Layer;
  lineHeight: number;
  prepareMilliseconds: number;
}

interface Layout {
  frames: Frames;
  milliseconds: number;
}

interface Page {
  stage: HTMLElement;
  text: HTMLElement;
  install: HTMLElement;
  meter: HTMLElement;
  tabs: TabView[];
  mode: Mode;
  language: Language;
  paragraph: Paragraph;
  layout: Layout;
  width: number;
  height: number;
  autoplay: Animation | undefined;
}

const TABS = [
  { mode: "ragged", label: "normal", note: "ragged edge" },
  { mode: "justified", label: "text-align: justify", note: "gaps too wide" },
  { mode: "fitted", label: "fast-justify", note: "even gaps" },
] satisfies Tab[];

const DWELL_MILLISECONDS = 2600;
const WARM_UP_RUNS = 8;
const SAMPLE_MILLISECONDS = 2;

// Chromium coarsens performance.now() to 100 µs without cross-origin isolation.
const getTimed = <Value>(run: () => Value) => {
  let value = run();
  for (let warmUp = 1; warmUp < WARM_UP_RUNS; warmUp++) value = run();
  let runs = 0;
  const startedAt = performance.now();
  while (performance.now() - startedAt < SAMPLE_MILLISECONDS) {
    value = run();
    runs++;
  }
  return { value, milliseconds: (performance.now() - startedAt) / runs };
};

const loadFont = (language: Language) =>
  document.fonts.load(`1em ${language.family}`, language.text);

const createParagraph = (stage: HTMLElement, language: Language): Paragraph => {
  const layer = createLayer(stage, language);
  const measure = getMeasure(layer.element, language.text);
  const lineHeight = Number.parseFloat(getComputedStyle(layer.element).lineHeight);
  const timed = getTimed(() => prepare(language.text, measure));
  setWords(layer, timed.value.words);
  return {
    language,
    prepared: timed.value,
    layer,
    lineHeight,
    prepareMilliseconds: timed.milliseconds,
  };
};

const getLayout = (paragraph: Paragraph, width: number): Layout => {
  const fitted = getTimed(
    () => breakLines(paragraph.prepared, width, paragraph.language.options).lines,
  );
  return {
    frames: getFrames(
      paragraph.prepared,
      fitted.value,
      width,
      paragraph.lineHeight,
      paragraph.language.direction === "rtl",
    ),
    milliseconds: paragraph.prepareMilliseconds + fitted.milliseconds,
  };
};

const setText = (element: HTMLElement, language: Language) => {
  element.lang = language.id;
  element.dir = language.direction;
  element.replaceChildren();
  for (const [index, word] of language.text.split(" ").entries()) {
    if (index > 0) element.append(" ");
    appendWord(element, word, true);
  }
};

const showNotes = (page: Page) => {
  for (const tab of page.tabs) {
    const mark = page.layout.frames[tab.mode].marks.at(0);
    tab.note.classList.toggle("is-visible", tab.mode === page.mode && mark !== undefined);
    if (mark !== undefined) tab.note.style.setProperty("--note-y", `${mark.y}px`);
  }
};

const render = (page: Page, motion: Motion) => {
  const frames = page.layout.frames;
  const height = Math.max(frames.ragged.height, frames.justified.height, frames.fitted.height);
  if (motion === "enter" && page.height > 0) slideFrom(page.install, page.height - height);
  page.height = height;
  page.stage.style.height = `${height}px`;
  page.meter.textContent = `${page.layout.milliseconds.toFixed(2)} ms`;
  showNotes(page);
  showFrame(page.paragraph.layer, frames[page.mode], motion);
};

const selectMode = (page: Page, mode: Mode) => {
  if (page.mode === mode) return;
  page.mode = mode;
  page.stage.dataset.mode = mode;
  for (const tab of page.tabs) tab.button.setAttribute("aria-pressed", String(tab.mode === mode));
  showNotes(page);
  showFrame(page.paragraph.layer, page.layout.frames[mode], "morph");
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
  setText(page.text, language);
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

const createLanguagePicker = (onChange: (language: Language) => void) => {
  const picker = createElement("label", "pill language");
  const name = createElement("span", undefined, languages[0].name);
  const select = createElement("select");
  select.setAttribute("aria-label", "Language");
  for (const language of languages) {
    const option = createElement("option", undefined, language.name);
    option.lang = language.id;
    select.append(option);
  }
  select.addEventListener("change", () => {
    name.textContent = languages[select.selectedIndex].name;
    onChange(languages[select.selectedIndex]);
  });
  picker.append(name, select);
  return picker;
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

const start = async (app: HTMLElement) => {
  const language = languages[0];
  const stage = createElement("div", "stage");
  stage.dataset.mode = TABS[0].mode;
  stage.setAttribute("aria-hidden", "true");
  const text = createElement("p", "visually-hidden");
  setText(text, language);
  const tabs = createTabs(stage);
  const nav = createElement("nav", "tabs");
  nav.setAttribute("aria-label", "Alignment");
  nav.append(...tabs.map((tab) => tab.button));
  const article = createElement("article", "paragraph");
  article.append(text, stage);
  const install = createElement("p", "install");
  install.append(createElement("code", undefined, "npm i fast-justify"));
  const meter = createElement("output", "pill meter");
  meter.title = "prepare + breakLines";
  app.append(nav, article, install, meter);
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
    install,
    meter,
    tabs,
    mode: TABS[0].mode,
    language,
    paragraph,
    layout: getLayout(paragraph, width),
    width,
    height: 0,
    autoplay: undefined,
  };
  app.append(createLanguagePicker((next) => void changeLanguage(page, next)));
  render(page, "enter");
  document.body.classList.add("ready");
  for (const tab of tabs) {
    tab.button.addEventListener("click", () => {
      page.autoplay?.cancel();
      selectMode(page, tab.mode);
    });
  }
  listenForFocus(page);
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
