/**
 * The line-cut calculator.
 *
 * It answers one question: given the units that are actually free to back new
 * promises and the bottleneck throughput, what is the last position that can be
 * served? It then names the band beyond that point and counts the guests whose
 * status would change.
 *
 * Two things it deliberately does not do:
 *
 *  1. It never multiplies inventory by throughput. They are separate
 *     constraints and a party has to satisfy both; the calculator reports which
 *     one binds.
 *  2. It never rewrites an existing promise. A party beyond the cut that
 *     already holds a firm promise is listed under `promisedBeyondCutoff` and
 *     is explicitly excluded from the status-change count. A cutoff records a
 *     decision about future service; it is not a revocation instrument.
 */

export interface QueuePosition {
  readonly credentialCode: string;
  readonly partySize: number;
  /** Already holds a firm, physically backed promise (units already reserved). */
  readonly holdsFirmPromise: boolean;
  /** Currently in an active queue state (issued/present/unlocated/admitted). */
  readonly active: boolean;
}

export interface CutoffInputs {
  /** Deterministically ordered by (queue anchor, sibling order, entry id) upstream. */
  readonly positions: readonly QueuePosition[];
  /** Physically received, inspected, saleable, unreserved units AFTER the safety buffer. */
  readonly unitsAvailableForNewPromises: number;
  /** Bottleneck rate. If a bag check sits in the path, that is the binding station. */
  readonly bottleneckPeoplePerMinute: number;
  /** close_time - now - close_cushion, in minutes. */
  readonly serviceMinutes: number;
  readonly perPersonLimit: number;
  readonly basisSeq: number;
}

export type BindingConstraint = "none" | "inventory" | "throughput" | "both";

export interface CutoffResult {
  readonly servedThrough: string | null;
  readonly servedThroughIndex: number;
  readonly bindingConstraint: BindingConstraint;
  readonly unitsCommitted: number;
  readonly unitsAvailable: number;
  readonly peopleCommitted: number;
  readonly peopleCapacity: number;
  /** Positions after the cut, in queue order. */
  readonly affectedCodes: readonly string[];
  readonly affectedBandLabel: string | null;
  readonly affectedPartyCount: number;
  readonly affectedGuestCount: number;
  /**
   * Parties beyond the cut that already hold a firm promise. Their promises
   * stand; the cutoff does not touch them.
   */
  readonly promisedBeyondCutoff: readonly string[];
  /** Guests whose published status would actually change if this cut is approved. */
  readonly statusChangeGuestCount: number;
  readonly statusChangePartyCount: number;
  readonly formula: string;
  readonly basisSeq: number;
}

export function computePeopleCapacity(
  bottleneckPeoplePerMinute: number,
  serviceMinutes: number,
): number {
  if (!Number.isFinite(bottleneckPeoplePerMinute) || bottleneckPeoplePerMinute <= 0) return 0;
  if (!Number.isFinite(serviceMinutes) || serviceMinutes <= 0) return 0;
  return Math.max(0, Math.floor(bottleneckPeoplePerMinute * serviceMinutes));
}

export const CUTOFF_FORMULA =
  "cut = last active position where (cumulative units needed for NEW promises <= units available after buffer) " +
  "AND (cumulative people <= floor(bottleneck_people_per_minute * service_minutes)). " +
  "Inventory and throughput are evaluated separately and both must hold.";

export function computeCutoff(inputs: CutoffInputs): CutoffResult {
  const peopleCapacity = computePeopleCapacity(
    inputs.bottleneckPeoplePerMinute,
    inputs.serviceMinutes,
  );
  const unitsAvailable = Math.max(0, Math.floor(inputs.unitsAvailableForNewPromises));
  const limit = Math.max(0, Math.floor(inputs.perPersonLimit));

  let cumUnits = 0;
  let cumPeople = 0;
  let lastIndex = -1;
  let binding: BindingConstraint = "none";

  for (let i = 0; i < inputs.positions.length; i += 1) {
    const position = inputs.positions[i];
    if (!position.active) {
      // A terminal party neither consumes capacity nor extends the frontier,
      // but it also must not shift anyone else's position.
      continue;
    }
    const size = Math.max(0, Math.floor(position.partySize));
    // A party that already holds a firm promise consumes no NEW units: those
    // units are already in the reserved state and are protected first.
    const unitsNeeded = position.holdsFirmPromise ? 0 : Math.min(size, limit);
    const nextUnits = cumUnits + unitsNeeded;
    const nextPeople = cumPeople + size;
    const unitsFit = nextUnits <= unitsAvailable;
    const peopleFit = nextPeople <= peopleCapacity;

    if (unitsFit && peopleFit) {
      cumUnits = nextUnits;
      cumPeople = nextPeople;
      lastIndex = i;
      continue;
    }
    binding = !unitsFit && !peopleFit ? "both" : !unitsFit ? "inventory" : "throughput";
    break;
  }

  const beyond = inputs.positions.filter((p, i) => i > lastIndex && p.active);
  const affectedCodes = beyond.map((p) => p.credentialCode);
  const promisedBeyond = beyond.filter((p) => p.holdsFirmPromise).map((p) => p.credentialCode);
  const changing = beyond.filter((p) => !p.holdsFirmPromise);

  return {
    servedThrough: lastIndex >= 0 ? inputs.positions[lastIndex].credentialCode : null,
    servedThroughIndex: lastIndex,
    bindingConstraint: binding,
    unitsCommitted: cumUnits,
    unitsAvailable,
    peopleCommitted: cumPeople,
    peopleCapacity,
    affectedCodes,
    affectedBandLabel:
      affectedCodes.length === 0
        ? null
        : affectedCodes.length === 1
          ? affectedCodes[0]
          : affectedCodes[0] + " – " + affectedCodes[affectedCodes.length - 1],
    affectedPartyCount: beyond.length,
    affectedGuestCount: beyond.reduce((sum, p) => sum + Math.max(0, Math.floor(p.partySize)), 0),
    promisedBeyondCutoff: promisedBeyond,
    statusChangePartyCount: changing.length,
    statusChangeGuestCount: changing.reduce(
      (sum, p) => sum + Math.max(0, Math.floor(p.partySize)),
      0,
    ),
    formula: CUTOFF_FORMULA,
    basisSeq: inputs.basisSeq,
  };
}
