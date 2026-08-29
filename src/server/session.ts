/**
 * The session: a signed, HttpOnly cookie holding { tenantId, role, nonce }.
 *
 * Two rules this file exists to enforce:
 *
 * 1. Tenant and role come from here and from nowhere else. No operational API
 *    reads a role or a tenant from a query string or a request body. A demo
 *    role switcher that worked by `?role=supervisor` would be a demo of an
 *    authorisation bug.
 * 2. The cookie is signed, so a viewer cannot promote themselves by editing it.
 *    HMAC-SHA256 over the encoded payload, compared in constant time.
 *
 * The signing secret defaults to a constant. That is DEMO-ONLY and is stated
 * plainly rather than hidden: set SESSION_SECRET in the deployment to make the
 * cookie unforgeable by anyone reading this repository.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { AudienceClass, Role } from "../kernel/ports/command-bus";
import type { IdFactory } from "../kernel/ports/id-factory";
import { DEMO_TENANT_ID, SESSION_COOKIE, SESSION_MAX_AGE_SEC } from "./config";

export const ROLES: readonly Role[] = ["operator", "supervisor", "auditor", "client"];

export function isRole(value: string): value is Role {
  for (const role of ROLES) if (role === value) return true;
  return false;
}

export interface Session {
  readonly tenantId: string;
  readonly role: Role;
  /** Distinguishes two sessions with the same tenant and role. */
  readonly nonce: string;
}

/** DEMO-ONLY fallback. Set SESSION_SECRET in the deployment. */
const DEMO_SIGNING_SECRET = "stanchion-demo-session-secret-do-not-use-in-production";

function signingSecret(): string {
  const configured = process.env.SESSION_SECRET;
  return typeof configured === "string" && configured.length > 0 ? configured : DEMO_SIGNING_SECRET;
}

function sign(encoded: string): string {
  return createHmac("sha256", signingSecret()).update(encoded).digest("base64url");
}

export function encodeSession(session: Session): string {
  const encoded = Buffer.from(
    JSON.stringify({ t: session.tenantId, r: session.role, n: session.nonce }),
    "utf8",
  ).toString("base64url");
  return encoded + "." + sign(encoded);
}

export function decodeSession(token: string): Session | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const provided = token.slice(dot + 1);
  const expected = sign(encoded);

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return null;
  if (!timingSafeEqual(a, b)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  // Safe narrowing: a non-null, non-array object.
  const record: Record<string, unknown> = parsed as Record<string, unknown>;
  const tenantId = record.t;
  const role = record.r;
  const nonce = record.n;
  if (typeof tenantId !== "string" || typeof role !== "string" || typeof nonce !== "string") {
    return null;
  }
  if (!isRole(role)) return null;
  return { tenantId, role, nonce };
}

export function newSession(role: Role, ids: IdFactory, tenantId = DEMO_TENANT_ID): Session {
  return { tenantId, role, nonce: ids.next("sess") };
}

/**
 * The demo's starting point when no cookie is present. It is an operator on the
 * demo tenant, never an elevated role, and it is only ever a default: an
 * existing signed cookie always wins.
 */
export function demoSession(): Session {
  return { tenantId: DEMO_TENANT_ID, role: "operator", nonce: "demo" };
}

export async function readSession(): Promise<Session | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE);
  if (raw === undefined) return null;
  return decodeSession(raw.value);
}

/** Never null, so operational routes have one code path. */
export async function currentSession(): Promise<Session> {
  const existing = await readSession();
  return existing ?? demoSession();
}

export async function writeSession(session: Session): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, encodeSession(session), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MAX_AGE_SEC,
  });
}

// ---------------------------------------------------------------------------
// Audience resolution
// ---------------------------------------------------------------------------

const DEFAULT_AUDIENCE: Record<Role, AudienceClass> = {
  operator: "operator",
  supervisor: "operator",
  auditor: "auditor",
  client: "client",
};

/**
 * A role may only ever ask for its own audience or a NARROWER one. A station
 * phone is an operator holding less; a client can never widen to the console.
 */
const ALLOWED_AUDIENCES: Record<Role, readonly AudienceClass[]> = {
  operator: ["operator", "station", "client"],
  supervisor: ["operator", "station", "client"],
  auditor: ["auditor", "client"],
  client: ["client"],
};

export function defaultAudience(role: Role): AudienceClass {
  return DEFAULT_AUDIENCE[role];
}

export function resolveAudience(role: Role, requested: string | null): AudienceClass | null {
  if (requested === null || requested === "") return DEFAULT_AUDIENCE[role];
  for (const audience of ALLOWED_AUDIENCES[role]) {
    if (audience === requested) return audience;
  }
  return null;
}

/**
 * The requested-audience query param, read defensively.
 *
 * The canonical param is `audience`. Some clients (the station phone, at
 * least historically) instead send `view=station` -- a legacy alias for the
 * same request. Both name the AUDIENCE the caller wants; neither is trusted
 * on its own. `resolveAudience` still enforces that a session may only ever
 * receive its own audience or a narrower one, so accepting the alias here
 * widens nothing -- it only stops a mis-named param from silently falling
 * back to the caller's default (and, for an operator/supervisor session,
 * leaking the full operator projection to a station screen that asked for
 * `view=station`).
 */
export function requestedAudienceParam(searchParams: URLSearchParams): string | null {
  const explicit = searchParams.get("audience");
  if (explicit !== null && explicit !== "") return explicit;
  const view = searchParams.get("view");
  if (view === "station") return "station";
  return null;
}
