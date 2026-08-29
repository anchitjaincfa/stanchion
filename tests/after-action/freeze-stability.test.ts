/**
 * The single hardest requirement in this workstream: a report frozen at
 * sequence N must be byte-identical after event N+1 arrives.
 *
 * The tests below attack it from three directions - the same source read
 * twice, a source that has grown past the basis, and a source that refuses to
 * answer for anything later than the basis - because each one would catch a
 * different way of getting it wrong.
 */
import { describe, expect, it } from "vitest";
import { createFixtureSource } from "../../src/features/after-action/fixture/source";
import {
  FIXTURE_LAUNCH_ID,
  FIXTURE_REPORT_VERSIONS,
  HEAD_SEQ,
} from "../../src/features/after-action/fixture/timeline";
import { loadFrozenReport, buildFrozenReport } from "../../src/features/after-action/report-model";
import { DEMO_AUTHORED_AAR } from "../../src/features/after-action/aar-model";
import { canonicalJson } from "../../src/features/after-action/digest";
import type {
  AsOfRequest,
  FrozenReportSource,
  ReportVersionRecord,
  SnapshotEnvelope,
} from "../../src/features/after-action/projection-source";
import { figureMetric } from "../../src/features/after-action/report-types";
import { isMeasured } from "../../src/kernel/ports/provenance";
import { sampleLadder } from "../../src/features/after-action/markers";

const V1: ReportVersionRecord = { ...FIXTURE_REPORT_VERSIONS[0] };
const V2: ReportVersionRecord = { ...FIXTURE_REPORT_VERSIONS[1] };

/** Serialise a report for byte comparison, minus the read origin, which is not content. */
function bytes(report: { meta: unknown; sections: unknown; attendance: unknown; charts: unknown; aar: unknown }): string {
  return canonicalJson({
    meta: report.meta,
    sections: report.sections,
    attendance: report.attendance,
    charts: report.charts,
    aar: report.aar,
  });
}

describe("a frozen report is stable against later events", () => {
  it("produces identical bytes and an identical digest when rebuilt", async () => {
    const source = createFixtureSource();
    const first = await loadFrozenReport(source, FIXTURE_LAUNCH_ID, V1, DEMO_AUTHORED_AAR);
    const second = await loadFrozenReport(source, FIXTURE_LAUNCH_ID, V1, DEMO_AUTHORED_AAR);

    expect(bytes(second)).toBe(bytes(first));
    expect(second.contentDigest).toBe(first.contentDigest);
  });

  it("is unchanged by the 43 sequences of events recorded after its basis", async () => {
    // The fixture stream runs to HEAD_SEQ, well past the version 1 basis, and
    // includes a correction at sequence 508 that changes the check-in total.
    expect(HEAD_SEQ).toBeGreaterThan(V1.basisSeq);

    const full = createFixtureSource();
    const built = await loadFrozenReport(full, FIXTURE_LAUNCH_ID, V1, DEMO_AUTHORED_AAR);

    // A source that pretends nothing after the basis was ever recorded.
    const truncated: FrozenReportSource = {
      async asOf(request: AsOfRequest): Promise<SnapshotEnvelope> {
        if (request.seq > V1.basisSeq) {
          throw new Error("the report read past its own basis sequence");
        }
        return full.asOf(request);
      },
      reportVersions: () => full.reportVersions(FIXTURE_LAUNCH_ID),
    };
    const builtWithoutLaterEvents = await loadFrozenReport(
      truncated,
      FIXTURE_LAUNCH_ID,
      V1,
      DEMO_AUTHORED_AAR,
    );

    expect(bytes(builtWithoutLaterEvents)).toBe(bytes(built));
    expect(builtWithoutLaterEvents.contentDigest).toBe(built.contentDigest);
  });

  it("never reads a current projection, even when one is offered", async () => {
    const fixture = createFixtureSource();
    let currentReads = 0;
    // A source that exposes current-state methods and counts any use of them.
    const trap = {
      asOf: (request: AsOfRequest) => fixture.asOf(request),
      reportVersions: () => fixture.reportVersions(FIXTURE_LAUNCH_ID),
      headSeq: () => {
        currentReads += 1;
        return Promise.resolve(HEAD_SEQ);
      },
      current: () => {
        currentReads += 1;
        throw new Error("a frozen report must never read the current projection");
      },
    };

    const report = await loadFrozenReport(
      trap as unknown as FrozenReportSource,
      FIXTURE_LAUNCH_ID,
      V1,
      DEMO_AUTHORED_AAR,
    );

    expect(currentReads).toBe(0);
    expect(report.meta.basisSeq).toBe(V1.basisSeq);
  });

  it("refuses to build from a snapshot read at the wrong sequence", async () => {
    const source = createFixtureSource();
    const wrongBasis = await source.asOf({
      launchId: FIXTURE_LAUNCH_ID,
      audience: "auditor",
      seq: V1.basisSeq + 1,
    });
    expect(() =>
      buildFrozenReport({
        version: V1,
        basis: wrongBasis,
        ladder: [wrongBasis],
        authored: DEMO_AUTHORED_AAR,
      }),
    ).toThrow(/frozen report is built from its own basis/);
  });

  it("refuses a curve sample taken after the basis sequence", async () => {
    const source = createFixtureSource();
    const basis = await source.asOf({
      launchId: FIXTURE_LAUNCH_ID,
      audience: "auditor",
      seq: V1.basisSeq,
    });
    const later = await source.asOf({
      launchId: FIXTURE_LAUNCH_ID,
      audience: "auditor",
      seq: V1.basisSeq + 5,
    });
    expect(() =>
      buildFrozenReport({
        version: V1,
        basis,
        ladder: [basis, later],
        authored: DEMO_AUTHORED_AAR,
      }),
    ).toThrow(/had not happened when it was frozen/);
  });

  it("refuses to build a launch report from a client-audience projection", async () => {
    const source = createFixtureSource();
    const clientView = await source.asOf({
      launchId: FIXTURE_LAUNCH_ID,
      audience: "client",
      seq: V1.basisSeq,
    });
    expect(() =>
      buildFrozenReport({
        version: V1,
        basis: clientView,
        ladder: [clientView],
        authored: DEMO_AUTHORED_AAR,
      }),
    ).toThrow(/redacted for a different audience/);
  });
});

describe("corrections produce a new version rather than editing the old one", () => {
  it("keeps the pre-correction headcount in version 1 and shows the corrected one in version 2", async () => {
    const source = createFixtureSource();
    const v1 = await loadFrozenReport(source, FIXTURE_LAUNCH_ID, V1, DEMO_AUTHORED_AAR);
    const v2 = await loadFrozenReport(source, FIXTURE_LAUNCH_ID, V2, DEMO_AUTHORED_AAR);

    const v1CheckedIn = figureMetric(v1.sections, "attendance.checkedIn");
    const v2CheckedIn = figureMetric(v2.sections, "attendance.checkedIn");
    if (!v1CheckedIn || !isMeasured(v1CheckedIn)) throw new Error("v1 headcount missing");
    if (!v2CheckedIn || !isMeasured(v2CheckedIn)) throw new Error("v2 headcount missing");

    expect(v1CheckedIn.value).toBe(684);
    expect(v2CheckedIn.value).toBe(679);
    expect(v2.meta.supersedes).toBe(1);
    expect(v2.meta.reason).toContain("Version 1 is unchanged");
    expect(v2.contentDigest).not.toBe(v1.contentDigest);

    // The correction retains the prior value and names the actor and the reason.
    expect(v2CheckedIn.caveat ?? "").toContain("684");
    expect(v2CheckedIn.caveat ?? "").toContain("R. Ellis");
    expect(v2CheckedIn.inputSeqs).toContain(508);

    // And version 1 is still byte-identical after the correction exists.
    const v1Again = await loadFrozenReport(source, FIXTURE_LAUNCH_ID, V1, DEMO_AUTHORED_AAR);
    expect(bytes(v1Again)).toBe(bytes(v1));
  });
});

describe("the sample ladder is a pure function of its bounds", () => {
  it("returns the same sequences every time and always ends on the basis", () => {
    const a = sampleLadder(1, 471);
    const b = sampleLadder(1, 471);
    expect(b).toEqual(a);
    expect(a[a.length - 1]).toBe(471);
    expect(Math.max(...a)).toBe(471);
    expect(a.every((s) => s <= 471)).toBe(true);
  });
});
