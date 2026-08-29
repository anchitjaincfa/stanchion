/**
 * The only place a database connection is created.
 *
 * Two things make this less trivial than `postgres(process.env.DATABASE_URL)`:
 *
 * 1. The correct Supabase pooler hostname is not confirmed. Project vintages
 *    differ (aws-0 vs aws-1) and the direct host is IPv6-only, which a
 *    serverless function cannot always reach. So we probe DATABASE_URL, then
 *    DATABASE_URL_ALT, then DATABASE_URL_DIRECT, once, and cache the winner.
 *    scripts/db-check.ts runs the same probe as a standalone report.
 *
 * 2. Serverless modules are reused between invocations. The handle is parked on
 *    globalThis so a warm start does not open a second pool, and so the losing
 *    candidates are not re-probed on every request.
 *
 * `prepare: false` is mandatory: Supabase transaction-mode pooling cannot carry
 * prepared statements across pooled connections.
 */
import postgres from "postgres";
import { errorMessage } from "./config";

export type Db = ReturnType<typeof postgres>;

export interface DbHandle {
  readonly sql: Db;
  /** Which environment variable won the probe. Surfaced by /api/health. */
  readonly label: string;
}

export class DbUnavailableError extends Error {
  readonly attempts: readonly string[];
  constructor(attempts: readonly string[]) {
    super("No candidate connection string reached Postgres. " + attempts.join(" | "));
    this.name = "DbUnavailableError";
    this.attempts = attempts;
  }
}

interface Candidate {
  readonly name: string;
  readonly url: string;
}

function candidates(): readonly Candidate[] {
  const out: Candidate[] = [];
  const add = (name: string, url: string | undefined): void => {
    if (typeof url === "string" && url.length > 0) out.push({ name, url });
  };
  add("DATABASE_URL", process.env.DATABASE_URL);
  add("DATABASE_URL_ALT", process.env.DATABASE_URL_ALT);
  add("DATABASE_URL_DIRECT", process.env.DATABASE_URL_DIRECT);
  return out;
}

function open(url: string): Db {
  return postgres(url, {
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
    ssl: "require",
  });
}

async function probe(c: Candidate): Promise<DbHandle | string> {
  const sql = open(c.url);
  try {
    await sql`select 1 as ok`;
    return { sql, label: c.name };
  } catch (err) {
    await sql.end({ timeout: 5 }).catch(() => undefined);
    return c.name + " failed: " + errorMessage(err);
  }
}

async function connectFirstReachable(): Promise<DbHandle> {
  const list = candidates();
  if (list.length === 0) {
    throw new DbUnavailableError([
      "none of DATABASE_URL, DATABASE_URL_ALT, DATABASE_URL_DIRECT is set",
    ]);
  }
  const failures: string[] = [];
  for (const c of list) {
    const result = await probe(c);
    if (typeof result === "string") failures.push(result);
    else return result;
  }
  throw new DbUnavailableError(failures);
}

declare global {
  // eslint-disable-next-line no-var
  var __stanchionDb: DbHandle | undefined;
  // eslint-disable-next-line no-var
  var __stanchionDbPending: Promise<DbHandle> | undefined;
}

/**
 * Lazy, cached, and single-flight: concurrent callers on a cold start share one
 * probe rather than opening three pools each. A failed probe clears the pending
 * promise so the next request retries rather than caching the outage forever.
 */
export async function getDb(): Promise<DbHandle> {
  const cached = globalThis.__stanchionDb;
  if (cached !== undefined) return cached;

  if (globalThis.__stanchionDbPending === undefined) {
    globalThis.__stanchionDbPending = connectFirstReachable();
  }
  try {
    const handle = await globalThis.__stanchionDbPending;
    globalThis.__stanchionDb = handle;
    return handle;
  } catch (err) {
    globalThis.__stanchionDbPending = undefined;
    throw err;
  }
}

export async function getSql(): Promise<Db> {
  const handle = await getDb();
  return handle.sql;
}

export interface DbPing {
  readonly reachable: boolean;
  readonly label: string | null;
  readonly detail: string | null;
}

/** Never throws. /api/health must answer even when Postgres is down. */
export async function pingDb(): Promise<DbPing> {
  try {
    const handle = await getDb();
    await handle.sql`select 1 as ok`;
    return { reachable: true, label: handle.label, detail: null };
  } catch (err) {
    return { reachable: false, label: null, detail: errorMessage(err) };
  }
}
