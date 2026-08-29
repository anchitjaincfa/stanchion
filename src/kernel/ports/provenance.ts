/**
 * Provenance is not decoration. Research returned nine figures that could not
 * be verified against a primary source; tagging is what stops one of them being
 * rendered as if it were law.
 *
 * Every number the product displays travels with one of these tags, and where
 * it was computed, with the formula and the event sequences it was derived from.
 */
export type ProvenanceTag =
  | "STATUTE"
  | "STANDARD"
  | "INDUSTRY-PRACTICE"
  | "PROPOSED"
  | "UNVERIFIED"
  | "ESTIMATE"
  | "OBSERVED"
  | "DERIVED";

export const PROVENANCE_MEANING: Record<ProvenanceTag, string> = {
  STATUTE: "Binding law, verified to a primary source.",
  STANDARD: "Recognised professional or consensus standard.",
  "INDUSTRY-PRACTICE": "Common practice or vendor guidance. Not law.",
  PROPOSED: "Proposed but not in force. Not binding.",
  UNVERIFIED: "Could not be verified. Shown only as a prompt to confirm.",
  ESTIMATE: "Modelled or assumed, with its inputs shown.",
  OBSERVED: "Directly recorded by the system.",
  DERIVED: "Computed from other values, with formula and inputs shown.",
};

/**
 * A value that is genuinely absent. The report must render this rather than
 * substituting zero: "0 minutes average wait" and "we did not measure the wait"
 * are different claims, and only one of them is true.
 */
export type Unavailable = {
  readonly kind: "unavailable";
  readonly reason: "not_measured" | "insufficient_data" | "not_applicable";
  readonly note?: string;
};

export type Measured<T> = {
  readonly kind: "measured";
  readonly value: T;
  readonly provenance: ProvenanceTag;
  /** Present when provenance is DERIVED. */
  readonly formula?: string;
  /** Recorded event sequences this value was computed from. */
  readonly inputSeqs?: readonly number[];
  /** How old the underlying observation is, in seconds. */
  readonly observationAgeSec?: number;
  readonly source?: string;
  readonly caveat?: string;
};

export type Metric<T> = Measured<T> | Unavailable;

export const unavailable = (
  reason: Unavailable["reason"],
  note?: string,
): Unavailable => ({ kind: "unavailable", reason, note });

export const measured = <T,>(
  value: T,
  provenance: ProvenanceTag,
  extra: Omit<Measured<T>, "kind" | "value" | "provenance"> = {},
): Measured<T> => ({ kind: "measured", value, provenance, ...extra });

export const isMeasured = <T,>(m: Metric<T>): m is Measured<T> => m.kind === "measured";
