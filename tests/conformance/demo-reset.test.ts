/**
 * Reset must be narrow, unraceable, and boring.
 *
 * The failure this guards against is a reset that is really a truncate someone
 * happens to be pointing at the demo today. Every statement it issues is
 * recorded here and checked for the tenant scope.
 */
import { describe, expect, it } from "vitest";
import {
  DEMO_RESET_TABLES,
  resetDemoTenant,
  isDemoTenant,
  type DemoExec,
} from "../../src/demo/seed";
import { DEMO_TENANT_ID, FIXTURE_THROUGH_SEQ } from "../../src/demo/constants";

interface Recorded {
  readonly text: string;
  readonly params: readonly unknown[];
}

interface FakeOptions {
  readonly acquired?: boolean;
  /** null means the tenant row does not exist yet. */
  readonly secondsSinceReset?: number | null;
  readonly priorDigest?: string | null;
  /** null means no launch_stream row yet. */
  readonly generation?: number | null;
}

function fakeDatabase(options: FakeOptions = {}): { exec: DemoExec; calls: Recorded[] } {
  const calls: Recorded[] = [];
  const exec: DemoExec = async (text, params) => {
    calls.push({ text, params });
    if (text.includes("pg_try_advisory_xact_lock")) {
      return [{ acquired: options.acquired ?? true }];
    }
    if (text.includes("seconds_since_reset")) {
      if (options.secondsSinceReset === null) return [];
      return [
        {
          seconds_since_reset: options.secondsSinceReset ?? 1_000_000,
          fixture_digest: options.priorDigest ?? null,
        },
      ];
    }
    if (text.includes("select fixture_generation")) {
      const generation = options.generation ?? null;
      return generation === null ? [] : [{ fixture_generation: generation }];
    }
    return [];
  };
  return { exec, calls };
}

describe("demo reset eligibility", () => {
  it("knows exactly one tenant", () => {
    expect(isDemoTenant(DEMO_TENANT_ID)).toBe(true);
    expect(isDemoTenant("tenant_acme")).toBe(false);
    expect(isDemoTenant("")).toBe(false);
  });

  it("refuses a non-demo tenant before running a single statement", async () => {
    const db = fakeDatabase();
    const outcome = await resetDemoTenant(db.exec, { tenantId: "tenant_acme" });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.code).toBe("NOT_DEMO_TENANT");
    expect(db.calls).toHaveLength(0);
  });

  it("stands down when another visitor holds the lock", async () => {
    const db = fakeDatabase({ acquired: false });
    const outcome = await resetDemoTenant(db.exec);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.code).toBe("RESET_IN_PROGRESS");
    // The lock attempt, and nothing else.
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].text).toContain("pg_try_advisory_xact_lock");
  });

  it("holds a cooldown between resets and says how long is left", async () => {
    const db = fakeDatabase({ secondsSinceReset: 4 });
    const outcome = await resetDemoTenant(db.exec, { cooldownSeconds: 20 });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.code).toBe("COOLDOWN");
      expect(outcome.retryAfterSeconds).toBe(16);
    }
    expect(db.calls.some((call) => call.text.startsWith("delete"))).toBe(false);
  });
});

describe("demo reset behaviour", () => {
  it("deletes only demo-tenant rows, from every demo table", async () => {
    const db = fakeDatabase({ generation: 3 });
    const outcome = await resetDemoTenant(db.exec);
    expect(outcome.ok).toBe(true);

    const deletes = db.calls.filter((call) => call.text.startsWith("delete"));
    expect(deletes).toHaveLength(DEMO_RESET_TABLES.length);
    for (const call of deletes) {
      expect(call.text).toContain("where tenant_id = $1::text");
      expect(call.params[0]).toBe(DEMO_TENANT_ID);
    }
    for (const table of DEMO_RESET_TABLES) {
      expect(deletes.some((call) => call.text.includes("stanchion." + table + " "))).toBe(true);
    }
  });

  it("never names a tenant other than the demo tenant in any parameter", async () => {
    const db = fakeDatabase({ generation: 1 });
    await resetDemoTenant(db.exec);
    for (const call of db.calls) {
      for (const param of call.params) {
        if (typeof param === "string" && param.startsWith("tenant_")) {
          expect(param).toBe(DEMO_TENANT_ID);
        }
      }
    }
  });

  it("bumps the fixture generation", async () => {
    const db = fakeDatabase({ generation: 7 });
    const outcome = await resetDemoTenant(db.exec);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.fixtureGeneration).toBe(8);

    const fresh = fakeDatabase({ generation: null });
    const first = await resetDemoTenant(fresh.exec);
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.fixtureGeneration).toBe(1);
  });

  it("writes all 473 events and reports the through sequence", async () => {
    const db = fakeDatabase({ generation: 1 });
    const outcome = await resetDemoTenant(db.exec, { eventChunkSize: 60 });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.throughSeq).toBe(FIXTURE_THROUGH_SEQ);
    expect(outcome.eventCount).toBe(FIXTURE_THROUGH_SEQ);

    const inserts = db.calls.filter((call) =>
      call.text.startsWith("insert into stanchion.operational_event"),
    );
    const rows = inserts.reduce((total, call) => total + call.params.length / 13, 0);
    expect(rows).toBe(FIXTURE_THROUGH_SEQ);
  });

  it("produces an identical stream on two consecutive resets", async () => {
    const first = fakeDatabase({ generation: 1 });
    const second = fakeDatabase({ generation: 2 });
    const a = await resetDemoTenant(first.exec);
    const b = await resetDemoTenant(second.exec);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;

    expect(b.fixtureDigest).toBe(a.fixtureDigest);
    expect(b.markerDigest).toBe(a.markerDigest);

    const eventParams = (calls: Recorded[]): unknown[] =>
      calls
        .filter((call) => call.text.startsWith("insert into stanchion.operational_event"))
        .flatMap((call) => [...call.params]);
    expect(eventParams(second.calls)).toEqual(eventParams(first.calls));
  });

  it("reports a drift when a previous reset wrote a different stream", async () => {
    const stable = fakeDatabase({ generation: 1, priorDigest: null });
    const stableOutcome = await resetDemoTenant(stable.exec);
    expect(stableOutcome.ok).toBe(true);
    if (!stableOutcome.ok) return;
    expect(stableOutcome.digestStable).toBe(true);

    const drifted = fakeDatabase({ generation: 1, priorDigest: "fnv1a64:0000000000000000:1" });
    const driftedOutcome = await resetDemoTenant(drifted.exec);
    expect(driftedOutcome.ok).toBe(true);
    if (driftedOutcome.ok) expect(driftedOutcome.digestStable).toBe(false);
  });
});
