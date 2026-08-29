/**
 * The demo role switcher.
 *
 * It is a POST that rotates a signed cookie, not a query parameter, because a
 * role that can be set with `?role=supervisor` is not a role, it is a
 * suggestion. The tenant is never taken from the request: it is carried over
 * from the existing session, or defaults to the demo tenant.
 */
import { randomIdFactory } from "@/kernel/ports/id-factory";
import { NO_STORE } from "@/server/config";
import { currentSession, isRole, newSession, writeSession } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": NO_STORE };

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: "Request body must be JSON." },
      { status: 400, headers: HEADERS },
    );
  }

  const requested =
    body !== null && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>).role
      : undefined;

  if (typeof requested !== "string" || !isRole(requested)) {
    return Response.json(
      {
        ok: false,
        error: "role must be one of operator, supervisor, auditor, client.",
      },
      { status: 400, headers: HEADERS },
    );
  }

  const existing = await currentSession();
  const session = newSession(requested, randomIdFactory, existing.tenantId);
  await writeSession(session);

  return Response.json(
    { ok: true, role: session.role, tenantId: session.tenantId },
    { headers: HEADERS },
  );
}
