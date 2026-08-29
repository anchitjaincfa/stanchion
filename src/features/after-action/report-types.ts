/**
 * The shapes a frozen report is made of.
 *
 * Everything here is plain data with no React in it, for one reason: the
 * document must be digestible. `contentDigest` runs over exactly this
 * structure, so "the report" is a value that can be compared, stored and
 * rebuilt, rather than a tree of components whose output depends on what
 * happened to be rendered.
 */
import type { Metric } from "../../kernel/ports/provenance";
import type { NumberFormat } from "./metrics";

export type ReportValue =
  | { readonly kind: "number"; readonly metric: Metric<number>; readonly format: NumberFormat }
  | { readonly kind: "text"; readonly metric: Metric<string> };

export interface ReportFigure {
  readonly id: string;
  readonly label: string;
  readonly value: ReportValue;
  /** One line under the figure, for what the number does and does not claim. */
  readonly note?: string;
}

export interface ReportTable {
  readonly id: string;
  readonly caption: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly footnote?: string;
  /** Message rendered instead of an empty table body. Never an empty cell. */
  readonly emptyMessage: string;
}

export type ReportChartId = "attendance" | "wait" | "inventory";

export interface ReportSection {
  readonly id: string;
  readonly title: string;
  readonly blurb: string;
  readonly figures: readonly ReportFigure[];
  readonly tables: readonly ReportTable[];
  readonly chart: ReportChartId | null;
  readonly notes: readonly string[];
}

/** One point on the attendance curve, sampled at a recorded sequence. */
export interface AttendancePoint {
  readonly seq: number;
  /** Null where the projection had no headcount at that sequence. Not zero. */
  readonly checkedIn: number | null;
  /** True where the value is absent rather than zero, so the chart can gap it. */
  readonly unavailable: boolean;
}

export function numberFigure(
  id: string,
  label: string,
  metric: Metric<number>,
  format: NumberFormat = {},
  note?: string,
): ReportFigure {
  return { id, label, value: { kind: "number", metric, format }, note };
}

export function textFigure(
  id: string,
  label: string,
  metric: Metric<string>,
  note?: string,
): ReportFigure {
  return { id, label, value: { kind: "text", metric }, note };
}

export function findFigure(sections: readonly ReportSection[], id: string): ReportFigure | null {
  for (const section of sections) {
    for (const figure of section.figures) {
      if (figure.id === id) return figure;
    }
  }
  return null;
}

export function figureMetric(sections: readonly ReportSection[], id: string): Metric<unknown> | null {
  const figure = findFigure(sections, id);
  return figure ? figure.value.metric : null;
}
