/**
 * The media link and consent register.
 *
 * This is NOT a digital asset manager. Stanchion stores a URL, a capturer, a
 * zone, a type and a consent state. It does not hold the file, does not copy
 * it, does not transcode it, does not keep it alive, and makes no claim about
 * rights. The register exists so that when a launch report cites footage, there
 * is a record of who captured it and under what consent — nothing more.
 *
 * Two failure modes this module is written against:
 *
 *   - Treating a stored URL as evidence that footage was delivered, shared or
 *     viewed. Registering a link proves a link was registered.
 *   - Treating a consent withdrawal as a deletion. Withdrawal ADDS a record and
 *     changes the current state. The prior state, the actor and the reason all
 *     survive, because a report that cited the asset while consent was cleared
 *     is a historical fact that cannot be unmade.
 */
import type { MediaProjection } from "../../contracts/projections";
import type { ConsentState } from "../../contracts/events";
import type { MediaEvidence, MediaEvidenceEntry, MediaShareAttempt } from "./read-model";
import { dispatchStatusCopy } from "./status";

export const CONSENT_ORDER: readonly ConsentState[] = [
  "unknown",
  "restricted",
  "cleared",
  "rejected",
];

export interface ConsentCopy {
  readonly state: ConsentState;
  readonly label: string;
  readonly meaning: string;
  readonly mayIncludeInReport: boolean;
}

export const CONSENT_COPY: Readonly<Record<ConsentState, ConsentCopy>> = {
  unknown: {
    state: "unknown",
    label: "unknown",
    meaning: "No consent has been recorded. Treat as not usable until someone establishes it.",
    mayIncludeInReport: false,
  },
  restricted: {
    state: "restricted",
    label: "restricted",
    meaning: "Usable only under stated limits held outside this system. Not cleared for the report.",
    mayIncludeInReport: false,
  },
  cleared: {
    state: "cleared",
    label: "cleared",
    meaning: "A person recorded that consent was given. This is a record of a statement, not a legal opinion.",
    mayIncludeInReport: true,
  },
  rejected: {
    state: "rejected",
    label: "withdrawn or refused",
    meaning: "Consent was refused or later withdrawn. The asset must not be cited going forward.",
    mayIncludeInReport: false,
  },
};

export function mayIncludeInReport(consent: ConsentState): boolean {
  return CONSENT_COPY[consent].mayIncludeInReport;
}

/** The standing disclaimer. Rendered on the page, not buried in a tooltip. */
export const EXTERNAL_HOSTING_NOTE =
  "Every entry below is a link to an asset hosted somewhere else. Stanchion does not store the file, does not back it up, and does not preserve its availability — if the host removes it, it is gone. A registered URL is not evidence that anyone opened it.";

export const CAPTURE_TIME_UNRECORDED =
  "not recorded — the media projection carries no capture timestamp";

export const HISTORY_NOT_EXPOSED =
  "not exposed by this projection — absence here is not evidence that nothing happened";

export interface ConsentHistoryRow {
  readonly seq: number;
  readonly text: string;
  readonly actor: string;
  readonly reason: string;
}

export interface ShareAttemptRow {
  readonly seq: number;
  readonly recipient: string;
  readonly label: string;
  readonly meaning: string;
  readonly detail: string;
}

export interface MediaRow {
  readonly id: string;
  readonly url: string;
  /** Host only. Shown so a reader can see where the asset actually lives. */
  readonly host: string;
  readonly capturer: string;
  readonly capturedAt: string;
  readonly capturedAtRecorded: boolean;
  readonly zoneId: string;
  readonly mediaType: string;
  readonly consent: ConsentState;
  readonly consentLabel: string;
  readonly consentMeaning: string;
  readonly includedInReport: boolean;
  /** Set when inclusion and consent disagree. Blocks a clean report freeze. */
  readonly conflict: string | null;
  /** null means the projection exposes no trail at all. */
  readonly consentHistory: readonly ConsentHistoryRow[] | null;
  /** null means the projection exposes no share attempts at all. */
  readonly shareAttempts: readonly ShareAttemptRow[] | null;
}

export interface MediaView {
  readonly items: readonly MediaRow[];
  readonly note: string;
  readonly externalHostingNote: string;
  readonly conflicts: readonly MediaRow[];
  readonly countsByConsent: Readonly<Record<ConsentState, number>>;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "unparseable URL";
  }
}

function consentHistoryRow(entry: MediaEvidenceEntry): ConsentHistoryRow {
  const from = entry.from === null ? "no recorded state" : CONSENT_COPY[entry.from].label;
  return {
    seq: entry.seq,
    text: from + " → " + CONSENT_COPY[entry.to].label,
    actor: entry.actor === "" ? "actor not recorded" : entry.actor,
    reason: entry.reason === "" ? "no reason recorded" : entry.reason,
  };
}

function shareAttemptRow(attempt: MediaShareAttempt): ShareAttemptRow {
  const copy = dispatchStatusCopy(attempt.outcome);
  return {
    seq: attempt.seq,
    recipient: attempt.recipient === "" ? "recipient not recorded" : attempt.recipient,
    label: copy.label,
    meaning: copy.meaning,
    detail: attempt.detail,
  };
}

export function buildMediaView(
  projection: MediaProjection,
  evidence: Readonly<Record<string, MediaEvidence>> = {},
): MediaView {
  const counts: Record<ConsentState, number> = {
    unknown: 0,
    restricted: 0,
    cleared: 0,
    rejected: 0,
  };

  const items: MediaRow[] = projection.items.map((item) => {
    const extra = evidence[item.id];
    counts[item.consent] += 1;
    const copy = CONSENT_COPY[item.consent];

    let conflict: string | null = null;
    if (item.includedInReport && !copy.mayIncludeInReport) {
      conflict =
        "Cited in the launch report while consent is " +
        copy.label +
        ". Resolve this before the report is frozen; freezing it does not make the consent state go away.";
    }

    const history =
      extra === undefined || extra.consentHistory === null
        ? null
        : [...extra.consentHistory].sort((a, b) => a.seq - b.seq).map(consentHistoryRow);

    const shares =
      extra === undefined || extra.shareAttempts === null
        ? null
        : [...extra.shareAttempts].sort((a, b) => a.seq - b.seq).map(shareAttemptRow);

    const capturedAt = extra === undefined ? null : extra.capturedAt;

    return {
      id: item.id,
      url: item.url,
      host: hostOf(item.url),
      capturer: item.capturer === "" ? "not recorded" : item.capturer,
      capturedAt: capturedAt === null ? CAPTURE_TIME_UNRECORDED : capturedAt,
      capturedAtRecorded: capturedAt !== null,
      zoneId: item.zoneId === "" ? "not recorded" : item.zoneId,
      mediaType: item.mediaType === "" ? "not recorded" : item.mediaType,
      consent: item.consent,
      consentLabel: copy.label,
      consentMeaning: copy.meaning,
      includedInReport: item.includedInReport,
      conflict,
      consentHistory: history,
      shareAttempts: shares,
    };
  });

  return {
    items,
    note: projection.note,
    externalHostingNote: EXTERNAL_HOSTING_NOTE,
    conflicts: items.filter((i) => i.conflict !== null),
    countsByConsent: counts,
  };
}

/**
 * Withdrawal appends. It never rewrites or removes a prior entry, and the
 * current state is simply the last entry in the trail. Pure, so the append-only
 * property is a test and not a convention.
 */
export function appendConsentChange(
  history: readonly MediaEvidenceEntry[],
  entry: MediaEvidenceEntry,
): readonly MediaEvidenceEntry[] {
  return [...history, entry];
}

export function currentConsent(
  history: readonly MediaEvidenceEntry[],
  fallback: ConsentState = "unknown",
): ConsentState {
  if (history.length === 0) return fallback;
  let latest = history[0];
  for (const entry of history) {
    if (entry.seq >= latest.seq) latest = entry;
  }
  return latest.to;
}

/** The sentence shown on the withdrawal control, so nobody expects a delete. */
export const WITHDRAWAL_NOTE =
  "Changing consent adds a record. It does not delete the link, the prior consent state, or any report that already cited it.";
