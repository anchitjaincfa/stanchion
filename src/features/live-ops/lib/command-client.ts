/**
 * The single write path from every live-ops surface.
 *
 * Everything goes through `POST /api/launches/{launchId}/commands`. There is no
 * feature-specific route and no direct database access, because a
 * feature-specific endpoint is how authorisation and idempotency quietly
 * diverge between surfaces.
 *
 * No optimistic mutation happens here. A caller learns the outcome only from a
 * committed command result; the console redraws from the next poll.
 */
import type { CommandType } from "../../../contracts/commands";
import { buildIdempotencyKey } from "./idempotency";

export interface DispatchRequest<P> {
  readonly launchId: string;
  readonly type: CommandType;
  readonly payload: P;
  /** The cursor the operator was looking at when they decided. */
  readonly basisSeq: number;
  /** Monotonic per-session counter so a deliberate repeat is not swallowed. */
  readonly attempt: number;
  readonly signal?: AbortSignal;
}

export interface DispatchAccepted {
  readonly ok: true;
  readonly throughSeq: number;
  readonly emitted: readonly string[];
  readonly replayed: boolean;
  readonly idempotencyKey: string;
}

export interface DispatchRejected {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
  readonly issues: readonly string[];
  readonly idempotencyKey: string;
}

export type DispatchOutcome = DispatchAccepted | DispatchRejected;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

export async function dispatchCommand<P>(request: DispatchRequest<P>): Promise<DispatchOutcome> {
  const idempotencyKey = buildIdempotencyKey({
    launchId: request.launchId,
    commandType: request.type,
    basisSeq: request.basisSeq,
    attempt: request.attempt,
    payload: request.payload,
  });

  // actorId and role are deliberately absent: they are derived server-side from
  // the signed session and are never accepted from a request body.
  const envelope = {
    type: request.type,
    launchId: request.launchId,
    idempotencyKey,
    payload: request.payload,
  };

  let response: Response;
  try {
    response = await fetch(
      "/api/launches/" + encodeURIComponent(request.launchId) + "/commands",
      {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(envelope),
        cache: "no-store",
        signal: request.signal,
      },
    );
  } catch (error) {
    return {
      ok: false,
      code: "TRANSPORT",
      message: error instanceof Error ? error.message : "The command could not be sent.",
      issues: [],
      idempotencyKey,
    };
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (isRecord(body) && body.ok === true) {
    return {
      ok: true,
      throughSeq: typeof body.throughSeq === "number" ? body.throughSeq : request.basisSeq,
      emitted: stringArray(body.emitted),
      replayed: body.replayed === true,
      idempotencyKey,
    };
  }

  if (isRecord(body) && isRecord(body.error)) {
    const error = body.error;
    return {
      ok: false,
      code: typeof error.code === "string" ? error.code : "INTERNAL",
      message: typeof error.message === "string" ? error.message : "The command was rejected.",
      issues: stringArray(error.issues),
      idempotencyKey,
    };
  }

  return {
    ok: false,
    code: response.ok ? "INTERNAL" : "HTTP_" + String(response.status),
    message: response.ok
      ? "The command endpoint returned a body this surface does not understand."
      : "The command endpoint answered " + String(response.status) + ".",
    issues: [],
    idempotencyKey,
  };
}
