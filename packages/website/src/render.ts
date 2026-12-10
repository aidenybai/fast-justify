import type { Line, Prepared } from "fast-justify";

interface Piece {
  text: string;
  width: number;
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const countGraphemes = (text: string) => [...graphemeSegmenter.segment(text)].length;

const getPiece = (prepared: Prepared, line: Line, wordIndex: number): Piece => {
  const word = prepared.words[wordIndex];
  const pieceStart = wordIndex === line.start ? (line.startOffset ?? 0) : 0;
  const isLastWord = wordIndex === line.end - 1;
  const pieceEnd = isLastWord && line.endOffset !== undefined ? line.endOffset : word.length;
  const hasHyphen = isLastWord && line.isHyphenated;
  const fragments = prepared.hyphenation?.[wordIndex];
  if ((pieceStart === 0 && pieceEnd === word.length && !hasHyphen) || fragments === undefined) {
    return { text: word, width: prepared.widths[wordIndex + 1] - prepared.widths[wordIndex] };
  }
  const index =
    fragments.offsets.indexOf(pieceStart) * fragments.offsets.length +
    fragments.offsets.indexOf(pieceEnd);
  return {
    text: `${word.slice(pieceStart, pieceEnd)}${hasHyphen ? "-" : ""}`,
    width: hasHyphen ? fragments.hyphenWidths[index] : fragments.widths[index],
  };
};

/** Renders fitted lines as positioned word spans, placed with the engine's own measured widths. */
export const renderLines = (
  root: HTMLElement,
  prepared: Prepared,
  lines: Line[],
  lineHeight: number,
) => {
  const words = document.createDocumentFragment();
  for (const [lineIndex, line] of lines.entries()) {
    let x = -line.startHang;
    const y = lineIndex * lineHeight;
    for (let wordIndex = line.start; wordIndex < line.end; wordIndex++) {
      const piece = getPiece(prepared, line, wordIndex);
      const span = document.createElement("span");
      span.className = "word";
      span.textContent = piece.text;
      span.style.transform = `translate(${x}px, ${y}px)`;
      span.style.letterSpacing = `${line.letterSpacing}px`;
      words.append(span);
      x +=
        piece.width +
        countGraphemes(piece.text) * line.letterSpacing +
        prepared.space +
        line.wordSpacing +
        line.letterSpacing;
    }
  }
  root.replaceChildren(words);
  root.style.height = `${lines.length * lineHeight}px`;
};

/** The browser's algorithm: take words while they fit, then optionally spread the leftover across the gaps. */
export const getGreedyLines = (prepared: Prepared, width: number, isJustified: boolean) => {
  const lines: Line[] = [];
  let start = 0;
  while (start < prepared.words.length) {
    let end = start + 1;
    while (
      end < prepared.words.length &&
      prepared.widths[end + 1] - prepared.widths[start] + (end - start) * prepared.space <= width
    ) {
      end++;
    }
    const gaps = end - start - 1;
    const natural = prepared.widths[end] - prepared.widths[start] + gaps * prepared.space;
    const isLast = end === prepared.words.length;
    const wordSpacing = isJustified && !isLast && gaps > 0 ? (width - natural) / gaps : 0;
    lines.push({
      start,
      end,
      width,
      naturalWidth: natural,
      wordSpacing,
      letterSpacing: 0,
      endHang: 0,
      startHang: 0,
      residual: isLast ? 0 : width - natural - wordSpacing * gaps,
      isRelaxed: false,
      demerits: 0,
      isLast,
      isHyphenated: false,
      fitness: 1,
    });
    start = end;
  }
  return lines;
};
