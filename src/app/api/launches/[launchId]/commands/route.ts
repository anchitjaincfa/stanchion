/**
 * The single generic command endpoint.
 *
 * There is exactly one write route in this application. Feature-specific
 * endpoints are how authorisation and idempotency quietly diverge between
 * surfaces: one of them forgets the permission check, or accepts a tenant from
 * the body, and nobody notices until it matters.
 *
 * Role and tenant come from the signed session. The body supplies only the
 * command type, an idempotency key and a payload.
 */
import { z } from "zod";
import { systemClock } from "@/kernel/ports/clock";
import type { CommandEnvelope } from "@/kernel/ports/command-bus";
import { randomIdFactory } from "@/kernel/ports/id-factory";
import { createCommandBus, httpStatusForFailure } from "@/server/command-bus";
import { NO_STORE } from "@/server/config";
import { currentSession } from "@/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": NO_STORE };

const CommandRequest = z.object({
  type: z.string().min(1),
  idempotencyKey: z.string().min(1),
  payload: z.unknown(),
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
    return Response.json(
      { ok: false, error: { code: "VALIDATION_FAILED", message: "Request body must be JSON." } },
      { status: 400, headers: HEADERS },
    );
  }

  const parsed = CommandRequest.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_FAILED",
          message: "A command needs a type, an idempotencyKey and a payload.",
          issues: parsed.error.issues.map((issue) => issue.message),
        },
      },
      { status: 400, headers: HEADERS },
    );
  }

  const envelope: CommandEnvelope<unknown> = {
    type: parsed.data.type,
    launchId,
    idempotencyKey: parsed.data.idempotencyKey,
    payload: parsed.data.payload,
    // Derived from the session. The demo has roles rather than named people, so
    // the actor is the role acting for this tenant.
    actorId: session.role + "@" + session.tenantId,
    role: session.role,
  };

  const bus = createCommandBus({
    tenantId: session.tenantId,
    clock: systemClock,
    ids: randomIdFactory,
  });

  const result = await bus.execute(envelope);
  if (result.ok) {
    return Response.json(
      {
        ok: true,
        throughSeq: result.throughSeq,
        emitted: result.emitted,
        replayed: result.replayed,
      },
      { headers: HEADERS },
    );
  }
  return Response.json(
    { ok: false, error: result.error },
    { status: httpStatusForFailure(result.error.code), headers: HEADERS },
  );
}
