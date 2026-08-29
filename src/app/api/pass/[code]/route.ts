/**
 * GET /api/pass/{code} -- CONFIRMED #8.
 *
 * The one PUBLIC, unauthenticated read in this product. No session, no
 * cookie, no `AudienceClass` -- anyone with a display code can ask "where do
 * I stand", including the guest standing on the pavement whose phone has
 * never talked to this API before. `src/server/guest-pass.ts` does the
 * redaction; this route only wires it to the event store and answers
 * uniformly on every failure so the response never reveals whether a code
 * was well-formed, malformed, or simply never issued.
 *
 * Contract: `{ ok: true, pass: GuestPassProjection }` or
 * `{ ok: false, code: "NOT_FOUND" }`, always 404 on the failure branch.
 */
import { systemClock } from "@/kernel/ports/clock";
import { DEMO_LAUNCH_ID, DEMO_TENANT_ID, NO_STORE } from "@/server/config";
import { buildGuestPassProjection } from "@/server/guest-pass";
import { currentRawView } from "@/server/projection-reader";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": NO_STORE };

/** A display code carries a block prefix, a counter and a check digit -- short, plain text. */
const MAX_CODE_LENGTH = 64;

function notFound(): Response {
  // Deliberately the same body and status for "not a legal code shape" and
  // "a legal shape nobody has issued". A caller must not be able to use this
  // endpoint to learn the display-code format by probing it.
  return Response.json({ ok: false, code: "NOT_FOUND" }, { status: 404, headers: HEADERS });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> },
): Promise<Response> {
  const { code } = await context.params;
  const trimmed = typeof code === "string" ? code.trim() : "";
  if (trimmed.length === 0 || trimmed.length > MAX_CODE_LENGTH) {
    return notFound();
  }

  let view;
  try {
    view = await currentRawView(DEMO_TENANT_ID, DEMO_LAUNCH_ID, systemClock);
  } catch {
    // A database outage answers the same as an unknown code. This endpoint has
    // no session and no retry contract with the caller beyond "ask again"; it
    // must never distinguish "we could not check" from "no such pass" in a way
    // that leaks operational state to an anonymous request.
    return notFound();
  }
  if (view === null) return notFound();

  const pass = buildGuestPassProjection(view, trimmed);
  if (pass === null) return notFound();

  return Response.json({ ok: true, pass }, { headers: HEADERS });
}
