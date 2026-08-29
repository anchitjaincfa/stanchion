/**
 * Steps 5, 6 and 8: protect existing commitments, allocate new ones FIFO, and
 * derive the frontiers.
 *
 * The ordering of 5 before 6 is not a stylistic choice. Any allocation pass
 * that touches free stock before it has confirmed the backing of promises
 * already made can hand a unit to a new party that an existing party was
 * relying on.
 */
import { activeQueue, compareEntries } from "./state";
import { allocatableFreeUnits } from "./inventory";
import type { ThroughputResult } from "./throughput";
import { isActiveQueueState, type InventorySnapshot, type LedgerState, type PromiseRecord, type QueueEntry } from "./types";

export interface EvaluatedParty {
  entry: QueueEntry;
  promises: PromiseRecord[];
  units: number;
  cumulativeHeadcount: number;
  throughputCovered: boolean;
  firm: boolean;
  atRisk: boolean;
  isException: boolean;
  reasons: string[];
}

export interface Evaluation {
  parties: EvaluatedParty[];
  atRiskCodes: string[];
  atRiskReasons: Record<string, string[]>;
  firmExceptions: string[];
  contiguousFirmThrough: string | null;
  unresolvedOrder: boolean;
  unresolvedOrderReasons: string[];
}

function livePromises(state: LedgerState, entry: QueueEntry): PromiseRecord[] {
  const list = state.promisesByEntry.get(entry.entryId);
  if (!list) return [];
  return list.filter((p) => p.status === "firm" || p.status === "at_risk");
}

/**
 * WHY EVERY PROMISE ON AN IMPAIRED LOT GOES AT-RISK, NOT JUST THE ARITHMETIC
 * SHORTFALL.
 *
 * In the Cinder x Rook fixture a 76-unit withdrawal lands on `lot_q`, a
 * 108-unit pool backing 92 promises. Thirty-two units survive, so it is
 * tempting to mark only the 60 "missing" promises at risk and leave 32 firm.
 *
 * That would be a lie. The units were never serial-bound to individual guests:
 * a reservation was a claim on the pool, not on a numbered pair of shoes. The
 * system therefore CANNOT identify which 32 of the 92 are still backed, and any
 * choice it made -- earliest 32, latest 32, arbitrary 32 -- would be an
 * invention dressed as a fact.
 *
 * `at_risk` means "the backing of this promise is impaired or uncertain". It
 * does not mean "definitely unserviceable". All 92 are uncertain, so all 92 are
 * at risk, and the operator is told the truth rather than a comfortable
 * two-thirds of it. Serial-bound inventory would justify a narrower set; this
 * inventory is not serial-bound.
 */
function impairedLots(snapshot: InventorySnapshot): Set<string> {
  const impaired = new Set<string>();
  for (const lot of snapshot.lots) if (lot.impaired) impaired.add(lot.lotId);
  return impaired;
}

export function evaluate(
  state: LedgerState,
  snapshot: InventorySnapshot,
  throughput: ThroughputResult,
): Evaluation {
  const queue = activeQueue(state);
  const impaired = impairedLots(snapshot);
  const policy = state.policy;
  const allowedVariants = policy ? policy.allowedVariants : null;

  const parties: EvaluatedParty[] = [];
  const atRiskCodes: string[] = [];
  const atRiskReasons: Record<string, string[]> = {};
  const firmExceptions: string[] = [];
  const unresolvedOrderReasons: string[] = [];

  let cumulative = 0;
  for (const entry of queue) {
    cumulative += entry.partySize;
    const promises = livePromises(state, entry);
    const units = promises.reduce((a, b) => a + b.units, 0);
    const throughputCovered = throughput.known && cumulative <= throughput.remainingPeopleCapacity;
    const reasons: string[] = [];

    if (entry.quarantined) {
      reasons.push("credential_quarantined");
      unresolvedOrderReasons.push("quarantined:" + entry.credentialCode);
    }
    if (entry.provisional) {
      // Unique ids do not establish fair queue order. An offline-issued
      // position stays provisional and gets no firm position-based promise.
      reasons.push("offline_position_provisional");
      unresolvedOrderReasons.push("provisional:" + entry.credentialCode);
    }
    if (entry.reentryPending) reasons.push("reentry_pending_policy_review");

    for (const promise of promises) {
      if (impaired.has(promise.lotId)) {
        reasons.push("pool_backing_impaired:" + promise.lotId);
      }
      if (promise.explicitlyImpaired) {
        for (const r of promise.impairments) reasons.push("declared:" + r);
      }
      if (policy !== null && promise.units > policy.perPersonLimit * entry.partySize) {
        reasons.push("policy_entitlement_reduced:v" + String(policy.version));
      }
      if (
        allowedVariants !== null &&
        promise.variantGuaranteed &&
        allowedVariants.indexOf(promise.variantId) < 0
      ) {
        reasons.push("variant_no_longer_permitted:" + promise.variantId);
      }
    }

    if (promises.length > 0 && !throughputCovered) {
      reasons.push(
        throughput.known
          ? "throughput_coverage_lost"
          : "throughput_unavailable:" + String(throughput.reason),
      );
    }

    const hasPromise = promises.length > 0 && units > 0;
    const atRisk = hasPromise && reasons.length > 0;
    const isException = hasPromise && promises.some((p) => p.override);
    const firm = hasPromise && reasons.length === 0;

    // Deduplicate while preserving order.
    const uniqueReasons: string[] = [];
    for (const r of reasons) if (uniqueReasons.indexOf(r) < 0) uniqueReasons.push(r);

    parties.push({
      entry,
      promises,
      units,
      cumulativeHeadcount: cumulative,
      throughputCovered,
      firm,
      atRisk,
      isException,
      reasons: uniqueReasons,
    });

    if (atRisk) {
      atRiskCodes.push(entry.credentialCode);
      atRiskReasons[entry.credentialCode] = uniqueReasons;
    }
  }

  // Step 8. The contiguous frontier stops at the FIRST active party that is not
  // firm, AND at the first party whose promise came from an approved override.
  //
  // An override is a decision about ONE party. It is not evidence that the
  // parties before it are backed, and it is not evidence about itself either:
  // the whole point of `firm_exceptions` is that an exception is reported
  // beside the frontier rather than inside it. Walking past an override that
  // happens to sit adjacent to the frontier would let a single approval quietly
  // extend "every preceding active party is physically backed" by one position
  // -- and then omit that party from `firm_exceptions`, so nothing on any
  // surface would say an override had been used at all.
  let contiguousFirmThrough: string | null = null;
  for (const party of parties) {
    if (!party.firm || party.isException) break;
    contiguousFirmThrough = party.entry.credentialCode;
  }

  // Every approved exception is listed, wherever it sits. Its position relative
  // to the frontier never suppresses it.
  for (const party of parties) {
    if (party.isException && party.firm) firmExceptions.push(party.entry.credentialCode);
  }

  const uniqueUnresolved: string[] = [];
  for (const r of unresolvedOrderReasons) if (uniqueUnresolved.indexOf(r) < 0) uniqueUnresolved.push(r);

  return {
    parties,
    atRiskCodes,
    atRiskReasons,
    firmExceptions,
    contiguousFirmThrough,
    unresolvedOrder: uniqueUnresolved.length > 0,
    unresolvedOrderReasons: uniqueUnresolved,
  };
}

export interface ReservationIntent {
  entryId: string;
  credentialCode: string;
  entitlementPoolId: string;
  policyVersion: number;
  lotId: string;
  variantId: string;
  units: number;
  /** False means "one eligible item"; the guest wording must say so. */
  variantGuaranteed: boolean;
  from: "saleable";
  to: "reserved";
  basisSeq: number;
  conditions: string[];
  guestMessage: string;
  staffScript: string;
}

export interface WithheldParty {
  credentialCode: string;
  reason: string;
}

/**
 * Re-backing a commitment that already exists. Not a new promise: it restores
 * physical backing to a promise the ledger has already made, which is why it
 * runs before any new allocation and is NOT held back by the safety buffer or
 * by the inventory-uncertainty freeze. Freezing new promises while refusing to
 * repair old ones would punish exactly the people already let down.
 */
export interface RestorationIntent {
  promiseId: string;
  credentialCode: string;
  lotId: string;
  variantId: string;
  units: number;
  from: "saleable";
  to: "reserved";
  reason: string;
}

export interface AllocationOutcome {
  restorations: RestorationIntent[];
  intents: ReservationIntent[];
  withheld: WithheldParty[];
}

function poolRemaining(state: LedgerState, entry: QueueEntry): number {
  const pool = state.pools.get(entry.entitlementPoolId);
  if (!pool) return 0;
  let used = 0;
  for (const promise of state.promises) {
    if (promise.entitlementPoolId !== entry.entitlementPoolId) continue;
    if (promise.status === "firm" || promise.status === "at_risk") used += promise.units;
  }
  return Math.max(0, pool.maxUnits - used);
}

/**
 * Step 6. Produces INTENTS, not events. The caller turns each one into an
 * `IssuePromise` command so that the `PromiseIssued` event and the
 * `saleable -> reserved` move commit in a single transaction (step 7). If
 * either half fails, neither happens.
 */
export function allocate(
  state: LedgerState,
  snapshot: InventorySnapshot,
  throughput: ThroughputResult,
  evaluation: Evaluation,
): AllocationOutcome {
  const intents: ReservationIntent[] = [];
  const withheld: WithheldParty[] = [];
  const policy = state.policy;

  // Raw free stock, before the buffer. Restoration draws on this; new
  // commitments draw on the buffered figure below.
  const rawFreeByLot = new Map<string, number>();
  for (const lot of snapshot.lots) rawFreeByLot.set(lot.lotId, lot.counts.saleable);

  // STEP 5, second half. Impaired commitments are re-backed before a single
  // new one is considered, in queue order.
  const restorations: RestorationIntent[] = [];
  const shortfallByLot = new Map<string, number>();
  for (const lot of snapshot.lots) {
    if (lot.unmatchedPromisedUnits > 0) shortfallByLot.set(lot.lotId, lot.unmatchedPromisedUnits);
  }
  for (const party of evaluation.parties) {
    if (!party.atRisk) continue;
    for (const promise of party.promises) {
      let need = Math.min(promise.units, shortfallByLot.get(promise.lotId) ?? 0);
      if (need <= 0) continue;
      // Prefer the promise's own lot, then any lot of the same variant. Only
      // re-inspected, released, currently saleable stock qualifies: units that
      // came back from a withdrawal sit in `inspected` until re-inspection
      // releases them, and cannot back anything before then.
      const order = snapshot.lots
        .filter((l) => l.lotId === promise.lotId || l.variantId === promise.variantId)
        .sort((a, b) => (a.lotId === promise.lotId ? -1 : b.lotId === promise.lotId ? 1 : 0));
      for (const lot of order) {
        if (need <= 0) break;
        const free = rawFreeByLot.get(lot.lotId) ?? 0;
        const take = Math.min(free, need);
        if (take <= 0) continue;
        rawFreeByLot.set(lot.lotId, free - take);
        shortfallByLot.set(promise.lotId, (shortfallByLot.get(promise.lotId) ?? 0) - take);
        need -= take;
        restorations.push({
          promiseId: promise.promiseId,
          credentialCode: promise.credentialCode,
          lotId: lot.lotId,
          variantId: lot.variantId,
          units: take,
          from: "saleable",
          to: "reserved",
          reason: "restore_impaired_backing",
        });
      }
    }
  }

  const candidates = evaluation.parties
    .filter((p) => p.promises.length === 0)
    .sort((a, b) => compareEntries(a.entry, b.entry));

  if (snapshot.uncertain) {
    for (const party of candidates) {
      withheld.push({ credentialCode: party.entry.credentialCode, reason: "inventory_uncertain" });
    }
    return { restorations, intents, withheld };
  }
  if (policy === null) {
    for (const party of candidates) {
      withheld.push({ credentialCode: party.entry.credentialCode, reason: "no_governing_policy" });
    }
    return { restorations, intents, withheld };
  }
  if (!throughput.known) {
    for (const party of candidates) {
      withheld.push({ credentialCode: party.entry.credentialCode, reason: "throughput_unavailable" });
    }
    return { restorations, intents, withheld };
  }

  // Free stock per variant, AFTER the buffer, is the only pool a new commitment
  // may draw on. Existing commitments sit ahead of the buffer and are untouched.
  const restoredByVariant = new Map<string, number>();
  for (const r of restorations) {
    restoredByVariant.set(r.variantId, (restoredByVariant.get(r.variantId) ?? 0) + r.units);
  }
  const freeByVariant = new Map<string, number>();
  for (const v of snapshot.variants) {
    const afterRestoration = allocatableFreeUnits(snapshot, v.variantId) - (restoredByVariant.get(v.variantId) ?? 0);
    freeByVariant.set(v.variantId, Math.max(0, afterRestoration));
  }
  // A frozen lot backs nothing NEW, whatever every other lot did. Restoration
  // above still draws on its raw free stock: re-backing a commitment the ledger
  // already made is not a new promise.
  const freeByLot = new Map<string, number>();
  for (const lot of snapshot.lots) {
    freeByLot.set(lot.lotId, lot.frozen ? 0 : rawFreeByLot.get(lot.lotId) ?? 0);
  }

  const scarceVariants = snapshot.variants.filter((v) => v.saleable > 0).length > 1;
  const allowed = policy.allowedVariants;

  for (const party of candidates) {
    const entry = party.entry;
    if (entry.quarantined) {
      withheld.push({ credentialCode: entry.credentialCode, reason: "credential_quarantined" });
      continue;
    }
    if (entry.provisional) {
      withheld.push({ credentialCode: entry.credentialCode, reason: "offline_position_provisional" });
      continue;
    }
    if (entry.reentryPending) {
      withheld.push({ credentialCode: entry.credentialCode, reason: "reentry_pending_policy_review" });
      continue;
    }
    if (!party.throughputCovered) {
      withheld.push({ credentialCode: entry.credentialCode, reason: "beyond_remaining_throughput" });
      continue;
    }
    if (state.cutoff !== null) {
      const cutoffEntry = state.entriesByCode.get(state.cutoff.throughCredentialCode);
      if (cutoffEntry && compareEntries(entry, cutoffEntry) > 0) {
        const approved = state.overrides.some(
          (o) => o.subject === entry.credentialCode && o.grantsPromise && o.honoured,
        );
        if (!approved) {
          withheld.push({ credentialCode: entry.credentialCode, reason: "beyond_approved_cutoff" });
          continue;
        }
      }
    }

    const want = Math.min(entry.partySize * policy.perPersonLimit, poolRemaining(state, entry));
    if (want <= 0) {
      withheld.push({ credentialCode: entry.credentialCode, reason: "no_remaining_entitlement" });
      continue;
    }

    // Choose a permitted lot with enough free stock left after the buffer.
    let chosenLot: string | null = null;
    let chosenVariant: string | null = null;
    for (const lot of snapshot.lots) {
      if (allowed !== null && allowed.indexOf(lot.variantId) < 0) continue;
      const variantFree = freeByVariant.get(lot.variantId) ?? 0;
      const lotFree = freeByLot.get(lot.lotId) ?? 0;
      if (variantFree >= want && lotFree >= want) {
        chosenLot = lot.lotId;
        chosenVariant = lot.variantId;
        break;
      }
    }
    if (chosenLot === null || chosenVariant === null) {
      withheld.push({ credentialCode: entry.credentialCode, reason: "no_reservable_sku_after_buffer" });
      continue;
    }

    // If guests keep unrestricted choice among several scarce variants, no SKU
    // guarantee may be issued off an assumed product mix. A specific SKU is
    // still reserved internally; the guest wording just does not promise it.
    const variantGuaranteed = !(policy.freeVariantChoice && scarceVariants);

    freeByVariant.set(chosenVariant, (freeByVariant.get(chosenVariant) ?? 0) - want);
    freeByLot.set(chosenLot, (freeByLot.get(chosenLot) ?? 0) - want);

    intents.push({
      entryId: entry.entryId,
      credentialCode: entry.credentialCode,
      entitlementPoolId: entry.entitlementPoolId,
      policyVersion: policy.version,
      lotId: chosenLot,
      variantId: chosenVariant,
      units: want,
      variantGuaranteed,
      from: "saleable",
      to: "reserved",
      basisSeq: state.basisSeq,
      conditions: [
        "policy_version:" + String(policy.version),
        "grace_period_min:" + String(policy.promiseGracePeriodMin),
        variantGuaranteed ? "sku_guaranteed" : "eligible_item_variant_not_guaranteed",
      ],
      guestMessage: variantGuaranteed
        ? "A unit is reserved for you in this variant. Stay in line; staff will scan your code at the counter."
        : "An eligible item is reserved for you. A particular colour or size is not guaranteed.",
      staffScript: variantGuaranteed
        ? "Reserved: " + String(want) + " unit(s), lot " + chosenLot + ". Scan the code before handover."
        : "Reserved: " + String(want) + " unit(s) from lot " + chosenLot + ". Say clearly that the variant is not guaranteed.",
    });
  }

  return { restorations, intents, withheld };
}

/** Restoring impaired commitments always precedes any new allocation. */
export function restorationOrder(evaluation: Evaluation): QueueEntry[] {
  return evaluation.parties
    .filter((p) => p.atRisk)
    .map((p) => p.entry)
    .filter((e) => isActiveQueueState(e.state));
}
