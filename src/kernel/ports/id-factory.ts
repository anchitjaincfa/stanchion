/**
 * The only permitted source of identity.
 *
 * Math.random() and crypto UUIDs are forbidden in feature and server code for
 * the same reason as Date.now(): replay must reproduce identical ids.
 */
export interface IdFactory {
  next(prefix?: string): string;
}

export const randomIdFactory: IdFactory = {
  next: (prefix = "id") => prefix + "_" + crypto.randomUUID(),
};

/** Deterministic, monotonic ids for fixtures and tests. */
export function sequentialIdFactory(seed = 0): IdFactory {
  let n = seed;
  return {
    next(prefix = "id") {
      n += 1;
      return prefix + "_" + String(n).padStart(6, "0");
    },
  };
}
