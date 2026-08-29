/**
 * Restores the public demo to its canonical state.
 *
 * The seeder and the projection rebuild run in ONE transaction: a visitor must
 * never meet a launch whose events exist but whose projections do not. The
 * eligibility check is hard-coded to the demo tenant and refuses before any
 * statement runs, so this can never become a general-purpose truncate that
 * happens to be pointed at the demo today.
 */
import { resetDemoTenant } from "@/demo/seed";
import { DEMO_LAUNCH_ID, DEMO_TENANT_ID, NO_STORE } from "@/server/config";
import { getSql } from "@/server/db";
import { rebuildProjections } from "@/server/rebuild";
import { systemClock } from "@/kernel/ports/clock";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

export async function POST(): Promise<Response> {
  let sql;
  try {
    sql = await getSql();
  } catch (err) {
    return Response.json(
      { ok: false, code: "DB_UNAVAILABLE", message: err instanceof Error ? err.message : "no database" },
      { status: 503, headers: { "Cache-Control": NO_STORE } },
    );
  }

  const nowIso = systemClock.now();

  try {
    const result = await sql.begin(async (tx) => {
      const outcome = await resetDemoTenant(
        (text, params) => tx.unsafe(text, params as never[]) as unknown as Promise<readonly Row[]>,
        { tenantId: DEMO_TENANT_ID },
      );
      if (!outcome.ok) return { outcome, rebuild: null };

      const rebuild = await rebuildProjections(
        tx as unknown as { unsafe: (t: string, p?: readonly unknown[]) => Promise<unknown> },
        {
          tenantId: outcome.tenantId,
          launchId: outcome.launchId,
          nowIso,
          fixtureGeneration: outcome.fixtureGeneration,
        },
      );
      return { outcome, rebuild };
    });

    if (!result.outcome.ok) {
      const status = result.outcome.code === "COOLDOWN" ? 429 : 409;
      return Response.json(result.outcome, { status, headers: { "Cache-Control": NO_STORE } });
    }

    return Response.json(
      { ...result.outcome, launchId: DEMO_LAUNCH_ID, rebuild: result.rebuild },
      { headers: { "Cache-Control": NO_STORE } },
    );
  } catch (err) {
    return Response.json(
      { ok: false, code: "RESET_FAILED", message: err instanceof Error ? err.message : String(err) },
      { status: 500, headers: { "Cache-Control": NO_STORE } },
    );
  }
}

/** Convenience for a browser address bar and for deploy smoke checks. */
export async function GET(): Promise<Response> {
  return POST();
}
