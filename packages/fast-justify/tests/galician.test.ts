import { expect, it } from "vite-plus/test";
import { InvalidInputError } from "../src/errors";
import { createHyphenator, hyphenate } from "../src/galician";

it("hyphenates Galician like TeX's patterns", () => {
  expect(hyphenate("información")).toEqual(["in", "for", "ma", "ción"]);
  expect(hyphenate("desenvolvemento")).toEqual(["desen", "vol", "ve", "men", "to"]);
  expect(hyphenate("caballeiro")).toEqual(["ca", "ba", "llei", "ro"]);
  expect(hyphenate("construción")).toEqual(["cons", "tru", "ción"]);
  expect(hyphenate("subliñar")).toEqual(["sub", "li", "ñar"]);
  expect(hyphenate("saúde")).toEqual(["saú", "de"]);
  expect(hyphenate("Galicia")).toEqual(["Ga", "li", "cia"]);
});

it("keeps letters the patterns never mention inside the word", () => {
  expect(hyphenate("lingüística")).toEqual(["lingüís", "ti", "ca"]);
  expect(hyphenate("pingüín")).toEqual(["pingüín"]);
});

it("keeps punctuation on the edge fragments and applies custom limits", () => {
  expect(hyphenate("«caballeiro»,")).toEqual(["«ca", "ba", "llei", "ro»,"]);
  expect(createHyphenator({ minRight: 3 })("caballeiro")).toEqual(["ca", "ba", "lleiro"]);
  expect(() => createHyphenator({ minLeft: 1.5 })).toThrow(InvalidInputError);
  // @ts-expect-error -- null is not a limit
  expect(() => createHyphenator({ minRight: null })).toThrow(InvalidInputError);
});
