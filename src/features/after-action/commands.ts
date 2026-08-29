/**
 * The write path.
 *
 * Every write goes through the one generic command endpoint. This workstream
 * defines no API route of its own, because a feature-specific endpoint is how
 * authorisation and idempotency quietly diverge between surfaces.
 *
 * Idempotency keys are DERIVED FROM THE COMMAND, not generated. `crypto.randomUUID`
 * would make a retry a second freeze, and a second freeze of the same basis is
 * exactly the thing the append-only rule exists to prevent. Freezing sequence
 * 471 twice is the same request and must collapse to one event.
 */
import type { CommandPayloads, CommandType } from "../../contracts/commands";
import type { CommandResult } from "../../kernel/ports/command-bus";

export const COMMAND_ENDPOINT = (launchId: string): string =>
  "/api/launches/" + encodeURIComponent(launchId) + "/commands";

export interface CommandRequestBody<T extends CommandType> {
  readonly type: T;
  readonly launchId: string;
  readonly idempotencyKey: string;
  readonly payload: T extends keyof CommandPayloads ? CommandPayloads[T] : never;
}

/** Stable, human-readable, and identical for identical intent. */
export function idempotencyKey(parts: readonly (string | number)[]): string {
  return parts.map((p) => String(p).replace(/[^A-Za-z0-9_.:-]/g, "_")).join(":");
}

export function freezeLaunchReportCommand(
  launchId: string,
  basisSeq: number,
): CommandRequestBody<"FreezeLaunchReport"> {
  return {
    type: "FreezeLaunchReport",
    launchId,
    idempotencyKey: idempotencyKey(["freeze", launchId, basisSeq]),
    payload: { basisSeq },
  };
}

export function openClaimCommand(
  launchId: string,
  credentialCode: string,
  kind: string,
  narrative: string,
): CommandRequestBody<"OpenClaim"> {
  return {
    type: "OpenClaim",
    launchId,
    idempotencyKey: idempotencyKey(["claim-open", launchId, credentialCode, kind, narrative.slice(0, 48)]),
    payload: { credentialCode, kind, narrative },
  };
}

export function updateClaimCommand(
  launchId: string,
  claimId: string,
  status: string,
  note: string,
): CommandRequestBody<"UpdateClaim"> {
  return {
    type: "UpdateClaim",
    launchId,
    idempotencyKey: idempotencyKey(["claim-update", launchId, claimId, status, note.slice(0, 48)]),
    payload: { claimId, status, note },
  };
}

/**
 * `actorId` and `role` are deliberately absent from the body. The server derives
 * them from the signed session; a client that could name its own actor could
 * name somebody else as the approver of a cutoff.
 */
export async function submitCommand<T extends CommandType>(
  body: CommandRequestBody<T>,
): Promise<CommandResult> {
  try {
    const response = await fetch(COMMAND_ENDPOINT(body.launchId), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        type: body.type,
        launchId: body.launchId,
        idempotencyKey: body.idempotencyKey,
        payload: body.payload,
      }),
    });
    const parsed: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        error: {
          code: response.status === 401 || response.status === 403 ? "UNAUTHORIZED" : "INTERNAL",
          message: describeFailure(parsed, response.status),
        },
      };
    }
    return parsed as CommandResult;
  } catch (error) {
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message:
          "The command endpoint could not be reached. Nothing was written. " +
          (error instanceof Error ? error.message : ""),
      },
    };
  }
}

function describeFailure(parsed: unknown, status: number): string {
  if (parsed !== null && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const error = record["error"];
    if (error !== null && typeof error === "object") {
      const message = (error as Record<string, unknown>)["message"];
      if (typeof message === "string") return message;
    }
  }
  return "The command was rejected with HTTP " + String(status) + ".";
}
