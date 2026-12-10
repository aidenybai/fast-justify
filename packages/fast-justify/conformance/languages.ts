import "@fontsource/noto-color-emoji/400.css";
import "@fontsource/noto-naskh-arabic/400.css";
import "@fontsource/noto-nastaliq-urdu/400.css";
import "@fontsource/noto-sans-arabic/400.css";
import "@fontsource/noto-sans-armenian/400.css";
import "@fontsource/noto-sans-bengali/400.css";
import "@fontsource/noto-sans-devanagari/400.css";
import "@fontsource/noto-sans-ethiopic/400.css";
import "@fontsource/noto-sans-georgian/400.css";
import "@fontsource/noto-sans-hebrew/400.css";
import "@fontsource/noto-sans-jp/400.css";
import "@fontsource/noto-sans-khmer/400.css";
import "@fontsource/noto-sans-kr/400.css";
import "@fontsource/noto-sans-lao/400.css";
import "@fontsource/noto-sans-myanmar/400.css";
import "@fontsource/noto-sans-sc/400.css";
import "@fontsource/noto-sans-tamil/400.css";
import "@fontsource/noto-sans-thai/400.css";
import "@fontsource/noto-serif/400.css";
// Articles 1, 2 and 19 of the UDHR: https://github.com/unicode-org/udhr/tree/e6a1b6f8cb048fba115d6b81bab47875a4eca0d8/data/udhr
import amharic from "./udhr/am.txt?raw";
import arabic from "./udhr/ar.txt?raw";
import bengali from "./udhr/bn.txt?raw";
import chinese from "./udhr/zh.txt?raw";
import english from "./udhr/en.txt?raw";
import french from "./udhr/fr.txt?raw";
import georgian from "./udhr/ka.txt?raw";
import german from "./udhr/de.txt?raw";
import greek from "./udhr/el.txt?raw";
import hebrew from "./udhr/he.txt?raw";
import hindi from "./udhr/hi.txt?raw";
import armenian from "./udhr/hy.txt?raw";
import japanese from "./udhr/ja.txt?raw";
import khmer from "./udhr/km.txt?raw";
import korean from "./udhr/ko.txt?raw";
import lao from "./udhr/lo.txt?raw";
import burmese from "./udhr/my.txt?raw";
import persian from "./udhr/fa.txt?raw";
import polish from "./udhr/pl.txt?raw";
import russian from "./udhr/ru.txt?raw";
import tamil from "./udhr/ta.txt?raw";
import thai from "./udhr/th.txt?raw";
import turkish from "./udhr/tr.txt?raw";
import ukrainian from "./udhr/uk.txt?raw";
import urdu from "./udhr/ur.txt?raw";
import vietnamese from "./udhr/vi.txt?raw";
import type { Options } from "../src/index";

export interface Language {
  id: string;
  lang: string;
  direction: "ltr" | "rtl";
  family: string;
  text: string;
  options?: Partial<Options>;
}

// Chromium applies no letter-spacing to Arabic letters.
const ARABIC_SCRIPT = { letterSpacing: 0 } satisfies Partial<Options>;
// Chromium letter-spaces each base letter with its marks, not each Intl.Segmenter grapheme.
const CLUSTER_SPACED = { letterSpacing: 0 } satisfies Partial<Options>;

export const languages: Language[] = [
  { id: "en", lang: "en", direction: "ltr", family: "Noto Serif", text: english },
  { id: "fr", lang: "fr", direction: "ltr", family: "Noto Serif", text: french },
  { id: "de", lang: "de", direction: "ltr", family: "Noto Serif", text: german },
  { id: "pl", lang: "pl", direction: "ltr", family: "Noto Serif", text: polish },
  { id: "tr", lang: "tr", direction: "ltr", family: "Noto Serif", text: turkish },
  { id: "vi", lang: "vi", direction: "ltr", family: "Noto Serif", text: vietnamese },
  { id: "el", lang: "el", direction: "ltr", family: "Noto Serif", text: greek },
  { id: "ru", lang: "ru", direction: "ltr", family: "Noto Serif", text: russian },
  { id: "uk", lang: "uk", direction: "ltr", family: "Noto Serif", text: ukrainian },
  { id: "hy", lang: "hy", direction: "ltr", family: "Noto Sans Armenian", text: armenian },
  { id: "ka", lang: "ka", direction: "ltr", family: "Noto Sans Georgian", text: georgian },
  { id: "he", lang: "he", direction: "rtl", family: "Noto Sans Hebrew", text: hebrew },
  {
    id: "ar-naskh",
    lang: "ar",
    direction: "rtl",
    family: "Noto Naskh Arabic",
    text: arabic,
    options: ARABIC_SCRIPT,
  },
  {
    id: "ar-sans",
    lang: "ar",
    direction: "rtl",
    family: "Noto Sans Arabic",
    text: arabic,
    options: ARABIC_SCRIPT,
  },
  {
    id: "fa",
    lang: "fa",
    direction: "rtl",
    family: "Noto Naskh Arabic",
    text: persian,
    options: ARABIC_SCRIPT,
  },
  {
    id: "ur",
    lang: "ur",
    direction: "rtl",
    family: "Noto Nastaliq Urdu",
    text: urdu,
    options: ARABIC_SCRIPT,
  },
  {
    id: "hi",
    lang: "hi",
    direction: "ltr",
    family: "Noto Sans Devanagari",
    text: hindi,
    options: CLUSTER_SPACED,
  },
  {
    id: "bn",
    lang: "bn",
    direction: "ltr",
    family: "Noto Sans Bengali",
    text: bengali,
    options: CLUSTER_SPACED,
  },
  { id: "ta", lang: "ta", direction: "ltr", family: "Noto Sans Tamil", text: tamil },
  { id: "ko", lang: "ko", direction: "ltr", family: "Noto Sans KR", text: korean },
  { id: "am", lang: "am", direction: "ltr", family: "Noto Sans Ethiopic", text: amharic },
  { id: "zh", lang: "zh", direction: "ltr", family: "Noto Sans SC", text: chinese },
  { id: "ja", lang: "ja", direction: "ltr", family: "Noto Sans JP", text: japanese },
  { id: "th", lang: "th", direction: "ltr", family: "Noto Sans Thai", text: thai },
  { id: "km", lang: "km", direction: "ltr", family: "Noto Sans Khmer", text: khmer },
  { id: "lo", lang: "lo", direction: "ltr", family: "Noto Sans Lao", text: lao },
  {
    id: "my",
    lang: "my",
    direction: "ltr",
    family: "Noto Sans Myanmar",
    text: burmese,
    options: CLUSTER_SPACED,
  },
];
