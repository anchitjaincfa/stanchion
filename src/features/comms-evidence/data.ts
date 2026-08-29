/**
 * Reading projections and issuing commands.
 *
 * Every write on these four surfaces goes through `POST /api/launches/{id}/commands`
 * with a `CommandEnvelope`. `actorId` and `role` are never sent: the port says
 * they are derived server-side from the signed session, and a client that
 * supplies them is a client that can lie about who approved a cutoff.
 *
 * Reads never crash the page. A failure produces a typed "unavailable" state
 * carrying the reason, because a surface that says nothing is worse than a
 * surface that says it cannot currently see the launch.
 */
import type { CommandEnvelope } from "../../kernel/ports/command-bus";
import { commandEndpoint } from "./endpoints";
import { unwrapProjection } from "./read-model";

export type Fetched<T> =
  | { readonly ok: true; readonly data: T; readonly throughSeq: number | null }
  | { readonly ok: false; readonly reason: string; readonly detail: string };

async function readJson(url: string, signal?: AbortSignal): Promise<Fetched<unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: { accept: "application/json" },
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    return {
      ok: false,
      reason: "unreachable",
      detail: "The projection endpoint could not be reached.",
    };
  }
  if (response.status === 404) {
    return {
      ok: false,
      reason: "not_found",
      detail: "No projection is published at " + url + " yet.",
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      reason: "http_" + response.status,
      detail: "The projection endpoint answered " + response.status + ".",
    };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      ok: false,
      reason: "malformed",
      detail: "The projection endpoint did not return JSON.",
    };
  }
  return { ok: true, data: body, throughSeq: null };
}

/**
 * Reads a projection and narrows it through a parser. A payload that fails the
 * parser is reported as malformed rather than partially rendered.
 */
export async function readProjection<T>(
  url: string,
  parse: (raw: unknown) => T | null,
  signal?: AbortSignal,
): Promise<Fetched<T>> {
  const raw = await readJson(url, signal);
  if (!raw.ok) return raw;
  const { state, throughSeq } = unwrapProjection(raw.data);
  const parsed = parse(state);
  if (parsed === null) {
    return {
      ok: false,
      reason: "malformed",
      detail: "The projection did not match the shape this surface consumes.",
    };
  }
  return { ok: true, data: parsed, throughSeq };
}

/** The raw body, for surfaces that need to inspect the payload before narrowing. */
export async function readRawProjection(
  url: string,
  signal?: AbortSignal,
): Promise<Fetched<unknown>> {
  const raw = await readJson(url, signal);
  if (!raw.ok) return raw;
  const { state, throughSeq } = unwrapProjection(raw.data);
  return { ok: true, data: state, throughSeq };
}

export type CommandOutcome =
  | { readonly ok: true; readonly throughSeq: number; readonly replayed: boolean }
  | { readonly ok: false; readonly code: string; readonly message: string };

function readNumber(source: Record<string, unknown>, key: string): number {
  const v = source[key];
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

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

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (typeof body === "object" && body !== null && !Array.isArray(body)) {
    const source = body as Record<string, unknown>;
    if (source["ok"] === true) {
      return {
        ok: true,
        throughSeq: readNumber(source, "throughSeq"),
        replayed: source["replayed"] === true,
      };
    }
    const error = source["error"];
    if (typeof error === "object" && error !== null && !Array.isArray(error)) {
      const e = error as Record<string, unknown>;
      return {
        ok: false,
        code: typeof e["code"] === "string" ? (e["code"] as string) : "INTERNAL",
        message:
          typeof e["message"] === "string"
            ? (e["message"] as string)
            : "The command was rejected without a message.",
      };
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
