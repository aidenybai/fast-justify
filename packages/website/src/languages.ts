import type { Options, Run } from "fast-justify";

interface Link {
  kind: "link";
  text: string;
  href: string;
}

interface Code {
  kind: "code";
  text: string;
}

interface Slot {
  kind: "language" | "milliseconds";
}

export type Segment = Link | Code | Slot;

type Part = string | Segment;

export interface Language {
  id: string;
  name: string;
  nameInText: string;
  direction: "ltr" | "rtl";
  family: string;
  text: Part[];
  options: Partial<Options>;
}

const GARAMOND = '"EB Garamond Variable"';

// Firefox letter-spaces digits between Arabic words, which Chromium leaves unspaced.
const ARABIC_SCRIPT = { letterSpacing: 0 } satisfies Partial<Options>;
// Chromium letter-spaces each base letter with its marks, not each Intl.Segmenter grapheme.
const CLUSTER_SPACED = { letterSpacing: 0 } satisfies Partial<Options>;

const LANGUAGE: Segment = { kind: "language" };
const MILLISECONDS: Segment = { kind: "milliseconds" };
const COMMAND: Segment = { kind: "code", text: "npm i fast-justify" };
const GITHUB: Segment = {
  kind: "link",
  text: "GitHub",
  href: "https://github.com/aidenybai/fast-justify",
};
const NPM: Segment = {
  kind: "link",
  text: "npm",
  href: "https://www.npmjs.com/package/fast-justify",
};

const getParts = (strings: TemplateStringsArray, ...segments: Segment[]) =>
  strings.flatMap((text, index): Part[] =>
    index < segments.length ? [text, segments[index]] : [text],
  );

export const languages: Language[] = [
  {
    id: "en",
    name: "English",
    nameInText: "English",
    direction: "ltr",
    family: GARAMOND,
    text: getParts`fast-justify is a paragraph justification engine for the web. It set this ${LANGUAGE} paragraph in ${MILLISECONDS} ms and sets it again on every resize. The source is on ${GITHUB} and the package is on ${NPM}. Install it with ${COMMAND}.`,
    options: {},
  },
  {
    id: "es",
    name: "Español",
    nameInText: "español",
    direction: "ltr",
    family: GARAMOND,
    text: getParts`fast-justify es un motor de justificación de párrafos para la web. Compuso este párrafo en ${LANGUAGE} en ${MILLISECONDS} ms y lo vuelve a componer cada vez que cambia el tamaño de la ventana. El código está en ${GITHUB} y el paquete en ${NPM}. Instálalo con ${COMMAND}.`,
    options: {},
  },
  {
    id: "fr",
    name: "Français",
    nameInText: "français",
    direction: "ltr",
    family: GARAMOND,
    text: getParts`fast-justify est un moteur de justification de paragraphes pour le web. Il a composé ce paragraphe en ${LANGUAGE} en ${MILLISECONDS} ms et le recompose à chaque redimensionnement de la fenêtre. Le code est sur ${GITHUB} et le paquet sur ${NPM}. Installez-le avec ${COMMAND}.`,
    options: {},
  },
  {
    id: "de",
    name: "Deutsch",
    nameInText: "deutschen",
    direction: "ltr",
    family: GARAMOND,
    text: getParts`fast-justify setzt Absätze für das Web im Blocksatz. Es hat diesen ${LANGUAGE} Absatz in ${MILLISECONDS} ms gesetzt und setzt ihn bei jeder Größenänderung des Fensters neu. Den Quellcode gibt es auf ${GITHUB}, das Paket auf ${NPM}. Installiere es mit ${COMMAND}.`,
    options: {},
  },
  {
    id: "ru",
    name: "Русский",
    nameInText: "русский",
    direction: "ltr",
    family: GARAMOND,
    text: getParts`fast-justify выравнивает абзацы по ширине в вебе. Он набрал этот ${LANGUAGE} абзац за ${MILLISECONDS} мс и набирает его заново при каждом изменении размера окна. Исходный код лежит на ${GITHUB}, пакет на ${NPM}. Установите его командой ${COMMAND}.`,
    options: {},
  },
  {
    id: "ar",
    name: "العربية",
    nameInText: "العربية",
    direction: "rtl",
    family: `${GARAMOND}, "Noto Naskh Arabic"`,
    text: getParts`fast-justify محرك لضبط الفقرات على الويب. ضبط هذه الفقرة ${LANGUAGE} في ${MILLISECONDS} مللي ثانية، ويعيد ضبطها مع كل تغيير لحجم النافذة. الشيفرة على ${GITHUB} والحزمة على ${NPM}. ثبّته بالأمر ${COMMAND}.`,
    options: ARABIC_SCRIPT,
  },
  {
    id: "hi",
    name: "हिन्दी",
    nameInText: "हिन्दी",
    direction: "ltr",
    family: `${GARAMOND}, "Noto Serif Devanagari"`,
    text: getParts`fast-justify वेब के लिए अनुच्छेदों को दोनों ओर से बराबर करने वाला इंजन है। इसने इस ${LANGUAGE} अनुच्छेद को ${MILLISECONDS} मिलीसेकंड में व्यवस्थित किया, और खिड़की का आकार बदलने पर हर बार इसे फिर से व्यवस्थित करता है। कोड ${GITHUB} पर है, और पैकेज ${NPM} पर। इसे ${COMMAND} से इंस्टॉल करें।`,
    options: CLUSTER_SPACED,
  },
  {
    id: "ko",
    name: "한국어",
    nameInText: "한국어",
    direction: "ltr",
    family: `${GARAMOND}, "Nanum Myeongjo"`,
    text: getParts`fast-justify는 웹을 위한 문단 양쪽 정렬 엔진입니다. 이 ${LANGUAGE} 문단을 ${MILLISECONDS}밀리초 만에 조판했고, 창 크기가 바뀔 때마다 다시 조판합니다. 코드는 ${GITHUB}에, 패키지는 ${NPM}에 있습니다. ${COMMAND}로 설치하세요.`,
    options: {},
  },
];

export const getRuns = (language: Language, figures: string) =>
  language.text.map((part): Run<Segment> => {
    if (typeof part === "string") return { text: part };
    if (part.kind === "link" || part.kind === "code") return { text: part.text, style: part };
    return { text: part.kind === "language" ? language.nameInText : figures, style: part };
  });

export const getText = (runs: readonly Run<Segment>[]) => runs.map((run) => run.text).join("");

export const getWordRuns = (runs: readonly Run<Segment>[], words: readonly string[]) => {
  const text = getText(runs);
  let wordEnd = 0;
  return words.map((word) => {
    const wordStart = text.indexOf(word, wordEnd);
    wordEnd = wordStart + word.length;
    const wordRuns: Run<Segment>[] = [];
    let runStart = 0;
    for (const run of runs) {
      const start = Math.max(wordStart, runStart);
      const end = Math.min(wordEnd, runStart + run.text.length);
      if (start < end) wordRuns.push({ text: text.slice(start, end), style: run.style });
      runStart += run.text.length;
    }
    return wordRuns;
  });
};
