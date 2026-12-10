import { prepare } from "fast-justify";

export const getMeasure = (host: HTMLElement, text: string) => {
  const requested = new Set<string>();
  prepare(text, (piece) => {
    requested.add(piece);
    return 1;
  });
  const pieces = [...requested];
  const probes = pieces.map((piece) => {
    const probe = document.createElement("span");
    probe.className = "probe";
    probe.textContent = piece;
    return probe;
  });
  host.append(...probes);
  const widths = new Map(
    pieces.map((piece, index) => [piece, probes[index].getBoundingClientRect().width]),
  );
  for (const probe of probes) probe.remove();
  return (piece: string) => widths.get(piece) ?? Number.NaN;
};
