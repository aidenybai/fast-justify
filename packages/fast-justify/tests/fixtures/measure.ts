export const measure = (text: string) =>
  [...text].reduce((width, character) => width + (character === " " ? 4 : 8), 0);

export const createRandom = (seed: number) => {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
};
