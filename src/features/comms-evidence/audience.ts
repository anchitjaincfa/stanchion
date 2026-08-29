/**
 * The audience snapshot.
 *
 * "Product limits change. Nobody tells the back of the line." A broadcast that
 * says it went to "positions 301-340" is worthless six hours later, because the
 * queue moved and the segment that phrase resolves to is not the segment that
 * was approved. So membership is resolved ONCE, at the moment of approval, and
 * frozen into the approved record.
 *
 * CONTRACT FRICTION, flagged rather than worked around: `ApproveBroadcastDraft`
 * carries `{ audience: string; body: string }` and nothing else — there is no
 * field for the resolved membership, and no field for the basis sequence at
 * which it was resolved. The snapshot is therefore serialised into `audience`
 * under an explicit, versioned prefix so it round-trips losslessly and so a
 * reader can tell a snapshot from a free-text label. Decoding is tolerant: a
 * plain string stays a plain string and is reported as an UNSNAPSHOTTED
 * audience rather than being silently dressed up as one.
 */

export type AudienceSegmentKind =
  | "position_band"
  | "all_checked_in"
  | "crew"
  | "brand"
  | "venue";

export interface AudienceSegmentDef {
  readonly kind: AudienceSegmentKind;
  readonly label: string;
  readonly description: string;
  /** Whether membership resolves to a list of credential codes. */
  readonly enumerable: boolean;
}

export const AUDIENCE_SEGMENTS: readonly AudienceSegmentDef[] = [
  {
    kind: "position_band",
    label: "Position band",
    description:
      "A contiguous run of queue positions, resolved to the credential codes standing in it right now.",
    enumerable: true,
  },
  {
    kind: "all_checked_in",
    label: "Everyone checked in",
    description: "Every party recorded as checked in at the basis sequence below.",
    enumerable: true,
  },
  {
    kind: "crew",
    label: "Crew",
    description: "Rostered crew on shift. Membership comes from the roster, not the queue.",
    enumerable: false,
  },
  {
    kind: "brand",
    label: "Brand",
    description: "The client's named contacts. Stanchion holds no contact details for them.",
    enumerable: false,
  },
  {
    kind: "venue",
    label: "Venue",
    description: "Venue and security management for this site.",
    enumerable: false,
  },
];

export function audienceSegmentDef(kind: AudienceSegmentKind): AudienceSegmentDef {
  for (const def of AUDIENCE_SEGMENTS) {
    if (def.kind === kind) return def;
  }
  return AUDIENCE_SEGMENTS[0];
}

export interface AudienceSnapshot {
  readonly kind: AudienceSegmentKind;
  /** Human label as shown at approval time, e.g. "positions CR-0301 to CR-0340". */
  readonly label: string;
  /** Recorded sequence the membership was read at. Never a wall-clock time. */
  readonly basisSeq: number;
  /**
   * Size at the basis sequence. `null` when the segment is not enumerable or
   * the projection could not supply it — never 0 as a stand-in for unknown.
   */
  readonly size: number | null;
  /** Resolved members, frozen. Empty for non-enumerable segments. */
  readonly members: readonly string[];
  /**
   * False when the list is partial, truncated, or was unavailable. A partial
   * list is still evidence; pretending it is complete is not.
   */
  readonly membersComplete: boolean;
  /** The approver as stated at the console. The server-derived actor is authoritative. */
  readonly capturedBy: string;
}

const PREFIX = "stanchion.audience.v1:";

/**
 * Used when the projection could not report a recorded sequence to anchor the
 * snapshot to. It is a stated absence, not a sequence: nothing may compare it,
 * order by it, or treat it as position zero.
 */
export const UNANCHORED_BASIS_SEQ = -1;

/** Serialised with a fixed key order so the same snapshot always encodes identically. */
export function encodeAudienceSnapshot(snapshot: AudienceSnapshot): string {
  const canonical = {
    kind: snapshot.kind,
    label: snapshot.label,
    basisSeq: snapshot.basisSeq,
    size: snapshot.size,
    members: [...snapshot.members],
    membersComplete: snapshot.membersComplete,
    capturedBy: snapshot.capturedBy,
  };
  return PREFIX + JSON.stringify(canonical);
}

function readString(source: Record<string, unknown>, key: string): string | null {
  const v = source[key];
  return typeof v === "string" ? v : null;
}

function readFiniteNumber(source: Record<string, unknown>, key: string): number | null {
  const v = source[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function isSegmentKind(v: string): v is AudienceSegmentKind {
  for (const def of AUDIENCE_SEGMENTS) {
    if (def.kind === v) return true;
  }
  return false;
}

/**
 * Returns null for anything that is not a v1 snapshot, including a free-text
 * audience written by an older client. Callers must handle null by saying so.
 */
export function decodeAudienceSnapshot(raw: string): AudienceSnapshot | null {
  if (!raw.startsWith(PREFIX)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(PREFIX.length));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const source = parsed as Record<string, unknown>;

  const kindRaw = readString(source, "kind");
  if (kindRaw === null || !isSegmentKind(kindRaw)) return null;
  const label = readString(source, "label");
  const basisSeq = readFiniteNumber(source, "basisSeq");
  if (label === null || basisSeq === null) return null;

  const rawMembers = source["members"];
  const members: string[] = [];
  if (Array.isArray(rawMembers)) {
    for (const m of rawMembers) {
      if (typeof m === "string") members.push(m);
    }
  }
  const capturedBy = readString(source, "capturedBy");

  return {
    kind: kindRaw,
    label,
    basisSeq,
    size: readFiniteNumber(source, "size"),
    members,
    membersComplete: source["membersComplete"] === true,
    capturedBy: capturedBy === null ? "" : capturedBy,
  };
}

/** What to show when the audience string carried no snapshot. */
export const UNSNAPSHOTTED_AUDIENCE_NOTE =
  "No membership snapshot was recorded with this broadcast, so who it was addressed to at approval time cannot be reconstructed.";

export function describeAudience(raw: string): {
  readonly label: string;
  readonly snapshot: AudienceSnapshot | null;
  readonly note: string;
} {
  const snapshot = decodeAudienceSnapshot(raw);
  if (snapshot === null) {
    return { label: raw, snapshot: null, note: UNSNAPSHOTTED_AUDIENCE_NOTE };
  }
  const sizeText =
    snapshot.size === null
      ? "size not resolved"
      : snapshot.size + (snapshot.size === 1 ? " party" : " parties");
  const anchor =
    snapshot.basisSeq === UNANCHORED_BASIS_SEQ
      ? "not anchored to a recorded sequence"
      : "frozen at seq " + snapshot.basisSeq;
  const completeness = snapshot.membersComplete
    ? "membership " + anchor
    : "partial membership, " + anchor;
  return {
    label: snapshot.label,
    snapshot,
    note: sizeText + " — " + completeness,
  };
}
