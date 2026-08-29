/**
 * Metric constructors, local to the promise engine.
 *
 * These mirror `measured()` / `unavailable()` in `@/kernel/ports/provenance`.
 * They are re-declared here so that nothing in this module needs a RUNTIME
 * import through the `@/*` path alias: the alias is a `tsconfig.json` `paths`
 * entry, and the repository has no vitest/vite config that mirrors it, so a
 * value import through `@/...` resolves under `tsc --noEmit` and fails under
 * the test runner. TYPE imports through the alias are safe because they are
 * erased before the module is ever resolved, so the frozen `Metric<T>` shape
 * is still the single source of truth for every number this module surfaces.
 */
import type { Measured, Metric, ProvenanceTag, Unavailable } from "@/kernel/ports/provenance";

export type { Metric, Measured, Unavailable, ProvenanceTag };

export interface MetricExtras {
  readonly formula?: string;
  readonly inputSeqs?: readonly number[];
  readonly observationAgeSec?: number;
  readonly source?: string;
  readonly caveat?: string;
}

export function metric<T>(
  value: T,
  provenance: ProvenanceTag,
  extra: MetricExtras = {},
): Measured<T> {
  return {
    kind: "measured",
    value,
    provenance,
    formula: extra.formula,
    inputSeqs: extra.inputSeqs,
    observationAgeSec: extra.observationAgeSec,
    source: extra.source,
    caveat: extra.caveat,
  };
}

/** A DERIVED value must always carry its formula and the sequences it came from. */
export function derived<T>(
  value: T,
  formula: string,
  inputSeqs: readonly number[],
  extra: MetricExtras = {},
): Measured<T> {
  return metric(value, "DERIVED", {
    formula,
    inputSeqs,
    observationAgeSec: extra.observationAgeSec,
    source: extra.source,
    caveat: extra.caveat,
  });
}

/**
 * Genuinely absent. Never substitute zero: "0 minutes of remaining throughput"
 * and "we cannot compute remaining throughput" are different claims.
 */
export function absent(reason: Unavailable["reason"], note?: string): Unavailable {
  return { kind: "unavailable", reason, note };
}
