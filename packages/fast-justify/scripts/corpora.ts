import { writeFileSync } from "node:fs";

interface Book {
  id: string;
  gutenbergId: number;
  opening: string;
}

const BOOKS: Book[] = [
  { id: "gatsby", gutenbergId: 64317, opening: "In my younger and more vulnerable years" },
  { id: "moby-dick", gutenbergId: 2701, opening: "Call me Ishmael." },
  {
    id: "pride-and-prejudice",
    gutenbergId: 1342,
    opening: "It is a truth universally acknowledged",
  },
  { id: "origin-of-species", gutenbergId: 1228, opening: "When on board H.M.S." },
  { id: "frankenstein", gutenbergId: 84, opening: "You will rejoice to hear" },
  { id: "walden", gutenbergId: 205, opening: "When I wrote the following pages" },
];
const WORD_LIMIT = 8000;
const MIN_PARAGRAPH_WORDS = 8;

const getBody = (text: string, opening: string) => {
  const end = text.search(/^\*\*\* END OF TH(?:E|IS) PROJECT GUTENBERG EBOOK/m);
  return text.slice(text.indexOf(opening), end === -1 ? undefined : end);
};

const isUppercase = (paragraph: string) =>
  (paragraph.match(/\p{Lu}/gu) ?? []).length > (paragraph.match(/\p{Ll}/gu) ?? []).length;

const getParagraphs = (text: string, opening: string) =>
  getBody(text.replace(/\r\n?/g, "\n"), opening)
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .replace(/\[Illustration[^\]]*\]/g, "")
        .replace(/_([^_]+)_/g, "$1")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(
      (paragraph) => paragraph.split(" ").length >= MIN_PARAGRAPH_WORDS && !isUppercase(paragraph),
    );

const takeWords = (paragraphs: string[]) => {
  const kept: string[] = [];
  let wordCount = 0;
  for (const paragraph of paragraphs) {
    if (wordCount >= WORD_LIMIT) break;
    kept.push(paragraph);
    wordCount += paragraph.split(" ").length;
  }
  return kept;
};

for (const book of BOOKS) {
  const url = `https://www.gutenberg.org/cache/epub/${book.gutenbergId}/pg${book.gutenbergId}.txt`;
  const paragraphs = takeWords(getParagraphs(await (await fetch(url)).text(), book.opening));
  writeFileSync(
    new URL(`../bench/corpora/${book.id}.txt`, import.meta.url),
    `${paragraphs.join("\n\n")}\n`,
  );
  console.log(`${book.id}: ${paragraphs.length} paragraphs`);
}
