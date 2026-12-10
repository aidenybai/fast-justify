import { expect, it } from "vite-plus/test";
import { InvalidInputError } from "../src/errors";
import { createHyphenator, hyphenate } from "../src/spanish";

it("hyphenates Spanish like TeX's patterns", () => {
  expect(hyphenate("información")).toEqual(["in", "for", "ma", "ción"]);
  expect(hyphenate("ferrocarril")).toEqual(["fe", "rro", "ca", "rril"]);
  expect(hyphenate("desarrollo")).toEqual(["de", "sa", "rro", "llo"]);
  expect(hyphenate("transatlántico")).toEqual(["trans", "atlán", "ti", "co"]);
  expect(hyphenate("construcción")).toEqual(["cons", "truc", "ción"]);
  expect(hyphenate("caída")).toEqual(["caí", "da"]);
  expect(hyphenate("Ñandú")).toEqual(["Ñan", "dú"]);
});

it("keeps letters the patterns never mention inside the word", () => {
  expect(hyphenate("pingüino")).toEqual(["pin", "güino"]);
  expect(hyphenate("cigüeña")).toEqual(["ci", "güe", "ña"]);
  expect(hyphenate("vergüenza")).toEqual(["ver", "güen", "za"]);
});

it("keeps Spanish punctuation on the edge fragments and leaves acronyms whole", () => {
  expect(hyphenate("¿Información?")).toEqual(["¿In", "for", "ma", "ción?"]);
  expect(hyphenate("¡Atención!")).toEqual(["¡Aten", "ción!"]);
  expect(hyphenate("«ferrocarril»,")).toEqual(["«fe", "rro", "ca", "rril»,"]);
  for (const word of ["UNESCO", "McDonald", "sol", "2024"]) expect(hyphenate(word)).toEqual([word]);
});

it("applies custom limits and rejects invalid ones", () => {
  expect(createHyphenator({ minLeft: 3 })("información")).toEqual(["infor", "ma", "ción"]);
  expect(createHyphenator({ minWordLength: 12 })("información")).toEqual(["información"]);
  expect(() => createHyphenator({ minRight: 0 })).toThrow(InvalidInputError);
  // @ts-expect-error -- null is not a limit
  expect(() => createHyphenator({ minWordLength: null })).toThrow(InvalidInputError);
});
