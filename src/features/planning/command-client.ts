"use client";
/**
 * The write path from a planning surface.
 *
 * Features never define their own API routes. Everything goes to the one
 * generic command endpoint, and nothing is treated as committed unless the
 * server says `ok: true` — an optimistic UI mutation that is not backed by a
 * committed command result is exactly the lie this product exists to prevent.
 *
 * The idempotency key is derived from the payload rather than generated, so a
 * retry of the same intent is the same command. No wall-clock read and no random
 * source appears here, and neither could: replay has to be identical.
 */
import type { CommandResult } from "../../kernel/ports/command-bus";

/** Stable JSON: object keys in sorted order, so the same intent hashes the same. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(record[k])).join(",") + "}";
}

/** FNV-1a, 32-bit. Not a security hash; a deterministic content fingerprint. */
function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function idempotencyKey(launchId: string, type: string, payload: unknown): string {
  return launchId + ":" + type + ":" + fnv1a32(stableStringify({ launchId, type, payload }));
}

export function commandEndpoint(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/commands";
}

export async function dispatchCommand(
  launchId: string,
  type: string,
  payload: unknown,
): Promise<CommandResult> {
  const body = {
    type,
    launchId,
    idempotencyKey: idempotencyKey(launchId, type, payload),
    payload,
  };

  let response: Response;
  try {
    response = await fetch(commandEndpoint(launchId), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return {
      ok: false,
      error: {
        code: "INTERNAL",
        message: "The command endpoint could not be reached. Nothing was published.",
      },
    };
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const detail =
      parsed !== null && typeof parsed === "object" && "error" in parsed
        ? JSON.stringify((parsed as { error: unknown }).error)
        : "HTTP " + response.status;
    return {
      ok: false,
      error: {
        code: response.status === 401 || response.status === 403 ? "UNAUTHORIZED" : "INTERNAL",
        message: "The command was rejected and nothing was published. " + detail,
      },
    };
  }

  if (
    parsed !== null &&
    typeof parsed === "object" &&
    "ok" in parsed &&
    (parsed as { ok: unknown }).ok === true
  ) {
    return parsed as CommandResult;
  }

  if (parsed !== null && typeof parsed === "object" && "error" in parsed) {
    return parsed as CommandResult;
  }

  return {
    ok: false,
    error: {
      code: "INTERNAL",
      message:
        "The endpoint answered, but not with a command result. Treating this as not published rather than " +
        "assuming success.",
    },
  };
}

export type DispatchState =
  | { readonly phase: "idle" }
  | { readonly phase: "sending" }
  | { readonly phase: "committed"; readonly throughSeq: number; readonly replayed: boolean }
  | { readonly phase: "rejected"; readonly message: string };

export function describeResult(result: CommandResult): DispatchState {
  if (result.ok) {
    return { phase: "committed", throughSeq: result.throughSeq, replayed: result.replayed };
  }
  return { phase: "rejected", message: result.error.message };
}
