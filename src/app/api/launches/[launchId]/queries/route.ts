/**
 * Projection reads: current, and as of a recorded sequence.
 *
 * POST rather than GET because the query carries a body and must never be
 * cached by anything. `asOfSeq` is a RECORDED SEQUENCE, never a timestamp: the
 * replay view has to be able to say "the state the operator was looking at when
 * they made that decision", and only the sequence can express that.
 *
 * The audience is resolved from the session role. A role may ask for its own
 * audience or a narrower one; it can never widen.
 */
import { z } from "zod";
import { systemClock } from "@/kernel/ports/clock";
import { NO_STORE } from "@/server/config";
import { currentView, LaunchNotFoundError, projectView } from "@/server/projection-reader";
import { currentSession, resolveAudience } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": NO_STORE };

const QueryRequest = z.object({
  audience: z.string().optional(),
  /** For the station audience this is the station identity. */
  view: z.string().optional(),
  asOfSeq: z.number().int().nonnegative().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ launchId: string }> },
): Promise<Response> {
  const { launchId } = await context.params;
  const session = await currentSession();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const parsed = QueryRequest.safeParse(body ?? {});
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Invalid query.", issues: parsed.error.issues.map((i) => i.message) },
      { status: 400, headers: HEADERS },
    );
  }

  const audience = resolveAudience(session.role, parsed.data.audience ?? null);
  if (audience === null) {
    return Response.json(
      { ok: false, error: "Role " + session.role + " may not read that audience." },
      { status: 403, headers: HEADERS },
    );
  }

  const station = audience === "station" ? (parsed.data.view ?? null) : null;

  try {
    const view =
      parsed.data.asOfSeq === undefined
        ? await currentView(session.tenantId, launchId, audience, station, systemClock)
        : await projectView(
            session.tenantId,
            launchId,
            audience,
            station,
            parsed.data.asOfSeq,
            systemClock,
          );

    return Response.json(
      {
        ok: true,
        audience,
        projectorVersion: view.projectorVersion,
        fixtureGeneration: view.fixtureGeneration,
        throughSeq: view.throughSeq,
        asOfSeq: parsed.data.asOfSeq ?? null,
        state: view.state,
      },
      { headers: HEADERS },
    );
  } catch (err) {
    if (err instanceof LaunchNotFoundError) {
      return Response.json({ ok: false, error: err.message }, { status: 404, headers: HEADERS });
    }
    return Response.json(
      { ok: false, error: "The projection could not be read." },
      { status: 500, headers: HEADERS },
    );
  }
}
