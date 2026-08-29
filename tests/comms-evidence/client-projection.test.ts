/**
 * The brand's window carries approved facts and nothing else.
 *
 * Redaction is the server's job. What is asserted here is that this surface
 * consumes only the narrow projection, that it never renders a field the client
 * audience must not receive, and that it refuses a payload outright if the
 * server ever hands it one.
 */
import { describe, expect, it } from "vitest";
import type { ClientProjection } from "../../src/contracts/projections";
import { CLIENT_FORBIDDEN_FIELDS } from "../../src/contracts/projections";
import { measured, unavailable } from "../../src/kernel/ports/provenance";
import {
  parseClientProjection,
  scanForbiddenFields,
} from "../../src/features/comms-evidence/read-model";
import { buildClientView } from "../../src/features/comms-evidence/client-view";

function clientProjection(overrides: Partial<ClientProjection> = {}): ClientProjection {
  return {
    launchId: "lch_cinder_rook_la",
    name: "Cinder x Rook — LA flagship",
    throughSeq: 471,
    projectorVersion: 1,
    phase: "open",
    checkedIn: measured(684, "OBSERVED"),
    cutoffThrough: "CR-0310",
    cutoffApprovedBy: "R. Okafor, launch supervisor",
    unitsReserved: 310,
    unitsWithdrawn: 76,
    incidentCounts: { S1: 0, S2: 1, S3: 3, S4: 2 },
    openIncidents: 1,
    policyVersion: 3,
    lastUpdateHeadline: "Cutoff approved at CR-0310 after the quality hold.",
    ...overrides,
  };
}

describe("the client projection snapshot", () => {
  it("reconstructs exactly the approved shape, field by field", () => {
    const parsed = parseClientProjection(clientProjection());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.projection).toEqual({
      launchId: "lch_cinder_rook_la",
      name: "Cinder x Rook — LA flagship",
      throughSeq: 471,
      projectorVersion: 1,
      phase: "open",
      checkedIn: { kind: "measured", value: 684, provenance: "OBSERVED" },
      cutoffThrough: "CR-0310",
      cutoffApprovedBy: "R. Okafor, launch supervisor",
      unitsReserved: 310,
      unitsWithdrawn: 76,
      incidentCounts: { S1: 0, S2: 1, S3: 3, S4: 2 },
      openIncidents: 1,
      policyVersion: 3,
      lastUpdateHeadline: "Cutoff approved at CR-0310 after the quality hold.",
    });
  });

  it("contains none of the forbidden fields, at any depth", () => {
    const parsed = parseClientProjection(clientProjection());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(scanForbiddenFields(parsed.projection)).toEqual([]);

    const view = buildClientView(parsed.projection);
    expect(scanForbiddenFields(view)).toEqual([]);

    const rendered = JSON.stringify(view);
    for (const field of CLIENT_FORBIDDEN_FIELDS) {
      expect(rendered).not.toContain('"' + field + '"');
    }
  });

  it("refuses the payload when the server fails to redact", () => {
    const leaky = {
      ...clientProjection(),
      phone: "+1 555 0100",
      incidents: [{ id: "inc_1", payload: { note: "guest accommodation" } }],
    };
    const parsed = parseClientProjection(leaky);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.reason).toBe("redaction_failure");
    if (parsed.reason !== "redaction_failure") return;
    expect(parsed.fields).toContain("phone");
    expect(parsed.fields).toContain("incidents[0].payload");
  });

  it("finds a forbidden field nested inside an array", () => {
    expect(scanForbiddenFields({ a: [{ b: { accommodation: "step-free" } }] })).toEqual([
      "a[0].b.accommodation",
    ]);
  });
});

describe("the client view", () => {
  it("shows the cutoff position and who approved it", () => {
    const view = buildClientView(clientProjection());
    const cutoff = view.facts.find((f) => f.key === "cutoff");
    const approver = view.facts.find((f) => f.key === "cutoffApprovedBy");
    expect(cutoff?.display.text).toBe("CR-0310");
    expect(approver?.display.text).toBe("R. Okafor, launch supervisor");
    expect(view.cutoffApproverMissing).toBe(false);
  });

  it("flags a cutoff in force with no approver on the record", () => {
    const view = buildClientView(clientProjection({ cutoffApprovedBy: null }));
    expect(view.cutoffApproverMissing).toBe(true);
    const approver = view.facts.find((f) => f.key === "cutoffApprovedBy");
    expect(approver?.display.text).toBe("not recorded");
    expect(approver?.warning).toMatch(/before the launch report is frozen/);
  });

  it("renders an unmeasured headcount as unavailable, never as zero", () => {
    const view = buildClientView(
      clientProjection({
        checkedIn: unavailable("not_measured", "the counter device was offline"),
      }),
    );
    const checkedIn = view.facts.find((f) => f.key === "checkedIn");
    expect(checkedIn?.display.available).toBe(false);
    expect(checkedIn?.display.text).toBe("unavailable");
    expect(checkedIn?.display.text).not.toBe("0");
    expect(checkedIn?.display.note).toMatch(/the counter device was offline/);
  });

  it("says plainly when no cutoff has been approved", () => {
    const view = buildClientView(
      clientProjection({ cutoffThrough: null, cutoffApprovedBy: null }),
    );
    const cutoff = view.facts.find((f) => f.key === "cutoff");
    expect(cutoff?.display.text).toBe("none approved");
    expect(view.cutoffApproverMissing).toBe(false);
  });

  it("carries the incident counts by severity and the open count", () => {
    const view = buildClientView(clientProjection());
    expect(view.incidents.map((i) => [i.severity, i.count])).toEqual([
      ["S1", 0],
      ["S2", 1],
      ["S3", 3],
      ["S4", 2],
    ]);
    const open = view.facts.find((f) => f.key === "openIncidents");
    expect(open?.display.text).toBe("1");
  });

  it("carries the policy version and the latest published headline", () => {
    const view = buildClientView(clientProjection());
    expect(view.facts.find((f) => f.key === "policyVersion")?.display.text).toBe("v3");
    expect(view.lastUpdateHeadline).toBe(
      "Cutoff approved at CR-0310 after the quality hold.",
    );
  });
});

describe("the cutoff communication fact (defect #13)", () => {
  it("never claims parties after the cutoff have been told, from the cutoff fact alone", () => {
    const view = buildClientView(clientProjection());
    const cutoff = view.facts.find((f) => f.key === "cutoff");
    expect(cutoff?.note ?? "").not.toMatch(/has been told/i);
    expect(cutoff?.note ?? "").not.toMatch(/everyone/i);
  });

  it("reports a manual announcement as accepted, delivery unverified — never as delivered", () => {
    const view = buildClientView(
      clientProjection({ lastUpdateHeadline: "Cutoff approved at CR-0310." }),
    );
    const comms = view.facts.find((f) => f.key === "cutoffCommunication");
    expect(comms?.display.text).toBe("accepted — delivery unverified");
    expect(comms?.note ?? "").not.toMatch(/delivered/i);
  });

  it("states plainly that delivery cannot be confirmed when no announcement was published", () => {
    const view = buildClientView(clientProjection({ lastUpdateHeadline: null }));
    const comms = view.facts.find((f) => f.key === "cutoffCommunication");
    expect(comms?.display.text).toBe("no announcement recorded");
    expect(comms?.note).toMatch(/cannot be confirmed/i);
    expect(comms?.warning).toMatch(/cannot be confirmed/i);
  });

  it("has nothing to communicate when no cutoff is in force", () => {
    const view = buildClientView(
      clientProjection({ cutoffThrough: null, cutoffApprovedBy: null }),
    );
    const comms = view.facts.find((f) => f.key === "cutoffCommunication");
    expect(comms?.display.text).toBe("not applicable");
  });
});
