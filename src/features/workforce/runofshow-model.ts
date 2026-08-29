/**
 * Run of show.
 *
 * A durable schedule with owners, dependencies and a column for what actually
 * happened. It does not drive anything, it does not chase anyone and it does not
 * claim to manage a production: it is the printed sheet the event lead carries,
 * plus the record of where the day departed from it.
 *
 * The schedule is ordered by PLANNED time, which is correct for a plan. Actuals
 * are evidence attached to a row and carry the recorded sequence they arrived
 * with; they never reorder the sheet.
 */
import type { Metric } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";
import type { RunOfShowItem, RunOfShowPhase } from "./model";
import { minutesBetween, parseInstant } from "./time";

export function sortRunOfShow(items: readonly RunOfShowItem[]): readonly RunOfShowItem[] {
  return [...items].sort((a, b) => {
    const at = parseInstant(a.plannedAt);
    const bt = parseInstant(b.plannedAt);
    if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at - bt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Signed drift in minutes: positive is late, negative is early. Unavailable
 * rather than zero when nothing was recorded, because "on time" and "nobody
 * wrote it down" are different claims.
 */
export function varianceMinutes(item: RunOfShowItem): Metric<number> {
  if (item.actualAt === null) {
    return unavailable("not_measured", "No actual time was recorded for this item.");
  }
  const delta = minutesBetween(item.plannedAt, item.actualAt);
  if (delta === null) {
    return unavailable("insufficient_data", "The recorded actual time could not be read.");
  }
  return measured(delta, "DERIVED", {
    formula: "actualAt - plannedAt, in whole minutes",
    caveat:
      "Recorded by " +
      (item.actualRecordedBy ?? "an unnamed operator") +
      ". The actual time is a human observation, not an instrument reading.",
  });
}

export interface RunOfShowIssue {
  readonly itemId: string;
  readonly detail: string;
}

/**
 * Dependency sanity. An item scheduled to start before something it depends on
 * has finished is a planning error worth surfacing before the day, not a runtime
 * condition to enforce.
 */
export function findRunOfShowIssues(items: readonly RunOfShowItem[]): readonly RunOfShowIssue[] {
  const issues: RunOfShowIssue[] = [];
  const byId = new Map(items.map((item) => [item.id, item] as const));

  for (const item of items) {
    const start = parseInstant(item.plannedAt);
    if (!Number.isFinite(start)) {
      issues.push({ itemId: item.id, detail: "Planned time could not be read." });
      continue;
    }
    for (const dependencyId of item.dependsOn) {
      const dependency = byId.get(dependencyId);
      if (dependency === undefined) {
        issues.push({ itemId: item.id, detail: "Depends on unknown item " + dependencyId + "." });
        continue;
      }
      const dependencyStart = parseInstant(dependency.plannedAt);
      if (!Number.isFinite(dependencyStart)) continue;
      const dependencyEnd = dependencyStart + dependency.durationMin * 60000;
      if (start < dependencyEnd) {
        issues.push({
          itemId: item.id,
          detail:
            "Scheduled to start before " + dependency.id + " (" + dependency.label + ") is due to finish.",
        });
      }
    }
  }
  return issues;
}

export interface RunOfShowSummary {
  readonly total: number;
  readonly recorded: Metric<number>;
  readonly worstLateMinutes: Metric<number>;
  readonly phases: readonly { readonly phase: RunOfShowPhase; readonly count: number }[];
}

export function summariseRunOfShow(items: readonly RunOfShowItem[]): RunOfShowSummary {
  const recorded = items.filter((item) => item.actualAt !== null);
  const phaseCounts = new Map<RunOfShowPhase, number>();
  for (const item of items) {
    phaseCounts.set(item.phase, (phaseCounts.get(item.phase) ?? 0) + 1);
  }

  let worstLate: number | null = null;
  for (const item of recorded) {
    const variance = varianceMinutes(item);
    if (variance.kind !== "measured") continue;
    if (worstLate === null || variance.value > worstLate) worstLate = variance.value;
  }

  return {
    total: items.length,
    recorded: measured(recorded.length, "OBSERVED", {
      source: "Actual times recorded against run-of-show items",
    }),
    worstLateMinutes:
      worstLate === null
        ? unavailable("not_measured", "No actual times have been recorded yet.")
        : measured(worstLate, "DERIVED", {
            formula: "max over recorded items of (actualAt - plannedAt)",
          }),
    phases: [...phaseCounts.entries()].map(([phase, count]) => ({ phase, count })),
  };
}
