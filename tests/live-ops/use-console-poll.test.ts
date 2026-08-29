/**
 * Regression for CONFIRMED #6: the station screen requested `view=station`
 * while the read endpoint only ever looked at `audience`, so it silently
 * fell back to the operator projection. This tests the exact query string the
 * hook builds, independent of rendering a component (there is no jsdom in
 * this suite; the wire contract is what CONFIRMED #6 broke).
 */
import { describe, expect, it } from "vitest";
import { audienceFor, buildConsoleQuery } from "../../src/features/live-ops/hooks/use-console-poll";

describe("audienceFor", () => {
  it("maps the station view to the station audience", () => {
    expect(audienceFor("station")).toBe("station");
  });

  it("maps the console view to the operator audience", () => {
    expect(audienceFor("console")).toBe("operator");
  });
});

describe("buildConsoleQuery", () => {
  it("sends audience=station for the station view, never view=station", () => {
    const query = buildConsoleQuery("station", "ENTRY-1");
    expect(query).toContain("audience=station");
    expect(query).not.toContain("view=station");
    expect(query).not.toContain("view=");
  });

  it("sends audience=operator for the console view", () => {
    const query = buildConsoleQuery("console");
    expect(query).toContain("audience=operator");
    expect(query).not.toContain("view=");
  });

  it("appends the station id only when one is given", () => {
    expect(buildConsoleQuery("station", "ENTRY-1")).toBe("audience=station&station=ENTRY-1");
    expect(buildConsoleQuery("station")).toBe("audience=station");
    expect(buildConsoleQuery("station", "")).toBe("audience=station");
  });

  it("encodes a station id that needs it", () => {
    expect(buildConsoleQuery("station", "BAG CHECK")).toBe("audience=station&station=BAG%20CHECK");
  });
});
