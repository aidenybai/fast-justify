import "@fontsource-variable/eb-garamond";
import { createHyphenator } from "fast-justify/english";
import { compileStatic } from "fast-justify/static";
import { demos, type Demo } from "./demos";
import { prepareParagraph } from "./measure";
import { renderLines } from "./render";
import "./style.css";

interface Page {
  host: HTMLElement;
  lineHeight: number;
  hyphenate: (word: string) => readonly string[];
}

interface MountedDemo {
  section: HTMLElement;
  layout: () => void;
}

const NAVIGATION_STEPS = new Map([
  ["ArrowDown", 1],
  ["j", 1],
  ["ArrowUp", -1],
  ["k", -1],
]);

const createElement = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className?: string,
  text?: string,
) => {
  const element = document.createElement(tag);
  if (className !== undefined) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

const createLink = (href: string, text: string) => {
  const link = createElement("a", undefined, text);
  link.href = href;
  if (href.startsWith("http")) {
    link.target = "_blank";
    link.rel = "noreferrer";
  }
  return link;
};

const mountDemo = (demo: Demo, container: HTMLElement, page: Page): MountedDemo => {
  const section = createElement("section", demo.isHero ? "demo hero-demo" : "demo");
  section.id = demo.id;
  section.setAttribute("aria-label", demo.label);
  const heading = createElement("p", "name sans", demo.label);
  heading.append(
    " ",
    createElement("span", "source", "from "),
    createLink(demo.source.href, demo.source.title),
  );
  const columns = createElement("div", "columns");
  columns.style.setProperty("--count", String(demo.states.length));
  const stages = demo.states.map((state) => {
    const column = createElement("div", "column");
    const stage = createElement("div", "stage");
    stage.classList.toggle("narrow", demo.isNarrow === true);
    stage.classList.toggle("guides", demo.hasGuides === true);
    const prose = createElement("div", "prose");
    prose.setAttribute("role", "img");
    prose.setAttribute("aria-label", `${state}: ${demo.text}`);
    stage.append(createElement("span", "guide left"), createElement("span", "guide right"), prose);
    column.append(createElement("p", "sans state", state), stage);
    columns.append(column);
    return { stage, prose };
  });
  section.append(heading, columns);
  container.append(section);
  const paragraph = prepareParagraph(
    page.host,
    demo.text,
    demo.shouldHyphenate ? page.hyphenate : undefined,
  );
  const layout = () => {
    const frames = demo.getFrames(paragraph, stages[0].stage.getBoundingClientRect().width);
    for (const [index, stage] of stages.entries()) {
      renderLines(
        stage.prose,
        paragraph.hyphenated ?? paragraph.prepared,
        frames[index],
        page.lineHeight,
      );
    }
  };
  layout();
  return { section, layout };
};

const createMasthead = () => {
  const masthead = createElement("header", "masthead sans");
  const wordmark = createLink("/", "fast-justify");
  wordmark.className = "wordmark";
  const links = createElement("nav");
  links.append(
    createLink("https://github.com/aidenybai/fast-justify", "GitHub"),
    createLink("https://www.npmjs.com/package/fast-justify", "npm"),
  );
  masthead.append(wordmark, links);
  return masthead;
};

const createClosing = (id: string, label: string, code: string, ...notes: (Node | string)[]) => {
  const section = createElement("section", "closing");
  section.id = id;
  const content = createElement("div", "content");
  const pre = createElement("pre", "code", code);
  pre.tabIndex = 0;
  const note = createElement("p", "sans");
  note.append(...notes);
  content.append(pre, note);
  section.append(createElement("p", "name sans", label), content);
  return section;
};

const createBuildTime = (page: Page) => {
  const paragraph = prepareParagraph(page.host, demos[0].text);
  const min = 320;
  const max = 960;
  const startedAt = performance.now();
  const bands = compileStatic(paragraph.prepared, min, max, 1);
  const elapsed = performance.now() - startedAt;
  return createClosing(
    "build",
    "Build time",
    `import { compileStatic } from "fast-justify/static";

const bands = compileStatic(paragraph, ${min}, ${max});
// one break plan per range of widths, as container query CSS, with no script`,
    `The first paragraph above, ${min}-${max}\u00a0px: ${bands.length} break plans, compiled in ${elapsed.toFixed(1)} ms.`,
  );
};

const createInstall = () =>
  createClosing(
    "install",
    "Install",
    "npm install fast-justify",
    createLink("/docs.md", "Documentation"),
    ", ",
    createLink("/llms.txt", "llms.txt"),
    ". Based on ",
    createLink("https://github.com/kitlangton/justice", "Justice"),
    " by Kit Langton.",
  );

const getNearestIndex = (mountedDemos: MountedDemo[]) => {
  const middle = innerHeight / 2;
  let nearestIndex = 0;
  let nearestDistance = Infinity;
  for (const [index, mountedDemo] of mountedDemos.entries()) {
    const rect = mountedDemo.section.getBoundingClientRect();
    const distance = rect.top > middle ? rect.top - middle : Math.max(0, middle - rect.bottom);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = index;
    }
  }
  return nearestIndex;
};

const listenForNavigation = (mountedDemos: MountedDemo[]) => {
  addEventListener("keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const step = NAVIGATION_STEPS.get(event.key);
    if (step === undefined) return;
    const nextIndex = Math.min(
      mountedDemos.length - 1,
      Math.max(0, getNearestIndex(mountedDemos) + step),
    );
    mountedDemos[nextIndex].section.scrollIntoView({ block: "start" });
    event.preventDefault();
  });
};

const listenForResize = (mountedDemos: MountedDemo[]) => {
  let frame = 0;
  addEventListener("resize", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      for (const mountedDemo of mountedDemos) mountedDemo.layout();
    });
  });
};

const start = async (app: HTMLElement) => {
  const host = createElement("div", "prose measure-host");
  document.body.append(host);
  const family = getComputedStyle(host).fontFamily.split(",")[0].trim();
  await document.fonts.load(`400 20px ${family}`).catch(() => undefined);
  await document.fonts.ready;
  const page: Page = {
    host,
    lineHeight: Number.parseFloat(getComputedStyle(host).lineHeight),
    hyphenate: createHyphenator({ minWordLength: 6 }),
  };
  app.append(createMasthead());
  const mountedDemos = demos.map((demo) => mountDemo(demo, app, page));
  app.append(createBuildTime(page), createInstall());
  document.body.classList.add("ready");
  listenForNavigation(mountedDemos);
  listenForResize(mountedDemos);
};

const app = document.getElementById("app");
if (app !== null) void start(app);
