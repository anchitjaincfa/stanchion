/**
 * The single write path.
 *
 * Feature code never touches the database and never mutates operational state
 * directly. Everything goes through a command, which is authorised, validated,
 * de-duplicated by idempotency key, appended as one or more events, and
 * projected, inside one transaction.
 */
export type Role = "operator" | "supervisor" | "auditor" | "client";

export type AudienceClass = "operator" | "station" | "auditor" | "client";

export interface CommandEnvelope<P = unknown> {
  readonly type: string;
  readonly launchId: string;
  readonly idempotencyKey: string;
  readonly payload: P;
  /** Derived server-side from the signed session. Never accepted from a request body. */
  readonly actorId?: string;
  readonly role?: Role;
}

export type CommandFailure =
  | { code: "UNAUTHORIZED"; message: string }
  | { code: "VALIDATION_FAILED"; message: string; issues?: readonly string[] }
  | { code: "IDEMPOTENCY_CONFLICT"; message: string }
  | { code: "PRECONDITION_FAILED"; message: string }
  | { code: "FROZEN"; message: string }
  | { code: "INTERNAL"; message: string };

export type CommandResult =
  | { ok: true; throughSeq: number; emitted: readonly string[]; replayed: boolean }
  | { ok: false; error: CommandFailure };

export interface CommandBus {
  execute<P>(command: CommandEnvelope<P>): Promise<CommandResult>;
}
