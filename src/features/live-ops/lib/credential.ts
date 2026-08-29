/**
 * Anonymous credentials.
 *
 * A credential is identified internally as `(launchId, blockId, counter)`. It
 * is not tied to a person: no name, no document, no date of birth, no image.
 * Where a policy requires an ID check, the system records an ATTESTATION that a
 * check happened under a named policy version, by a named actor, at a recorded
 * sequence. It never records what was on the document. Storing the document is
 * how a queue-management tool quietly becomes an identity database.
 */
import type { CredentialState } from "../../../contracts/events";

// ---- Display codes --------------------------------------------------------

/**
 * The canonical code used in commands, e.g. "CR-0001". The human display code
 * appends a check digit ("CR-0001-7") so a transcribed or shouted code that was
 * mis-heard fails loudly instead of matching somebody else's credential.
 *
 * The check digit is a transcription guard, not a security control. A code is
 * not a secret and does not authorise anything on its own.
 */
export function credentialCode(blockPrefix: string, counter: number, width = 4): string {
  return blockPrefix + "-" + String(Math.max(0, Math.floor(counter))).padStart(width, "0");
}

export function checkDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    sum += body.charCodeAt(i) * (i % 2 === 0 ? 3 : 1);
  }
  return sum % 10;
}

export function displayCode(blockPrefix: string, counter: number, width = 4): string {
  const body = credentialCode(blockPrefix, counter, width);
  return body + "-" + String(checkDigit(body));
}

export interface ParsedDisplayCode {
  readonly ok: boolean;
  readonly credentialCode: string | null;
  readonly blockPrefix: string | null;
  readonly counter: number | null;
  readonly problem: "malformed" | "check_digit_mismatch" | null;
}

export function parseDisplayCode(input: string): ParsedDisplayCode {
  const trimmed = input.trim().toUpperCase();
  const match = /^([A-Z]{1,6})-(\d{1,8})-(\d)$/.exec(trimmed);
  if (match === null) {
    return { ok: false, credentialCode: null, blockPrefix: null, counter: null, problem: "malformed" };
  }
  const prefix = match[1];
  const digits = match[2];
  const supplied = Number(match[3]);
  const body = prefix + "-" + digits;
  if (checkDigit(body) !== supplied) {
    return {
      ok: false,
      credentialCode: null,
      blockPrefix: prefix,
      counter: Number(digits),
      problem: "check_digit_mismatch",
    };
  }
  return { ok: true, credentialCode: body, blockPrefix: prefix, counter: Number(digits), problem: null };
}

// ---- State machine --------------------------------------------------------

/**
 * `issued -> present -> admitted -> redeemed` is the happy path. Everything
 * else is a branch, and every branch is recorded rather than erased.
 *
 * `left` is terminal on purpose: a guest who returns is handled under the
 * published re-entry policy with a new credential. Silently reviving the old
 * one would restore a queue position the policy may not grant.
 */
const TRANSITIONS: Readonly<Record<CredentialState, readonly CredentialState[]>> = {
  issued: ["present", "left", "void", "lost", "expired", "replaced", "quarantined"],
  present: ["admitted", "left", "void", "lost", "expired", "replaced", "quarantined"],
  admitted: ["redeemed", "left", "void", "lost", "replaced", "quarantined"],
  lost: ["replaced", "void", "quarantined"],
  quarantined: ["void", "replaced"],
  redeemed: [],
  left: [],
  void: [],
  expired: [],
  replaced: [],
};

export const CREDENTIAL_TERMINAL: readonly CredentialState[] = [
  "redeemed",
  "left",
  "void",
  "expired",
  "replaced",
];

export const CREDENTIAL_STATE_MEANING: Readonly<Record<CredentialState, string>> = {
  issued: "Credential handed out. The party is in the queue but not yet seen at a station.",
  present: "Party observed at a station. Presence is recorded, not inferred.",
  admitted: "Admitted through the entry point.",
  redeemed: "Purchase completed against this credential. Terminal.",
  left: "Departure observed or declared. Terminal; a return follows the re-entry policy.",
  void: "Voided by staff with a reason. Terminal.",
  lost: "Reported lost. Recoverable only by issuing a replacement.",
  expired: "Expired under the grace period published in the governing policy. Terminal.",
  replaced: "Superseded by a replacement credential. History retained. Terminal.",
  quarantined: "Held pending reconciliation, typically a duplicate display code.",
};

export type TransitionCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly problem: "unknown_state" | "terminal" | "not_allowed" | "no_change"; readonly message: string };

export function canTransition(from: CredentialState, to: CredentialState): TransitionCheck {
  const allowed = TRANSITIONS[from];
  if (allowed === undefined) {
    return { ok: false, problem: "unknown_state", message: "Unknown credential state: " + String(from) };
  }
  if (from === to) {
    return { ok: false, problem: "no_change", message: "Credential is already " + from + "." };
  }
  if (allowed.length === 0) {
    return {
      ok: false,
      problem: "terminal",
      message: from + " is terminal. Record a new credential or a correcting entry instead.",
    };
  }
  if (!allowed.includes(to)) {
    return {
      ok: false,
      problem: "not_allowed",
      message: from + " cannot move to " + to + ". Allowed: " + allowed.join(", ") + ".",
    };
  }
  return { ok: true };
}

export function allowedTransitions(from: CredentialState): readonly CredentialState[] {
  const allowed = TRANSITIONS[from];
  return allowed === undefined ? [] : allowed;
}

// ---- Credential records ---------------------------------------------------

export interface CredentialHistoryEntry {
  readonly atSeq: number;
  readonly from: CredentialState | null;
  readonly to: CredentialState;
  readonly actorId: string;
  readonly reason: string | null;
}

export interface CredentialRecord {
  readonly launchId: string;
  readonly blockId: string;
  readonly counter: number;
  readonly code: string;
  readonly display: string;
  readonly state: CredentialState;
  readonly partySize: number;
  /** A minimal operational flag. Never a description of anybody's condition. */
  readonly accessibleLane: boolean;
  /** Set on the superseded credential when a replacement is issued. */
  readonly replacedByCode: string | null;
  readonly replacesCode: string | null;
  readonly history: readonly CredentialHistoryEntry[];
}

export interface ReplacementResult {
  readonly ok: boolean;
  readonly message: string | null;
  readonly superseded: CredentialRecord | null;
  readonly replacement: CredentialRecord | null;
}

/**
 * A replacement invalidates the old credential without erasing its history:
 * the old record keeps every entry it had and gains one more, and the new
 * record points back at what it replaced.
 */
export function replaceCredential(
  original: CredentialRecord,
  next: { readonly blockId: string; readonly counter: number; readonly blockPrefix: string },
  context: { readonly atSeq: number; readonly actorId: string; readonly reason: string },
): ReplacementResult {
  const check = canTransition(original.state, "replaced");
  if (!check.ok) {
    return { ok: false, message: check.message, superseded: null, replacement: null };
  }
  if (context.reason.trim() === "") {
    return { ok: false, message: "A replacement requires a reason.", superseded: null, replacement: null };
  }
  const newCode = credentialCode(next.blockPrefix, next.counter);
  const superseded: CredentialRecord = {
    ...original,
    state: "replaced",
    replacedByCode: newCode,
    history: [
      ...original.history,
      {
        atSeq: context.atSeq,
        from: original.state,
        to: "replaced",
        actorId: context.actorId,
        reason: context.reason,
      },
    ],
  };
  const replacement: CredentialRecord = {
    launchId: original.launchId,
    blockId: next.blockId,
    counter: next.counter,
    code: newCode,
    display: displayCode(next.blockPrefix, next.counter),
    state: "issued",
    partySize: original.partySize,
    accessibleLane: original.accessibleLane,
    replacedByCode: null,
    replacesCode: original.code,
    history: [
      {
        atSeq: context.atSeq,
        from: null,
        to: "issued",
        actorId: context.actorId,
        reason: "Replacement for " + original.code + ": " + context.reason,
      },
    ],
  };
  return { ok: true, message: null, superseded, replacement };
}

// ---- ID-check attestation -------------------------------------------------

/**
 * What a policy-required ID check leaves behind. Note what is absent: no
 * document number, no image, no name, no date of birth, no nationality.
 */
export interface IdCheckAttestation {
  readonly kind: "id_check_attestation";
  readonly credentialCode: string;
  readonly policyVersion: number;
  readonly actorId: string;
  /** Recorded launch sequence. The server stamps the wall-clock time. */
  readonly recordedAtSeq: number;
  readonly statement: string;
}

export function buildIdCheckAttestation(args: {
  readonly credentialCode: string;
  readonly policyVersion: number;
  readonly actorId: string;
  readonly recordedAtSeq: number;
}): IdCheckAttestation {
  return {
    kind: "id_check_attestation",
    credentialCode: args.credentialCode,
    policyVersion: args.policyVersion,
    actorId: args.actorId,
    recordedAtSeq: args.recordedAtSeq,
    statement:
      "Identification was checked under policy version " +
      String(args.policyVersion) +
      " by " +
      args.actorId +
      " at recorded sequence " +
      String(args.recordedAtSeq) +
      ". No identity document was recorded.",
  };
}

/** Keys that must never appear on anything the check-in surface submits. */
export const IDENTITY_DOCUMENT_FIELDS: readonly string[] = [
  "name",
  "firstName",
  "lastName",
  "fullName",
  "dob",
  "dateOfBirth",
  "documentNumber",
  "idNumber",
  "licenseNumber",
  "passportNumber",
  "nationalId",
  "image",
  "photo",
  "scan",
  "scanImage",
  "faceTemplate",
  "address",
  "disability",
  "medicalNote",
  "accommodationDetail",
];

export function findIdentityDocumentFields(value: unknown, trail = ""): readonly string[] {
  const found: string[] = [];
  const walk = (node: unknown, path: string): void => {
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, path + "[" + String(i) + "]"));
      return;
    }
    if (typeof node === "object" && node !== null) {
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        const here = path === "" ? key : path + "." + key;
        if (IDENTITY_DOCUMENT_FIELDS.includes(key)) found.push(here);
        walk(child, here);
      }
    }
  };
  walk(value, trail);
  return found;
}

// ---- Offline token blocks -------------------------------------------------

export interface TokenBlock {
  readonly blockId: string;
  readonly prefix: string;
  readonly deviceId: string;
  readonly fromCounter: number;
  readonly toCounter: number;
}

export interface BlockValidation {
  readonly ok: boolean;
  readonly overlaps: readonly string[];
  readonly invalid: readonly string[];
}

/**
 * Blocks are allocated centrally and must not overlap. A device with no
 * allocated block cannot issue offline: unique ids do not establish fair queue
 * order, and two devices minting the same counter is exactly the failure the
 * reconciliation screen exists to catch.
 */
export function validateBlockAllocation(blocks: readonly TokenBlock[]): BlockValidation {
  const overlaps: string[] = [];
  const invalid: string[] = [];
  for (const block of blocks) {
    if (block.toCounter < block.fromCounter) {
      invalid.push(block.blockId + " ends before it starts.");
    }
  }
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      const a = blocks[i];
      const b = blocks[j];
      if (a.prefix !== b.prefix) continue;
      if (a.fromCounter <= b.toCounter && b.fromCounter <= a.toCounter) {
        overlaps.push(a.blockId + " overlaps " + b.blockId + " on prefix " + a.prefix + ".");
      }
    }
  }
  return { ok: overlaps.length === 0 && invalid.length === 0, overlaps, invalid };
}

export function blockCapacity(block: TokenBlock): number {
  return Math.max(0, block.toCounter - block.fromCounter + 1);
}

// ---- Offline reconciliation ----------------------------------------------

export interface OfflineSubmission {
  readonly deviceId: string;
  /** Sync is idempotent on (deviceId, deviceSequence). */
  readonly deviceSequence: number;
  readonly display: string;
  readonly partySize: number;
}

export interface ReconciliationOutcome {
  readonly display: string;
  readonly submissions: readonly OfflineSubmission[];
  readonly resolution: "accepted" | "quarantine_both" | "duplicate_submission_ignored";
  readonly note: string;
}

/**
 * Reconcile offline-issued display codes.
 *
 * Two rules, both load-bearing:
 *  - `(deviceId, deviceSequence)` is idempotent, so a re-sent batch is not
 *    double counted.
 *  - If two DIFFERENT devices submit the same display code, QUARANTINE BOTH.
 *    Picking the first to arrive would award a queue position on the basis of
 *    which radio reconnected first.
 */
export function reconcileDisplayCodes(
  submissions: readonly OfflineSubmission[],
): readonly ReconciliationOutcome[] {
  const seenKeys = new Set<string>();
  const deduped: OfflineSubmission[] = [];
  const ignored: OfflineSubmission[] = [];
  for (const submission of submissions) {
    const key = submission.deviceId + "#" + String(submission.deviceSequence);
    if (seenKeys.has(key)) {
      ignored.push(submission);
      continue;
    }
    seenKeys.add(key);
    deduped.push(submission);
  }

  const byDisplay = new Map<string, OfflineSubmission[]>();
  for (const submission of deduped) {
    const bucket = byDisplay.get(submission.display);
    if (bucket === undefined) byDisplay.set(submission.display, [submission]);
    else bucket.push(submission);
  }

  const outcomes: ReconciliationOutcome[] = [];
  for (const [display, bucket] of byDisplay) {
    const devices = new Set(bucket.map((s) => s.deviceId));
    if (devices.size > 1) {
      outcomes.push({
        display,
        submissions: bucket,
        resolution: "quarantine_both",
        note:
          "Issued by " +
          [...devices].join(" and ") +
          ". Both credentials are quarantined pending a staff decision; the system does not pick a winner by arrival order.",
      });
      continue;
    }
    outcomes.push({
      display,
      submissions: bucket,
      resolution: "accepted",
      note: "Single issuing device. Position remains provisional until the whole batch reconciles.",
    });
  }
  for (const submission of ignored) {
    outcomes.push({
      display: submission.display,
      submissions: [submission],
      resolution: "duplicate_submission_ignored",
      note:
        "Repeat of (" +
        submission.deviceId +
        ", " +
        String(submission.deviceSequence) +
        "). Sync is idempotent on that pair, so it was not applied twice.",
    });
  }
  return outcomes;
}
