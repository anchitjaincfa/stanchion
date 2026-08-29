/**
 * Scrubbing must never reveal a field the active audience is not authorised to
 * see.
 *
 * Redaction is server-side; these tests check the tripwire and the shape of the
 * payload each audience is served, at every position the demo stands at.
 */
import { describe, expect, it } from "vitest";
import { createFixtureSource } from "../../src/features/after-action/fixture/source";
import { findForbiddenFields } from "../../src/features/after-action/projection-source";
import { FIXTURE_LAUNCH_ID, HEAD_SEQ } from "../../src/features/after-action/fixture/timeline";
import { REPLAY_MARKERS } from "../../src/features/after-action/markers";
import { CLIENT_FORBIDDEN_FIELDS } from "../../src/contracts/projections";

const PROBE_SEQS = [1, 40, 118, 220, 348, ...REPLAY_MARKERS.map((m) => m.seq), 500, HEAD_SEQ];

describe("the client payload never carries a restricted field", () => {
  it("holds at every position the scrubber can reach", async () => {
    const source = createFixtureSource();
    for (const seq of PROBE_SEQS) {
      const envelope = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "client", seq });
      expect(envelope.snapshot.kind, "seq " + String(seq)).toBe("client");
      expect(findForbiddenFields("client", envelope.snapshot.state), "seq " + String(seq)).toEqual([]);
    }
  });

  it("would catch a leak if one were ever introduced", () => {
    // The tripwire has to actually fire, or it is decoration.
    const leaky = { name: "ok", nested: [{ phone: "555-0100" }] };
    expect(findForbiddenFields("client", leaky)).toEqual(["phone"]);
    expect(findForbiddenFields("operator", leaky)).toEqual([]);
    expect(CLIENT_FORBIDDEN_FIELDS).toContain("phone");
  });

  it("survives a cyclic payload without hanging", () => {
    const node: Record<string, unknown> = { name: "ok" };
    node["self"] = node;
    expect(findForbiddenFields("client", node)).toEqual([]);
  });
});

describe("each audience is served its own projection, not a filtered one", () => {
  it("gives the station no commercial data and the brand no ledger internals", async () => {
    const source = createFixtureSource();
    const seq = 471;

    const station = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "station", seq });
    expect(station.snapshot.kind).toBe("station");
    if (station.snapshot.kind === "station") {
      const keys = Object.keys(station.snapshot.state);
      expect(keys).not.toContain("inventory");
      expect(keys).not.toContain("ledger");
      expect(keys).not.toContain("comms");
      expect(keys).toContain("script");
    }

    const client = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "client", seq });
    if (client.snapshot.kind === "client") {
      const keys = Object.keys(client.snapshot.state);
      expect(keys).not.toContain("ledger");
      expect(keys).not.toContain("requiredActions");
      expect(keys).not.toContain("incidents");
      expect(keys).toContain("incidentCounts");
    }

    const operator = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "operator", seq });
    expect(operator.snapshot.kind).toBe("console");
  });

  it("returns the auditor the same projection the report is built from", async () => {
    const source = createFixtureSource();
    const auditor = await source.asOf({
      launchId: FIXTURE_LAUNCH_ID,
      audience: "auditor",
      seq: 471,
    });
    expect(auditor.snapshot.kind).toBe("console");
    expect(auditor.snapshot.audience).toBe("auditor");
  });
});
