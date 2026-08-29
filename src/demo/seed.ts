/**
 * Seeding and resetting the demo tenant.
 *
 * `src/server/**` is owned by the runtime workstream and is the only place that
 * may hold a database connection, so this module never opens one. It takes a
 * `DemoExec` — one function that runs one parameterised statement inside a
 * transaction the caller has already opened — and drives the whole reset
 * through it. That keeps the write path where the working agreement puts it
 * and lets the reset be tested without a database.
 *
 * WIRING (runtime workstream, in `src/app/api/demo/reset/route.ts`):
 *
 *   import { resetDemoTenant } from "@/demo/seed";
 *
 *   const outcome = await sql.begin(async (tx) =>
 *     resetDemoTenant(
 *       (text, params) =>
 *         tx.unsafe(text, params as never[]) as unknown as Promise<Record<string, unknown>[]>,
 *     ),
 *   );
 *   if (!outcome.ok) return Response.json(outcome, { status: outcome.code === "COOLDOWN" ? 429 : 409 });
 *   // then run the projector from sequence 0 to outcome.throughSeq and return 200.
 *
 * Four things this guarantees, and they are the reason it looks like this:
 *
 * 1. ONE TRANSACTION. Every statement runs through the caller's `tx`. A reset
 *    that fails halfway leaves the previous demo intact rather than a half-built
 *    launch that renders as a bug.
 * 2. DEMO TENANT ONLY. `DEMO_TENANT_ID` is a hard-coded constant, it is the
 *    default and only accepted value, and every DELETE carries
 *    `where tenant_id = $1`. There is no code path that widens it.
 * 3. NO RACE. A transaction-scoped advisory lock is taken first with
 *    `pg_try_advisory_xact_lock`, so a second visitor is told the demo is
 *    resetting instead of interleaving with the first. A cooldown stored on the
 *    tenant row stops a reset button from being a load generator.
 * 4. IDENTICAL EVERY TIME. The events come from `generateFixture()`, whose
 *    clock and id factory are fixed. The digest of the previous reset is kept
 *    on the tenant row and compared, so a drift shows up in the response rather
 *    than in a screenshot three weeks later.
 */
import {
  DEMO_LAUNCH_CITY,
  DEMO_LAUNCH_ID,
  DEMO_LAUNCH_NAME,
  DEMO_LAUNCH_VENUE,
  DEMO_OPENS_AT,
  DEMO_CLOSES_AT,
  DEMO_TENANT_ID,
  DEMO_TENANT_NAME,
  DEMO_TENANT_SLUG,
  FIXTURE_THROUGH_SEQ,
  MARKER_SEQS,
} from "./constants";
import { generateFixture, type FixtureEvent } from "./fixture";
import { digest } from "./hash";
import { markerState } from "./marker-state";

/** Runs one parameterised statement inside a transaction the caller opened. */
export type DemoExec = (
  text: string,
  params: readonly unknown[],
) => Promise<readonly Record<string, unknown>[]>;

export interface DemoResetOptions {
  /** Must be the demo tenant. Present so a caller cannot pass one by accident. */
  readonly tenantId?: string;
  /** Seconds between accepted resets. Default 20. */
  readonly cooldownSeconds?: number;
  /** Events per INSERT. Default 60, which is 780 bind parameters. */
  readonly eventChunkSize?: number;
}

export interface DemoResetSuccess {
  readonly ok: true;
  readonly tenantId: string;
  readonly launchId: string;
  readonly fixtureGeneration: number;
  readonly throughSeq: number;
  readonly eventCount: number;
  readonly fixtureDigest: string;
  readonly markerDigest: string;
  /** The digest the previous reset wrote, or null on a first seed. */
  readonly previousFixtureDigest: string | null;
  /** False only if a previous reset produced a different stream. */
  readonly digestStable: boolean;
}

export interface DemoResetRefusal {
  readonly ok: false;
  readonly code: "NOT_DEMO_TENANT" | "RESET_IN_PROGRESS" | "COOLDOWN";
  readonly message: string;
  readonly retryAfterSeconds?: number;
}

export type DemoResetOutcome = DemoResetSuccess | DemoResetRefusal;

/** Fixed so two concurrent resets contend on the same lock. */
export const DEMO_RESET_LOCK_KEYS: readonly [number, number] = [2026, 829];
export const DEFAULT_RESET_COOLDOWN_SECONDS = 20;

/** True only for the demo tenant. The whole eligibility rule, in one place. */
export function isDemoTenant(tenantId: string): boolean {
  return tenantId === DEMO_TENANT_ID;
}

/** Tables the reset clears, in an order that respects the foreign keys. */
export const DEMO_RESET_TABLES: readonly string[] = [
  "launch_report_version",
  "launch_state_snapshot",
  "launch_projection_current",
  "command_idempotency",
  "restricted_detail",
  "operational_event",
  "launch_stream",
  "launch",
];

/** The digest of the event stream. Same in the test runner and in production. */
export function demoFixtureDigest(events: readonly FixtureEvent[] = generateFixture()): string {
  return digest(events);
}

/** The digest of the four marker states, which is what the demo actually claims. */
export function demoMarkerDigest(events: readonly FixtureEvent[] = generateFixture()): string {
  return digest({
    baseline: markerState(events, MARKER_SEQS.baseline),
    crisis: markerState(events, MARKER_SEQS.crisis),
    response: markerState(events, MARKER_SEQS.response),
    frozen: markerState(events, MARKER_SEQS.frozen),
  });
}

const EVENT_COLUMNS = [
  "tenant_id",
  "launch_id",
  "seq",
  "type",
  "schema_version",
  "occurred_at",
  "recorded_at",
  "actor_id",
  "actor_role",
  "approved_by",
  "authority",
  "reason",
  "payload",
] as const;

const EVENT_CASTS = [
  "text",
  "text",
  "bigint",
  "text",
  "int",
  "timestamptz",
  "timestamptz",
  "text",
  "text",
  "text",
  "text",
  "text",
  "jsonb",
] as const;

function eventValues(event: FixtureEvent): readonly unknown[] {
  return [
    event.tenantId,
    event.launchId,
    event.seq,
    event.type,
    event.schemaVersion,
    event.occurredAt,
    event.recordedAt,
    event.actorId,
    event.actorRole,
    event.approvedBy ?? null,
    event.authority ?? null,
    event.reason ?? null,
    JSON.stringify(event.payload),
  ];
}

/** `($1::text,$2::text,...)` rows for a multi-row INSERT. */
function insertEventsStatement(rowCount: number): string {
  const rows: string[] = [];
  let param = 0;
  for (let row = 0; row < rowCount; row += 1) {
    const cells = EVENT_CASTS.map((cast) => {
      param += 1;
      return "$" + String(param) + "::" + cast;
    });
    rows.push("(" + cells.join(",") + ")");
  }
  return (
    "insert into stanchion.operational_event (" +
    EVENT_COLUMNS.join(", ") +
    ") values " +
    rows.join(", ")
  );
}

const firstRow = (rows: readonly Record<string, unknown>[]): Record<string, unknown> | null =>
  rows.length > 0 ? rows[0] : null;

const toNumber = (value: unknown, fallback: number): number => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
};

const toStringOrNull = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/**
 * Wipes and replays the demo tenant. Call it inside one transaction.
 *
 * Refusals are values, not exceptions: a visitor hammering the reset button is
 * a normal thing to happen and should render as a calm message.
 */
export async function resetDemoTenant(
  exec: DemoExec,
  options: DemoResetOptions = {},
): Promise<DemoResetOutcome> {
  const tenantId = options.tenantId ?? DEMO_TENANT_ID;
  if (!isDemoTenant(tenantId)) {
    // Refused before a single statement runs. Reset is not a general-purpose
    // truncate that happens to be pointed at the demo today.
    return {
      ok: false,
      code: "NOT_DEMO_TENANT",
      message:
        "Reset is hard-coded to the demo tenant " + DEMO_TENANT_ID + " and refused " + tenantId + ".",
    };
  }

  const cooldownSeconds = options.cooldownSeconds ?? DEFAULT_RESET_COOLDOWN_SECONDS;
  const chunkSize = Math.max(1, options.eventChunkSize ?? 60);
  const launchId = DEMO_LAUNCH_ID;

  const lockRows = await exec(
    "select pg_try_advisory_xact_lock($1::int, $2::int) as acquired",
    [DEMO_RESET_LOCK_KEYS[0], DEMO_RESET_LOCK_KEYS[1]],
  );
  const lockRow = firstRow(lockRows);
  if (lockRow === null || lockRow["acquired"] !== true) {
    return {
      ok: false,
      code: "RESET_IN_PROGRESS",
      message: "Another visitor is resetting the demo right now. It takes a moment.",
      retryAfterSeconds: 5,
    };
  }

  const tenantRows = await exec(
    "select" +
      " coalesce(extract(epoch from (now() - (branding->>'lastResetAt')::timestamptz)), 1000000000)::float8 as seconds_since_reset," +
      " branding->>'fixtureDigest' as fixture_digest" +
      " from stanchion.tenant where id = $1::text",
    [tenantId],
  );
  const tenantRow = firstRow(tenantRows);
  const secondsSinceReset = tenantRow === null ? Number.POSITIVE_INFINITY : toNumber(tenantRow["seconds_since_reset"], Number.POSITIVE_INFINITY);
  const previousFixtureDigest = tenantRow === null ? null : toStringOrNull(tenantRow["fixture_digest"]);

  if (secondsSinceReset < cooldownSeconds) {
    return {
      ok: false,
      code: "COOLDOWN",
      message:
        "The demo was reset " +
        String(Math.floor(secondsSinceReset)) +
        "s ago. It settles for " +
        String(cooldownSeconds) +
        "s between resets.",
      retryAfterSeconds: Math.max(1, Math.ceil(cooldownSeconds - secondsSinceReset)),
    };
  }

  const generationRows = await exec(
    "select fixture_generation from stanchion.launch_stream where tenant_id = $1::text and launch_id = $2::text",
    [tenantId, launchId],
  );
  const generationRow = firstRow(generationRows);
  const fixtureGeneration =
    generationRow === null ? 1 : toNumber(generationRow["fixture_generation"], 0) + 1;

  // Demo rows only. Every statement is scoped by tenant_id, and the tenant row
  // itself is kept so its branding can carry the reset bookkeeping.
  for (const table of DEMO_RESET_TABLES) {
    await exec("delete from stanchion." + table + " where tenant_id = $1::text", [tenantId]);
  }

  await exec(
    "insert into stanchion.tenant (id, slug, display_name, is_demo, branding)" +
      " values ($1::text, $2::text, $3::text, true, '{}'::jsonb)" +
      " on conflict (id) do update set slug = excluded.slug, display_name = excluded.display_name, is_demo = true",
    [tenantId, DEMO_TENANT_SLUG, DEMO_TENANT_NAME],
  );

  await exec(
    "insert into stanchion.launch (tenant_id, id, name, city, venue, phase, opens_at, closes_at)" +
      " values ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::timestamptz, $8::timestamptz)",
    [
      tenantId,
      launchId,
      DEMO_LAUNCH_NAME,
      DEMO_LAUNCH_CITY,
      DEMO_LAUNCH_VENUE,
      "reported",
      DEMO_OPENS_AT,
      DEMO_CLOSES_AT,
    ],
  );

  await exec(
    "insert into stanchion.launch_stream (tenant_id, launch_id, last_seq, fixture_generation)" +
      " values ($1::text, $2::text, $3::bigint, $4::int)",
    [tenantId, launchId, FIXTURE_THROUGH_SEQ, fixtureGeneration],
  );

  const events = generateFixture();
  for (let start = 0; start < events.length; start += chunkSize) {
    const chunk = events.slice(start, start + chunkSize);
    const params: unknown[] = [];
    for (const event of chunk) params.push(...eventValues(event));
    await exec(insertEventsStatement(chunk.length), params);
  }

  const fixtureDigest = demoFixtureDigest(events);
  const markerDigest = demoMarkerDigest(events);

  await exec(
    "update stanchion.tenant set branding = branding || jsonb_build_object(" +
      "'lastResetAt', to_jsonb(now())," +
      "'fixtureDigest', $2::text," +
      "'markerDigest', $3::text," +
      "'fixtureGeneration', $4::int" +
      ") where id = $1::text",
    [tenantId, fixtureDigest, markerDigest, fixtureGeneration],
  );

  return {
    ok: true,
    tenantId,
    launchId,
    fixtureGeneration,
    throughSeq: FIXTURE_THROUGH_SEQ,
    eventCount: events.length,
    fixtureDigest,
    markerDigest,
    previousFixtureDigest,
    digestStable: previousFixtureDigest === null || previousFixtureDigest === fixtureDigest,
  };
}

/**
 * First-boot seed. Identical to a reset — there is deliberately no separate
 * "seed" path, because a second code path is how the seeded demo and the reset
 * demo drift apart.
 */
export const seedDemoTenant = resetDemoTenant;
