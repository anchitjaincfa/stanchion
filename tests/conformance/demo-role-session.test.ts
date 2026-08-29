/**
 * The demo chrome and the operational APIs must agree on who is looking.
 *
 * REGRESSION (CONFIRMED #11): the demo layout used to read an unsigned
 * `stanchion_role` cookie that the role endpoint never set, while every API
 * authorised requests off the signed `stanchion_session` cookie
 * (`@/server/session`). Switching roles moved the API's idea of who you are
 * without moving the chrome's idea of who you are: the nav kept showing
 * "Supervisor" and offered routes that then 403'd as Client or Auditor.
 *
 * The fix removes the second cookie system entirely rather than syncing it,
 * so there is only one place role can live. This test pins that down at the
 * source level (the layout is a .tsx server component; this project's vitest
 * config does not transform JSX, so it is asserted as text, the same
 * technique route-map.test.ts uses for OWNERSHIP.yml) and at the module
 * level for the still-importable, JSX-free session module.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as platformSession from "../../src/features/platform/session";
import { DEMO_ROLES } from "../../src/features/platform/session";
import { ROLES } from "../../src/server/session";
import { SESSION_COOKIE } from "../../src/server/config";

function readSource(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

describe("demo role comes from one session, not two", () => {
  it("the platform session module no longer offers a parallel role cookie", () => {
    // These used to be exported from src/features/platform/session.ts and
    // read by the layout independently of the signed session cookie.
    expect("DEMO_ROLE_COOKIE" in platformSession).toBe(false);
    expect("parseDemoRole" in platformSession).toBe(false);
  });

  it("the only session cookie anywhere is the signed one the server issues", () => {
    expect(SESSION_COOKIE).toBe("stanchion_session");
  });

  it("the demo role set matches the server's authorisation role set exactly", () => {
    // If these ever drift, a role the chrome can select would not be one an
    // API can authorise, or vice versa.
    expect([...DEMO_ROLES].sort()).toEqual([...ROLES].sort());
  });

  it("the demo layout renders the chrome from the real signed session", () => {
    const source = readSource("src/app/demo/[launchId]/layout.tsx");
    expect(source).toMatch(/currentSession/);
    expect(source).toMatch(/@\/server\/session/);
    // No reference anywhere to the unsigned cookie name or the removed parser.
    expect(source).not.toMatch(/stanchion_role/);
    expect(source).not.toMatch(/parseDemoRole/);
    expect(source).not.toMatch(/DEMO_ROLE_COOKIE/);
    // It must not read cookies itself and re-derive a role by hand; the one
    // signed session read lives in @/server/session.
    expect(source).not.toMatch(/from "next\/headers"/);
  });

  it("the platform session module's own source has dropped the parallel cookie", () => {
    const source = readSource("src/features/platform/session.ts");
    expect(source).not.toMatch(/stanchion_role/);
    expect(source).not.toMatch(/parseDemoRole/);
  });
});
