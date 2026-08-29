/**
 * Runtime constants for the server workstream.
 *
 * Everything here is a compile-time constant or an environment read. No clocks,
 * no randomness, no database. Importing this file must never open a connection.
 */

/** Every table lives in this schema; SQL in this workstream always qualifies. */
export const DB_SCHEMA = "stanchion";

/** Bumped only by a migration in drizzle/. Reported by /api/health. */
export const SCHEMA_VERSION = 1;

/** Written onto every appended event row. */
export const EVENT_SCHEMA_VERSION = 1;

/** A launch_state_snapshot is written each time this many events accumulate. */
export const SNAPSHOT_EVERY = 50;

export const SESSION_COOKIE = "stanchion_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 12;

/**
 * The single demo tenant. Tenancy is real in the schema (composite keys on
 * every table) but the demo only ever has one tenant, and it is derived from
 * the signed session, never from a request body or a query string.
 */
// Must match src/demo/constants.ts: the seeder writes rows under this id and
// the session reads them back. They diverged during parallel development and
// nothing rendered, because tenancy is genuinely enforced by composite keys.
export const DEMO_TENANT_ID = "tenant_cinder";

/** The single seeded launch. Matches src/demo/constants.ts. */
export const DEMO_LAUNCH_ID = "launch_cinder_rook_la_2026_08_29";

/**
 * Minutes of service time held back from the close so the last promise is not
 * made against the final minute of the day. ESTIMATE provenance: a launch
 * policy default, not a safety fact.
 */
export const DEFAULT_CLOSE_CUSHION_MIN = 15;

/** Cache policy for every operational API response. */
export const NO_STORE = "private, no-store";

export function buildSha(): string {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT_SHA;
  return typeof sha === "string" && sha.length > 0 ? sha : "unknown";
}

/**
 * Incremented whenever the demo fixture is regenerated. A client holding a
 * cursor from a previous generation must discard local state, which is why the
 * console endpoint answers a generation mismatch with a full reset.
 */
export function fixtureGeneration(): number {
  const raw = process.env.FIXTURE_GENERATION;
  if (typeof raw !== "string") return 1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "unknown error";
}

/**
 * Postgres SQLSTATE for a failed query, when the driver supplied one.
 * The `in` narrowing keeps this honest: no cast is needed to read `.code`.
 */
export function sqlStateOf(err: unknown): string | null {
  if (typeof err !== "object" || err === null) return null;
  if (!("code" in err)) return null;
  const code = err.code;
  return typeof code === "string" ? code : null;
}

export const UNIQUE_VIOLATION = "23505";
