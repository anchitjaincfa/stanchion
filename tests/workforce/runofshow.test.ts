/**
 * The run of show is a schedule with evidence attached, not a production
 * manager. An unrecorded actual is unavailable, never zero drift.
 */
import { describe, expect, it } from "vitest";
import { RUN_OF_SHOW } from "../../src/features/workforce/fixture";
import type { RunOfShowItem } from "../../src/features/workforce/model";
import {
  findRunOfShowIssues,
  sortRunOfShow,
  summariseRunOfShow,
  varianceMinutes,
} from "../../src/features/workforce/runofshow-model";

function item(id: string): RunOfShowItem {
  const found = RUN_OF_SHOW.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error("no run-of-show item " + id);
  return found;
}

describe("variance", () => {
  it("is unavailable, not zero, when nobody recorded an actual", () => {
    const metric = varianceMinutes(item("ros-12"));
    expect(metric.kind).toBe("unavailable");
    if (metric.kind !== "unavailable") return;
    expect(metric.reason).toBe("not_measured");
  });

  it("is DERIVED with a formula when an actual was recorded", () => {
    const metric = varianceMinutes(item("ros-09"));
    expect(metric.kind).toBe("measured");
    if (metric.kind !== "measured") return;
    expect(metric.value).toBe(7);
    expect(metric.provenance).toBe("DERIVED");
    expect(metric.formula ?? "").toContain("plannedAt");
    expect(metric.caveat ?? "").toContain("human observation");
  });

  it("signs early departures negative", () => {
    const early: RunOfShowItem = {
      ...item("ros-09"),
      plannedAt: "2026-09-19T10:00-07:00",
      actualAt: "2026-09-19T09:52-07:00",
    };
    const metric = varianceMinutes(early);
    if (metric.kind !== "measured") throw new Error("expected a measured variance");
    expect(metric.value).toBe(-8);
  });
});

describe("ordering", () => {
  it("orders the sheet by planned time, not by when actuals arrived", () => {
    const ordered = sortRunOfShow(RUN_OF_SHOW);
    expect(ordered[0].id).toBe("ros-01");
    expect(ordered[ordered.length - 1].id).toBe("ros-18");
    for (let index = 1; index < ordered.length; index += 1) {
      expect(Date.parse(ordered[index].plannedAt)).toBeGreaterThanOrEqual(
        Date.parse(ordered[index - 1].plannedAt),
      );
    }
  });

  it("does not mutate the input", () => {
    const before = RUN_OF_SHOW.map((candidate) => candidate.id);
    sortRunOfShow(RUN_OF_SHOW);
    expect(RUN_OF_SHOW.map((candidate) => candidate.id)).toEqual(before);
  });
});

describe("dependencies", () => {
  it("finds nothing wrong with the published sheet", () => {
    expect(findRunOfShowIssues(RUN_OF_SHOW)).toHaveLength(0);
  });

  it("flags an item scheduled before what it depends on can finish", () => {
    const broken: readonly RunOfShowItem[] = [
      item("ros-01"),
      { ...item("ros-02"), plannedAt: "2026-09-19T05:45-07:00" },
    ];
    const issues = findRunOfShowIssues(broken);
    expect(issues).toHaveLength(1);
    expect(issues[0].itemId).toBe("ros-02");
  });

  it("flags a dependency on an item that is not on the sheet", () => {
    const dangling: readonly RunOfShowItem[] = [{ ...item("ros-01"), dependsOn: ["ros-99"] }];
    const issues = findRunOfShowIssues(dangling);
    expect(issues).toHaveLength(1);
    expect(issues[0].detail).toContain("unknown item");
  });
});

describe("summary", () => {
  it("counts what was recorded and reports the worst drift", () => {
    const summary = summariseRunOfShow(RUN_OF_SHOW);
    expect(summary.total).toBe(18);
    expect(summary.recorded.kind).toBe("measured");
    if (summary.recorded.kind !== "measured") return;
    expect(summary.recorded.value).toBe(11);
    expect(summary.recorded.provenance).toBe("OBSERVED");
    expect(summary.worstLateMinutes.kind).toBe("measured");
    if (summary.worstLateMinutes.kind !== "measured") return;
    expect(summary.worstLateMinutes.value).toBe(25);
  });

  it("reports drift as unavailable when nothing has been recorded", () => {
    const untouched = RUN_OF_SHOW.map((candidate) => ({
      ...candidate,
      actualAt: null,
      actualRecordedBy: null,
      actualRecordedAtSeq: null,
    }));
    const summary = summariseRunOfShow(untouched);
    expect(summary.worstLateMinutes.kind).toBe("unavailable");
    if (summary.recorded.kind !== "measured") return;
    expect(summary.recorded.value).toBe(0);
  });
});
