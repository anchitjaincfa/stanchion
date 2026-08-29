/**
 * Defect #8: the public guest pass could never load, because it polled
 * `/api/pass/{code}` against a contract that did not match the route actually
 * published by the runtime-data workstream: `{ ok: true, pass: GuestPassProjection }`
 * on 200, `{ ok: false, code: "NOT_FOUND" }` on 404.
 *
 * These tests pin `readPublicProjection` to that real contract, and check that
 * a genuine "no such pass" answer is reported with a different reason than a
 * transport-level failure, so the guest-facing surface can tell the two apart.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { guestPassEndpoint } from "../../src/features/comms-evidence/endpoints";
import { readPublicProjection } from "../../src/features/comms-evidence/data";
import { parseGuestPassProjection } from "../../src/features/comms-evidence/read-model";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const RAW_PASS = {
  credentialCode: "CR-0341",
  state: "cutoff_ineligible",
  positionBand: "positions 341–end",
  policyVersion: 3,
  headline: "We will not be able to serve you today.",
  detail: "The cutoff was approved at position 340.",
  waitRangeMin: null,
};

describe("the guest pass endpoint contract (defect #8)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads a real pass endpoint success shape (ok: true, pass: ...)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { ok: true, pass: RAW_PASS })),
    );

    const result = await readPublicProjection(
      guestPassEndpoint("CR-0341"),
      parseGuestPassProjection,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.credentialCode).toBe("CR-0341");
    expect(result.data.state).toBe("cutoff_ineligible");
  });

  it("reports a 404 as not_found, not as a transport failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(404, { ok: false, code: "NOT_FOUND" })),
    );

    const result = await readPublicProjection(
      guestPassEndpoint("CR-9999"),
      parseGuestPassProjection,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("not_found");
  });

  it("also recognises an explicit NOT_FOUND code carried on a non-404 body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { ok: false, code: "NOT_FOUND" })),
    );

    const result = await readPublicProjection(
      guestPassEndpoint("CR-9999"),
      parseGuestPassProjection,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("not_found");
  });

  it("reports an unreachable endpoint distinctly from a not-found pass", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );

    const result = await readPublicProjection(
      guestPassEndpoint("CR-0341"),
      parseGuestPassProjection,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("unreachable");
    expect(result.reason).not.toBe("not_found");
  });

  it("treats a malformed success body as malformed, never as a fabricated pass", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(200, { ok: true, pass: { nonsense: true } })),
    );

    const result = await readPublicProjection(
      guestPassEndpoint("CR-0341"),
      parseGuestPassProjection,
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("malformed");
  });

  it("resolves the endpoint helper to the opaque-code route with no annotation left behind", () => {
    expect(guestPassEndpoint("CR-0341")).toBe("/api/pass/CR-0341");
  });
});
