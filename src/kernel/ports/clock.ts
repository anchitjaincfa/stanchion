/**
 * The only permitted source of time.
 *
 * Production code may never call Date.now() directly: the golden fixture must
 * replay to a byte-identical projection, and a stray wall-clock read makes that
 * impossible. scripts/check-ownership.mjs fails the build on direct use.
 */
export interface Clock {
  /** ISO-8601 UTC instant. */
  now(): string;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
};

/** Deterministic clock for fixtures, tests and the demo tenant. */
export function fixedClock(startIso: string, stepMs = 1000): Clock {
  let t = Date.parse(startIso);
  return {
    now() {
      const iso = new Date(t).toISOString();
      t += stepMs;
      return iso;
    },
  };
}
