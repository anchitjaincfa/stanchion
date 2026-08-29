/**
 * Formatting helpers.
 *
 * Everything here is locale-independent on purpose. A server-rendered figure
 * formatted through the host locale and re-rendered in the browser through a
 * different one is a hydration mismatch, and on this product it would also be a
 * changed number.
 */
export function groupDigits(value: number): string {
  const rounded = Math.round(value);
  const negative = rounded < 0;
  const digits = String(Math.abs(rounded));
  let out = "";
  for (let index = 0; index < digits.length; index += 1) {
    if (index > 0 && (digits.length - index) % 3 === 0) out += ",";
    out += digits.charAt(index);
  }
  return (negative ? "-" : "") + out;
}

export function money(value: number): string {
  return "$" + groupDigits(value);
}

export function moneyRange(low: number, high: number): string {
  return money(low) + " - " + money(high);
}

export function countRange(low: number, high: number): string {
  return String(low) + " - " + String(high);
}

export function ratioLabel(perAttendees: number): string {
  return "1:" + String(perAttendees);
}

export function signedMinutes(value: number): string {
  if (value === 0) return "on time";
  const suffix = value === 1 || value === -1 ? " min" : " min";
  return (value > 0 ? "+" : "") + String(value) + suffix;
}

export function hoursLabel(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(rounded) + " h";
}

export function titleCase(value: string): string {
  return value
    .split("_")
    .map((part) => (part.length === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ");
}
