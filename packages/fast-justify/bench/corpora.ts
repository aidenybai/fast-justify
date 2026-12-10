import blog from "./corpora/blog.txt?raw";
import frankenstein from "./corpora/frankenstein.txt?raw";
import gatsby from "./corpora/gatsby.txt?raw";
import mobyDick from "./corpora/moby-dick.txt?raw";
import originOfSpecies from "./corpora/origin-of-species.txt?raw";
import prideAndPrejudice from "./corpora/pride-and-prejudice.txt?raw";
import walden from "./corpora/walden.txt?raw";

export interface Corpus {
  id: string;
  paragraphs: string[];
}

const FONT_SIZE = 20;
const DEFAULT_ADVANCE = 500;
const ADVANCES = new Map(
  Object.entries({
    " ": 250,
    "!": 333,
    '"': 408,
    "&": 778,
    "'": 180,
    "(": 333,
    ")": 333,
    ",": 250,
    "-": 333,
    ".": 250,
    "/": 278,
    ":": 278,
    ";": 278,
    "?": 444,
    A: 722,
    B: 667,
    C: 667,
    D: 722,
    E: 611,
    F: 556,
    G: 722,
    H: 722,
    I: 333,
    J: 389,
    K: 722,
    L: 611,
    M: 889,
    N: 722,
    O: 722,
    P: 556,
    Q: 722,
    R: 667,
    S: 556,
    T: 611,
    U: 722,
    V: 722,
    W: 944,
    X: 722,
    Y: 722,
    Z: 611,
    a: 444,
    c: 444,
    e: 444,
    f: 333,
    i: 278,
    j: 278,
    l: 278,
    m: 778,
    r: 333,
    s: 389,
    t: 278,
    w: 722,
    z: 444,
    "—": 1000,
    "‘": 333,
    "’": 333,
    "“": 444,
    "”": 444,
  }),
);

/** Widths of a 20px serif with Times-like advances, the same in Node and every browser. */
export const measure = (text: string) => {
  let width = 0;
  for (const character of text) width += ADVANCES.get(character) ?? DEFAULT_ADVANCE;
  return (width * FONT_SIZE) / 1000;
};

const getParagraphs = (text: string) => text.trim().split("\n\n");

export const corpora: Corpus[] = [
  { id: "blog", paragraphs: getParagraphs(blog) },
  { id: "frankenstein", paragraphs: getParagraphs(frankenstein) },
  { id: "gatsby", paragraphs: getParagraphs(gatsby) },
  { id: "moby-dick", paragraphs: getParagraphs(mobyDick) },
  { id: "origin-of-species", paragraphs: getParagraphs(originOfSpecies) },
  { id: "pride-and-prejudice", paragraphs: getParagraphs(prideAndPrejudice) },
  { id: "walden", paragraphs: getParagraphs(walden) },
];
