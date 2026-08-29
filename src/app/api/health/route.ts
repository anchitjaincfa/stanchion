/**
 * Liveness plus the four numbers you need to debug a stale client:
 * which commit is running, which projector version it writes, which schema it
 * expects, which fixture generation is live, and whether Postgres answered.
 *
 * `dbReachable: false` is a fact, not an error. The endpoint still returns 200
 * so a deploy check can tell "the app is up but the database is not" apart from
 * "the app is down".
 */
import { PROJECTOR_VERSION } from "@/contracts/projections";
import { buildSha, fixtureGeneration, NO_STORE, SCHEMA_VERSION } from "@/server/config";
import { pingDb } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const ping = await pingDb();
  return Response.json(
    {
      ok: true,
      sha: buildSha(),
      projectorVersion: PROJECTOR_VERSION,
      schemaVersion: SCHEMA_VERSION,
      fixtureGeneration: fixtureGeneration(),
      dbReachable: ping.reachable,
      dbCandidate: ping.label,
      dbDetail: ping.detail,
    },
    { headers: { "Cache-Control": NO_STORE } },
  );
}
