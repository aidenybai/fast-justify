import type { Options } from "fast-justify";

export interface Language {
  id: string;
  name: string;
  direction: "ltr" | "rtl";
  family: string;
  text: string;
  options: Partial<Options>;
}

const GARAMOND = '"EB Garamond Variable"';

// Chromium applies no letter-spacing to Arabic letters.
const ARABIC_SCRIPT = { letterSpacing: 0 } satisfies Partial<Options>;
// Chromium letter-spaces each base letter with its marks, not each Intl.Segmenter grapheme.
const CLUSTER_SPACED = { letterSpacing: 0 } satisfies Partial<Options>;

export const LINKS = new Map([
  ["GitHub", "https://github.com/aidenybai/fast-justify"],
  ["npm", "https://www.npmjs.com/package/fast-justify"],
]);

export const languages: Language[] = [
  {
    id: "en",
    name: "English",
    direction: "ltr",
    family: GARAMOND,
    text: "fast-justify is a paragraph justification engine for the web. A browser fills one line at a time. fast-justify chooses every line break in the paragraph together, with the Knuth and Plass algorithm from TeX. It runs fast enough to set this paragraph again on every resize. Read the source on GitHub, or install it from npm.",
    options: {},
  },
  {
    id: "es",
    name: "Español",
    direction: "ltr",
    family: GARAMOND,
    text: "fast-justify es un motor de justificación de párrafos para la web. Un navegador llena una línea tras otra. fast-justify elige todos los saltos de línea del párrafo a la vez, con el algoritmo de Knuth y Plass de TeX. Es tan rápido que vuelve a componer este párrafo cada vez que cambia el tamaño de la ventana. Lee el código en GitHub o instálalo desde npm.",
    options: {},
  },
  {
    id: "fr",
    name: "Français",
    direction: "ltr",
    family: GARAMOND,
    text: "fast-justify est un moteur de justification de paragraphes pour le web. Un navigateur remplit les lignes une par une. fast-justify choisit ensemble toutes les coupures de ligne du paragraphe, avec la méthode de Knuth et Plass issue de TeX. Il est assez rapide pour recomposer ce paragraphe à chaque redimensionnement de la fenêtre. Lisez le code sur GitHub ou installez-le depuis npm.",
    options: {},
  },
  {
    id: "de",
    name: "Deutsch",
    direction: "ltr",
    family: GARAMOND,
    text: "fast-justify setzt Absätze für das Web im Blocksatz. Ein Browser füllt eine Zeile nach der anderen. fast-justify wählt alle Zeilenumbrüche des Absatzes gemeinsam, mit dem Algorithmus von Knuth und Plass aus TeX. Es ist schnell genug, um diesen Absatz bei jeder Größenänderung des Fensters neu zu setzen. Den Quellcode gibt es auf GitHub, das Paket auf npm.",
    options: {},
  },
  {
    id: "ru",
    name: "Русский",
    direction: "ltr",
    family: GARAMOND,
    text: "fast-justify выравнивает абзацы по ширине в вебе. Браузер заполняет строки по одной. fast-justify выбирает все разрывы строк в абзаце сразу, по алгоритму Кнута и Пласса из TeX. Он достаточно быстр, чтобы заново набирать этот абзац при каждом изменении размера окна. Исходный код лежит на GitHub, пакет можно установить из npm.",
    options: {},
  },
  {
    id: "ar",
    name: "العربية",
    direction: "rtl",
    family: `${GARAMOND}, "Noto Naskh Arabic"`,
    text: "fast-justify محرك لضبط الفقرات على الويب. يملأ المتصفح سطرًا بعد سطر. أما fast-justify فيختار كل فواصل الأسطر في الفقرة معًا، بخوارزمية كنوث وبلاس من TeX. وهو سريع بما يكفي لإعادة ضبط هذه الفقرة مع كل تغيير لحجم النافذة. اقرأ الشيفرة على GitHub أو ثبّته من npm.",
    options: ARABIC_SCRIPT,
  },
  {
    id: "hi",
    name: "हिन्दी",
    direction: "ltr",
    family: `${GARAMOND}, "Noto Serif Devanagari"`,
    text: "fast-justify वेब के लिए अनुच्छेदों को दोनों ओर से बराबर करने वाला इंजन है। ब्राउज़र एक बार में एक पंक्ति भरता है। fast-justify अनुच्छेद के सभी पंक्ति विराम एक साथ चुनता है, TeX के नूथ और प्लास एल्गोरिदम से। यह इतना तेज़ है कि खिड़की का आकार बदलने पर हर बार इस अनुच्छेद को फिर से व्यवस्थित कर देता है। कोड GitHub पर है, और पैकेज npm पर।",
    options: CLUSTER_SPACED,
  },
  {
    id: "ko",
    name: "한국어",
    direction: "ltr",
    family: `${GARAMOND}, "Nanum Myeongjo"`,
    text: "fast-justify는 웹을 위한 문단 양쪽 정렬 엔진입니다. 브라우저는 한 줄씩 채웁니다. fast-justify는 TeX의 크누스와 플래스 알고리즘으로 문단의 모든 줄바꿈을 한꺼번에 고릅니다. 창 크기가 바뀔 때마다 이 문단을 다시 조판할 만큼 빠릅니다. 코드는 GitHub에, 패키지는 npm에 있습니다.",
    options: {},
  },
];
