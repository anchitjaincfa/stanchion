/**
 * The polling endpoint. GET /api/launches/{id}/console?since=N
 *
 * Polling, not SSE. A long-lived stream pins a serverless execution for the
 * whole time a phone has the page open, and Postgres is not a broadcast bus.
 *
 * The contract in src/kernel/ports/projection-reader.ts, implemented exactly:
 *   - `since` is EXCLUSIVE
 *   - a response advances at most MAX_DELTA_SPAN (200) sequences
 *   - 304 when caught up and unchanged
 *   - 400 when the cursor is ahead of the stream
 *   - { reset: true } plus a full authorised snapshot when projectorVersion or
 *     fixtureGeneration changed; the client MUST discard local state
 *   - Cache-Control: private, no-store, always
 *
 * `changes` are redacted change records, never events. Raw events do not leave
 * the server, and this is the endpoint where that would be easiest to get wrong.
 */
import { PROJECTOR_VERSION } from "@/contracts/projections";
import { systemClock } from "@/kernel/ports/clock";
import type { ConsoleDelta } from "@/kernel/ports/projection-reader";
import { changesFor } from "@/server/changes";
import type { ProjectionChange } from "@/server/changes";
import { NO_STORE } from "@/server/config";
import { parseOptionalInt, parseSince, planCursor, retryAfterMsFor } from "@/server/cursor";
import { loadEventRange, readStreamHead } from "@/server/event-store";
import { currentView, projectView } from "@/server/projection-reader";
import { currentSession, requestedAudienceParam, resolveAudience } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": NO_STORE };

export async function GET(
  request: Request,
  context: { params: Promise<{ launchId: string }> },
): Promise<Response> {
  const { launchId } = await context.params;
  const session = await currentSession();
  const url = new URL(request.url);

  const since = parseSince(url.searchParams.get("since"));
  if (since === null) {
    return Response.json(
      { error: "since must be a non-negative integer." },
      { status: 400, headers: HEADERS },
    );
  }

  const audience = resolveAudience(session.role, requestedAudienceParam(url.searchParams));
  if (audience === null) {
    return Response.json(
      { error: "Role " + session.role + " may not read that audience." },
      { status: 403, headers: HEADERS },
    );
  }
  const station = audience === "station" ? url.searchParams.get("station") : null;

  const head = await readStreamHead(session.tenantId, launchId);
  if (head === null) {
    return Response.json(
      { error: "Launch " + launchId + " does not exist for this tenant." },
      { status: 404, headers: HEADERS },
    );
  }

  const plan = planCursor({
    since,
    highWatermark: head.lastSeq,
    serverProjectorVersion: PROJECTOR_VERSION,
    serverFixtureGeneration: head.fixtureGeneration,
    clientProjectorVersion: parseOptionalInt(url.searchParams.get("pv")),
    clientFixtureGeneration: parseOptionalInt(url.searchParams.get("fg")),
  });

  if (plan.kind === "invalid") {
    return Response.json({ error: plan.reason }, { status: 400, headers: HEADERS });
  }

  if (plan.kind === "ahead") {
    // The client is asking for sequences the stream has never issued. That is a
    // broken cursor, not an empty result, and saying so is the only way the
    // client learns to start over.
    return Response.json(
      {
        error: "Cursor is ahead of the stream.",
        since: plan.since,
        highWatermark: plan.highWatermark,
      },
      { status: 400, headers: HEADERS },
    );
  }

  if (plan.kind === "caught_up") {
    return new Response(null, { status: 304, headers: HEADERS });
  }

  const base = {
    projectorVersion: PROJECTOR_VERSION,
    fixtureGeneration: head.fixtureGeneration,
    highWatermark: head.lastSeq,
  };

  if (plan.kind === "reset") {
    const view = await currentView(session.tenantId, launchId, audience, station, systemClock);
    const body: ConsoleDelta<ProjectionChange> = {
      ...base,
      fromExclusive: 0,
      throughSeq: view.throughSeq,
      changes: [],
      caughtUp: true,
      nextSince: view.throughSeq,
      retryAfterMs: retryAfterMsFor(plan),
      reset: true,
      snapshot: view.state,
    };
    return Response.json(body, { headers: HEADERS });
  }

  const events = await loadEventRange(
    session.tenantId,
    launchId,
    plan.fromExclusive,
    plan.throughSeq,
  );

  // When the window stops short of the head, the stored current projection is
  // ahead of the delta. Project to exactly the window's end instead, so the
  // snapshot and the changes describe the same moment.
  const view = plan.truncated
    ? await projectView(
        session.tenantId,
        launchId,
        audience,
        station,
        plan.throughSeq,
        systemClock,
      )
    : await currentView(session.tenantId, launchId, audience, station, systemClock);

  const body: ConsoleDelta<ProjectionChange> = {
    ...base,
    fromExclusive: plan.fromExclusive,
    throughSeq: plan.throughSeq,
    changes: changesFor(audience, events),
    caughtUp: !plan.truncated,
    nextSince: plan.throughSeq,
    retryAfterMs: retryAfterMsFor(plan),
    snapshot: view.state,
  };
  return Response.json(body, { headers: HEADERS });
}
