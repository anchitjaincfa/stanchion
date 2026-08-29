/**
 * Reading projections and issuing commands.
 *
 * Reads go through `POST /api/launches/{id}/queries`, which returns exactly one
 * audience-narrowed payload — the whole point of rule 6. It is a POST because
 * the query carries a body and must never be cached; the surfaces here poll it.
 *
 * Writes go through `POST /api/launches/{id}/commands`. `actorId` and `role` are
 * never sent: the port says they are derived server-side from the signed
 * session, and a client that supplies them is a client that can lie about who
 * approved a cutoff.
 *
 * Nothing here throws into a render. A failure produces a typed "unavailable"
 * state carrying its reason, because a surface that silently shows nothing is
 * worse than one that says it cannot currently see the launch.
 */
import type { AudienceClass, CommandEnvelope } from "../../kernel/ports/command-bus";
import { commandEndpoint, queriesEndpoint } from "./endpoints";
import { isRecord } from "./read-model";

export type Fetched<T> =
  | { readonly ok: true; readonly data: T; readonly throughSeq: number | null }
  | { readonly ok: false; readonly reason: string; readonly detail: string };

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function transportFailure(url: string): Fetched<never> {
  return {
    ok: false,
    reason: "unreachable",
    detail: "The endpoint at " + url + " could not be reached.",
  };
}

/**
 * One audience-narrowed payload. The caller decides what to pull out of it and
 * how to narrow further; it never asks for a richer audience than its surface.
 */
export async function readAudienceView(
  launchId: string,
  audience: AudienceClass,
  signal?: AbortSignal,
): Promise<Fetched<unknown>> {
  const url = queriesEndpoint(launchId);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ audience }),
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    return transportFailure(url);
  }

  const body = await readBody(response);

  if (response.status === 403) {
    return {
      ok: false,
      reason: "forbidden",
      detail: "This session may not read the " + audience + " audience.",
    };
  }
  if (response.status === 404) {
    return {
      ok: false,
      reason: "not_found",
      detail: "No launch is published at that identifier yet.",
    };
  }
  if (!response.ok || !isRecord(body) || body["ok"] !== true) {
    const stated = isRecord(body) && typeof body["error"] === "string" ? body["error"] : null;
    return {
      ok: false,
      reason: "http_" + response.status,
      detail: stated ?? "The projection endpoint answered " + response.status + ".",
    };
  }

  return { ok: true, data: body["state"], throughSeq: finiteNumber(body["throughSeq"]) };
}

/**
 * A plain GET read, used only by the public guest pass, which has no session
 * and therefore no audience class to ask the query endpoint for.
 *
 * The route's contract: `{ ok: true, pass: GuestPassProjection }` on 200,
 * `{ ok: false, code: "NOT_FOUND" }` on 404. A malformed or missing body on any
 * other status is a transport-level failure, never a "no such pass" answer —
 * the two are reported with different reasons so the surface can tell a real
 * unknown code apart from our own endpoint being unreachable.
 */
export async function readPublicProjection<T>(
  url: string,
  parse: (raw: unknown) => T | null,
  signal?: AbortSignal,
): Promise<Fetched<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json" },
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    return transportFailure(url);
  }

  const body = await readBody(response);

  if (response.status === 404) {
    return {
      ok: false,
      reason: "not_found",
      detail: "That pass code is not published on this launch.",
    };
  }
  if (!response.ok || !isRecord(body) || body["ok"] !== true) {
    const code = isRecord(body) && typeof body["code"] === "string" ? body["code"] : null;
    if (code === "NOT_FOUND") {
      return {
        ok: false,
        reason: "not_found",
        detail: "That pass code is not published on this launch.",
      };
    }
    return {
      ok: false,
      reason: "http_" + response.status,
      detail: "The pass endpoint answered " + response.status + ".",
    };
  }

  const parsed = parse(body["pass"]);
  if (parsed === null) {
    return {
      ok: false,
      reason: "malformed",
      detail: "The pass did not arrive in a shape this page can read.",
    };
  }
  return { ok: true, data: parsed, throughSeq: null };
}

export type CommandOutcome =
  | { readonly ok: true; readonly throughSeq: number; readonly replayed: boolean }
  | { readonly ok: false; readonly code: string; readonly message: string };

export async function sendCommand(
  launchId: string,
  type: string,
  payload: unknown,
  idempotencyKeyValue: string,
): Promise<CommandOutcome> {
  const envelope: CommandEnvelope<unknown> = {
    type,
    launchId,
    idempotencyKey: idempotencyKeyValue,
    payload,
  };

  let response: Response;
  try {
    response = await fetch(commandEndpoint(launchId), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(envelope),
    });
  } catch {
    return {
      ok: false,
      code: "UNREACHABLE",
      message:
        "The command endpoint could not be reached. Nothing has been recorded, so nobody has been told.",
    };
  }

  const body = await readBody(response);

  if (isRecord(body)) {
    if (body["ok"] === true) {
      return {
        ok: true,
        throughSeq: finiteNumber(body["throughSeq"]) ?? 0,
        replayed: body["replayed"] === true,
      };
    }
    const error = body["error"];
    if (isRecord(error)) {
      const code = error["code"];
      const message = error["message"];
      return {
        ok: false,
        code: typeof code === "string" ? code : "INTERNAL",
        message:
          typeof message === "string"
            ? message
            : "The command was rejected without a message.",
      };
    }
    if (typeof error === "string") {
      return { ok: false, code: "REJECTED", message: error };
    }
  }

  if (response.ok) {
    return {
      ok: false,
      code: "MALFORMED_RESULT",
      message:
        "The command endpoint answered without a recognisable result. Treat this as not recorded.",
    };
  }
  return {
    ok: false,
    code: "HTTP_" + response.status,
    message: "The command endpoint answered " + response.status + ".",
  };
}
