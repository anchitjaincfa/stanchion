/**
 * Regression for CONFIRMED #6: the console endpoint must honour the AUDIENCE
 * the caller actually asked for, and must never widen it.
 *
 * The station client has sent the alias `view=station` (a legacy param name);
 * the endpoint used to read only `audience`, silently fall back to the
 * session's default, and hand an operator session the full operator
 * projection even though a narrower audience was requested. `resolveAudience`
 * already enforced "same audience or narrower" -- the bug was that the alias
 * was never read, so the enforcement never saw the real request.
 */
import { describe, expect, it } from "vitest";
import { requestedAudienceParam, resolveAudience } from "../../src/server/session";

function paramsFrom(query: string): URLSearchParams {
  return new URL("https://example.test/x?" + query).searchParams;
}

describe("requestedAudienceParam", () => {
  it("reads the canonical audience param", () => {
    expect(requestedAudienceParam(paramsFrom("audience=station"))).toBe("station");
  });

  it("accepts view=station as an alias for the station audience", () => {
    expect(requestedAudienceParam(paramsFrom("view=station"))).toBe("station");
  });

  it("prefers an explicit audience over the view alias when both are present", () => {
    expect(requestedAudienceParam(paramsFrom("audience=client&view=station"))).toBe("client");
  });

  it("ignores view values that are not the station alias", () => {
    expect(requestedAudienceParam(paramsFrom("view=entry"))).toBeNull();
  });

  it("returns null when neither param is present, so the caller's default applies", () => {
    expect(requestedAudienceParam(paramsFrom(""))).toBeNull();
  });
});

describe("station request never leaks the operator projection", () => {
  it("an operator session requesting view=station resolves to the station audience, not the default", () => {
    const requested = requestedAudienceParam(paramsFrom("view=station"));
    expect(resolveAudience("operator", requested)).toBe("station");
  });

  it("a supervisor session requesting view=station also narrows to station", () => {
    const requested = requestedAudienceParam(paramsFrom("view=station"));
    expect(resolveAudience("supervisor", requested)).toBe("station");
  });
});

describe("resolveAudience still refuses to widen", () => {
  it("a client session cannot request the operator audience via the alias or otherwise", () => {
    expect(resolveAudience("client", requestedAudienceParam(paramsFrom("audience=operator")))).toBeNull();
    expect(resolveAudience("client", requestedAudienceParam(paramsFrom("view=station")))).toBeNull();
  });

  it("an auditor session cannot request the station audience", () => {
    expect(resolveAudience("auditor", requestedAudienceParam(paramsFrom("view=station")))).toBeNull();
  });
});
