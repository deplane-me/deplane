// A seeded random source, so a flight's plan is the same every time it's made
// from the same seed (MOCK_SEED) and the same flight.

/** A 32-bit hash of a string (FNV-1a). */
export function hash(text: string): number {
  let h = 0x81_1c_9d_c5;
  for (const character of text) {
    h ^= character.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01_00_01_93);
  }
  return h >>> 0;
}

export interface Rng {
  /** In [0, 1). */
  next(): number;
  /** A whole number in [min, max]. */
  int(min: number, max: number): number;
  /** One of the choices, each as likely as its weight. */
  pick<T>(choices: readonly (readonly [T, number])[]): T;
}

/** mulberry32, seeded from a string. */
export function rngFrom(seed: string): Rng {
  let state = hash(seed);
  const next = (): number => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (choices) => {
      const total = choices.reduce((sum, [, weight]) => sum + weight, 0);
      let roll = next() * total;
      for (const [value, weight] of choices) {
        roll -= weight;
        if (roll < 0) {
          return value;
        }
      }
      const last = choices.at(-1);
      if (last === undefined) {
        throw new Error('pick from no choices');
      }
      return last[0];
    },
  };
}
