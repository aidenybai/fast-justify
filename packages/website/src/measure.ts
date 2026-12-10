import { addHyphenation, prepare, type Prepared } from "fast-justify";

export interface Paragraph {
  prepared: Prepared;
  hyphenated: Prepared | undefined;
}

const measureTexts = (host: HTMLElement, texts: string[]) => {
  const uniqueTexts = [...new Set(texts)];
  const spans = uniqueTexts.map((text) => {
    const span = document.createElement("span");
    span.textContent = text;
    return span;
  });
  host.replaceChildren(...spans);
  const widthsByText = new Map(
    uniqueTexts.map((text, index) => [text, spans[index].getBoundingClientRect().width]),
  );
  host.replaceChildren();
  return widthsByText;
};

/** Prepares a paragraph with one batched DOM measurement of every piece the engine asks for. */
export const prepareParagraph = (
  host: HTMLElement,
  text: string,
  hyphenate?: (word: string) => readonly string[],
): Paragraph => {
  const requestedTexts: string[] = [];
  const recordText = (piece: string) => {
    requestedTexts.push(piece);
    return 1;
  };
  const recorded = prepare(text, recordText);
  if (hyphenate !== undefined) addHyphenation(recorded, hyphenate, recordText);
  const widthsByText = measureTexts(host, requestedTexts);
  const measure = (piece: string) => widthsByText.get(piece) ?? 0;
  const prepared = prepare(text, measure);
  return {
    prepared,
    hyphenated: hyphenate === undefined ? undefined : addHyphenation(prepared, hyphenate, measure),
  };
};
