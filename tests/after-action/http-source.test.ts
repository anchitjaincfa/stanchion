/**
 * Defect #7: every after-action screen read `GET .../projection`, an endpoint
 * that has never existed. The real read path is `POST /api/launches/{id}/queries`
 * with `{ audience, asOfSeq }`, and its response needs two more things this
 * workstream cannot assume away:
 *
 *  - the auditor audience is served `{ console, evidence, note }`, not a bare
 *    console projection, so it must be unwrapped; and
 *  - `state` can arrive as a JSON-encoded string rather than the parsed value.
 *
 * These tests pin `createHttpSource` to the real contract, and confirm that
 * `createFallbackSource` only ever reaches for the fixture when the live read
 * genuinely fails — never silently, and always stamped `local-fixture`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createHttpSource,
  findForbiddenFields,
  queriesUrl,
} from "../../src/features/after-action/projection-source";
import { createFallbackSource, createFixtureSource } from "../../src/features/after-action/fixture/source";
import { FIXTURE_LAUNCH_ID } from "../../src/features/after-action/fixture/timeline";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const CONSOLE_FIELDS = {
  launchId: FIXTURE_LAUNCH_ID,
  name: "Cinder x Rook — LA flagship",
  phase: "open",
  throughSeq: 358,
  checkedIn: { kind: "measured", value: 358, provenance: "OBSERVED" },
};

describe("createHttpSource against the real queries contract (defect #7)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("issues POST .../queries with { audience, asOfSeq }, never GET .../projection", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        return jsonResponse(200, {
          ok: true,
          projectorVersion: 1,
          throughSeq: 358,
          state: CONSOLE_FIELDS,
        });
      }),
    );

    const source = createHttpSource();
    const envelope = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "operator", seq: 358 });

    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe(queriesUrl(FIXTURE_LAUNCH_ID));
    expect(calls[0].url).not.toContain("/projection");
    expect(calls[0].init?.method).toBe("POST");
    const sentBody = JSON.parse(String(calls[0].init?.body));
    expect(sentBody).toEqual({ audience: "operator", asOfSeq: 358 });

    expect(envelope.origin).toBe("api");
    expect(envelope.snapshot.kind).toBe("console");
    expect(envelope.snapshot.state).toEqual(CONSOLE_FIELDS);
  });

  it("unwraps the auditor projection's .console rather than treating the envelope as a console", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, {
          ok: true,
          projectorVersion: 1,
          throughSeq: 358,
          state: {
            console: CONSOLE_FIELDS,
            evidence: [{ seq: 1, type: "LaunchOpened" }],
            note: "Ordered by recorded sequence.",
          },
        }),
      ),
    );

    const source = createHttpSource();
    const envelope = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "auditor", seq: 358 });

    expect(envelope.snapshot.kind).toBe("console");
    // Unwrapped: the console's own fields sit directly on the snapshot state,
    // and the evidence/note wrapper is gone.
    expect(envelope.snapshot.state).toEqual(CONSOLE_FIELDS);
    expect((envelope.snapshot.state as unknown as Record<string, unknown>)["evidence"]).toBeUndefined();
  });

  it("parses a JSON-encoded state string defensively instead of losing every field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, {
          ok: true,
          projectorVersion: 1,
          throughSeq: 358,
          state: JSON.stringify(CONSOLE_FIELDS),
        }),
      ),
    );

    const source = createHttpSource();
    const envelope = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "operator", seq: 358 });

    expect(envelope.snapshot.state).toEqual(CONSOLE_FIELDS);
  });

  it("still catches a forbidden field on the client audience once a JSON string is unwrapped", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, {
          ok: true,
          projectorVersion: 1,
          throughSeq: 358,
          state: JSON.stringify({ ...CONSOLE_FIELDS, phone: "+1 555 0100" }),
        }),
      ),
    );

    const source = createHttpSource();
    await expect(
      source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "client", seq: 358 }),
    ).rejects.toThrow(/restricted field/);
  });

  it("falls back to the fixture, honestly stamped, only when the live read actually fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );

    const source = createFallbackSource(createHttpSource(), createFixtureSource());
    const envelope = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "operator", seq: 358 });

    expect(envelope.origin).toBe("local-fixture");
  });

  it("prefers the live read when it succeeds, and stamps it api, not local-fixture", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(200, {
          ok: true,
          projectorVersion: 1,
          throughSeq: 358,
          state: CONSOLE_FIELDS,
        }),
      ),
    );

    const source = createFallbackSource(createHttpSource(), createFixtureSource());
    const envelope = await source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "operator", seq: 358 });

    expect(envelope.origin).toBe("api");
    expect(envelope.snapshot.state).toEqual(CONSOLE_FIELDS);
  });

  it("treats a non-2xx response as a live-read failure rather than a malformed success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(403, { ok: false, error: "forbidden" })),
    );

    const source = createHttpSource();
    await expect(
      source.asOf({ launchId: FIXTURE_LAUNCH_ID, audience: "operator", seq: 358 }),
    ).rejects.toThrow();
  });
});

describe("findForbiddenFields sanity (used by the http source's tripwire)", () => {
  it("ignores non-client audiences", () => {
    expect(findForbiddenFields("auditor", { phone: "555-0100" })).toEqual([]);
  });
});
