/**
 * The demo's role model, in one place.
 *
 * The role changes what a visitor can navigate to. It does NOT do the
 * redaction: the server materialises a separate pre-redacted projection per
 * audience class, and hiding a route in React would be worth nothing if the
 * payload still carried the field. This module is navigation and labelling.
 */
export const DEMO_ROLES = ["operator", "supervisor", "auditor", "client"] as const;

export type DemoRole = (typeof DEMO_ROLES)[number];

export const DEFAULT_DEMO_ROLE: DemoRole = "supervisor";

/**
 * Cookie the session endpoint sets. `POST /api/session/role` belongs to the
 * runtime workstream; this name is the contract between us. If the endpoint
 * writes a different cookie the switcher still works — it just opens on the
 * default role instead of the one in effect.
 */
export const DEMO_ROLE_COOKIE = "stanchion_role";

export const ROLE_ENDPOINT = "/api/session/role";
export const RESET_ENDPOINT = "/api/demo/reset";

export function parseDemoRole(value: string | undefined | null): DemoRole {
  return DEMO_ROLES.includes(value as DemoRole) ? (value as DemoRole) : DEFAULT_DEMO_ROLE;
}

export interface RoleDescriptor {
  readonly id: DemoRole;
  readonly label: string;
  readonly who: string;
  /** What this audience is deliberately not shown, and why. */
  readonly withheld: string;
}

export const ROLE_DESCRIPTORS: readonly RoleDescriptor[] = [
  {
    id: "operator",
    label: "Operator",
    who: "Crew on the line, on a phone, outdoors.",
    withheld:
      "No commercial views, no client reporting, no risk register. An operator needs the next action, not the brand relationship.",
  },
  {
    id: "supervisor",
    label: "Supervisor",
    who: "The launch director who approves cutoffs and holds the zone.",
    withheld: "Nothing. This is the widest audience.",
  },
  {
    id: "auditor",
    label: "Auditor",
    who: "Reading afterwards to work out what was decided and when.",
    withheld:
      "Read-only throughout. An auditor may see everything and change nothing.",
  },
  {
    id: "client",
    label: "Client",
    who: "The brand. Sees approved operational fact and who approved it.",
    withheld:
      "No contact data, no accommodation data, no internal risk notes, no credential internals. The server builds a separate projection for this audience rather than filtering one in the browser.",
  },
];

export function roleDescriptor(role: DemoRole): RoleDescriptor {
  return ROLE_DESCRIPTORS.find((entry) => entry.id === role) ?? ROLE_DESCRIPTORS[1];
}

export interface DemoRoute {
  /** Path segment under /demo/[launchId]. Empty string is the launch index. */
  readonly segment: string;
  readonly label: string;
  readonly group: "Plan" | "Run" | "Prove";
  readonly audience: readonly DemoRole[];
  readonly blurb: string;
}

const ALL: readonly DemoRole[] = DEMO_ROLES;
const INTERNAL: readonly DemoRole[] = ["operator", "supervisor", "auditor"];
const OVERSIGHT: readonly DemoRole[] = ["supervisor", "auditor"];
const CLIENT_FACING: readonly DemoRole[] = ["supervisor", "auditor", "client"];

/**
 * Every sub-route of the demo launch. Other workstreams own the pages; this
 * workstream owns the navigation around them and the audience each belongs to.
 */
export const DEMO_ROUTES: readonly DemoRoute[] = [
  { segment: "brief", label: "Brief", group: "Plan", audience: ALL, blurb: "What the launch is and what the brand said it would send." },
  { segment: "line", label: "Line", group: "Plan", audience: INTERNAL, blurb: "Seven typed segments, one capacity method each." },
  { segment: "policy", label: "Policy", group: "Plan", audience: ALL, blurb: "The immutable version behind the public page, the signage and the script." },
  { segment: "risk", label: "Risk", group: "Plan", audience: OVERSIGHT, blurb: "DIM-ICE rows, normal and emergency." },
  { segment: "permits", label: "Permits", group: "Plan", audience: OVERSIGHT, blurb: "A checklist with a verified-as-of date. Not a legal database." },
  { segment: "staffing", label: "Staffing", group: "Plan", audience: INTERNAL, blurb: "Required against assigned, by role and hour, with standby." },
  { segment: "readiness", label: "Readiness", group: "Plan", audience: OVERSIGHT, blurb: "Gates, owners and evidence. Not a safety certificate." },
  { segment: "runofshow", label: "Run of show", group: "Plan", audience: INTERNAL, blurb: "The day, hour by hour." },
  { segment: "live", label: "Live", group: "Run", audience: INTERNAL, blurb: "The console. Forecast, firm frontier and exceptions kept apart." },
  { segment: "check-in", label: "Check-in", group: "Run", audience: INTERNAL, blurb: "Anonymous credentials, offline blocks, reconciliation." },
  { segment: "inventory", label: "Inventory", group: "Run", audience: INTERNAL, blurb: "Expected, received, inspected, saleable, reserved, withdrawn." },
  { segment: "incidents", label: "Incidents", group: "Run", audience: INTERNAL, blurb: "ICS-214 chronology in recorded sequence." },
  { segment: "station", label: "Station", group: "Run", audience: ["operator", "supervisor"], blurb: "What one phone at one door shows. No commercial data." },
  { segment: "comms", label: "Comms", group: "Prove", audience: OVERSIGHT, blurb: "Every attempt, including the ones that failed." },
  { segment: "client", label: "Client", group: "Prove", audience: CLIENT_FACING, blurb: "What the brand sees, and who approved it." },
  { segment: "media", label: "Media", group: "Prove", audience: CLIENT_FACING, blurb: "Capture with consent state attached." },
  { segment: "report", label: "Report", group: "Prove", audience: CLIENT_FACING, blurb: "Frozen at a basis sequence." },
  { segment: "replay", label: "Replay", group: "Prove", audience: OVERSIGHT, blurb: "State as of any recorded sequence." },
  { segment: "claims", label: "Claims", group: "Prove", audience: OVERSIGHT, blurb: "Disputes, opened against a credential and a sequence." },
];

export const ROUTE_GROUPS: readonly DemoRoute["group"][] = ["Plan", "Run", "Prove"];

export function routesForRole(role: DemoRole): readonly DemoRoute[] {
  return DEMO_ROUTES.filter((route) => route.audience.includes(role));
}

export function routesWithheldFrom(role: DemoRole): readonly DemoRoute[] {
  return DEMO_ROUTES.filter((route) => !route.audience.includes(role));
}

export function routeForSegment(segment: string): DemoRoute | null {
  return DEMO_ROUTES.find((route) => route.segment === segment) ?? null;
}

/** The segment of `/demo/{launchId}/{segment}/...`, or null at the index. */
export function segmentFromPath(pathname: string): string | null {
  const parts = pathname.split("/").filter((part) => part.length > 0);
  // ["demo", launchId, segment, ...]
  return parts.length >= 3 ? parts[2] : null;
}

export function demoHref(launchId: string, segment: string): string {
  return segment.length === 0 ? "/demo/" + launchId : "/demo/" + launchId + "/" + segment;
}
