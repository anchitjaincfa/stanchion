/**
 * The navigation and the ownership file must describe the same demo.
 *
 * Every sub-route of the demo launch belongs to another workstream, and this
 * workstream owns the navigation to it. Those two lists drift silently: a page
 * gets added under a name the nav does not know, or the nav keeps a link to a
 * view nobody owns and it 404s in front of a visitor. OWNERSHIP.yml is the
 * authority, so the nav is checked against it rather than the other way round.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_ROUTES, DEMO_ROLES, routesForRole } from "../../src/features/platform/session";

function ownedSegments(): string[] {
  const text = readFileSync(join(process.cwd(), "OWNERSHIP.yml"), "utf8");
  const found = new Set<string>();
  const pattern = /src\/app\/demo\/\[launchId\]\/([^/"]+)\//g;
  let match = pattern.exec(text);
  while (match !== null) {
    found.add(match[1]);
    match = pattern.exec(text);
  }
  return [...found].sort();
}

describe("demo route map", () => {
  const owned = ownedSegments();

  it("reads the ownership file", () => {
    expect(owned.length).toBeGreaterThan(10);
  });

  it("navigates to every sub-route another workstream owns", () => {
    const navigated = DEMO_ROUTES.map((route) => route.segment).sort();
    expect(navigated).toEqual(owned);
  });

  it("never links to a view nobody owns", () => {
    for (const route of DEMO_ROUTES) {
      expect(owned).toContain(route.segment);
    }
  });

  it("gives every route at least one audience, and the supervisor all of them", () => {
    for (const route of DEMO_ROUTES) {
      expect(route.audience.length).toBeGreaterThan(0);
      for (const role of route.audience) {
        expect(DEMO_ROLES).toContain(role);
      }
    }
    expect(routesForRole("supervisor")).toHaveLength(DEMO_ROUTES.length);
  });

  it("keeps the client audience genuinely narrower than the internal one", () => {
    // The client sees approved operational fact. If this ever equals the
    // supervisor list, the audience distinction has quietly collapsed.
    const client = routesForRole("client");
    const supervisor = routesForRole("supervisor");
    expect(client.length).toBeLessThan(supervisor.length);
    expect(client.map((route) => route.segment)).not.toContain("risk");
    expect(client.map((route) => route.segment)).not.toContain("check-in");
    expect(client.map((route) => route.segment)).not.toContain("station");
  });
});
