/**
 * Units and deterministic formatting.
 *
 * Every dimension in this feature is labelled at the point of display. Mixing
 * feet and metres is the single easiest way to produce a confidently wrong
 * capacity, so there is exactly one conversion constant and it lives here.
 */

/** 1 m2 = 10.7639104167 ft2, exact from the international foot (1 ft = 0.3048 m). */
export const SQ_FT_PER_SQ_M = 10.7639104167;

export const UNIT = {
  sqFt: "ft²",
  sqM: "m²",
  ft: "ft",
  people: "people",
  perSqFt: "ft²/person",
  perSqM: "persons/m²",
  perMinute: "people/min",
  minutes: "min",
  usd: "USD",
  days: "days",
  inches: "in",
} as const;

export function sqFtToSqM(areaSqFt: number): number {
  return areaSqFt / SQ_FT_PER_SQ_M;
}

/**
 * Locale-independent thousands grouping. `toLocaleString` varies with the
 * runtime's ICU data, and a projection that renders differently on two machines
 * is not a projection.
 */
export function fmtInt(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const negative = value < 0;
  const digits = String(Math.abs(Math.round(value)));
  let out = "";
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ",";
    out += digits[i];
  }
  return negative ? "-" + out : out;
}

export function fmtDecimal(value: number, places: number): string {
  if (!Number.isFinite(value)) return "—";
  const factor = Math.pow(10, places);
  const rounded = Math.round(value * factor) / factor;
  const whole = Math.trunc(Math.abs(rounded));
  const fraction = Math.round((Math.abs(rounded) - whole) * factor);
  const sign = rounded < 0 ? "-" : "";
  if (places === 0) return sign + fmtInt(whole);
  return sign + fmtInt(whole) + "." + String(fraction).padStart(places, "0");
}

export function fmtUsd(amount: number): string {
  return Number.isInteger(amount) ? "$" + fmtInt(amount) : "$" + fmtDecimal(amount, 2);
}

/**
 * ISO instant to a stable, human-readable label. Deliberately does not use
 * Date formatting APIs that depend on the host locale or time zone.
 */
export function fmtInstant(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const monthIndex = Number(match[2]) - 1;
  const month = months[monthIndex] ?? match[2];
  return match[3] + " " + month + " " + match[1] + " " + match[4] + ":" + match[5] + " UTC";
}
