/**
 * Segment capacity.
 *
 * THE HARD RULE: capacity comes from the ONE method the planner selected, and
 * from nothing else. The three methods are not three estimates of the same
 * quantity — they answer three different questions, so an average of them
 * answers none of them. There is no code path in this file that combines
 * methods, and `tests/planning/capacity.test.ts` asserts it.
 */
import type { ZoneSpec } from "../../contracts/commands";
import type { Metric, ProvenanceTag } from "../../kernel/ports/provenance";
import { measured, unavailable } from "../../kernel/ports/provenance";
import type { CapacityMethodId, DensityBand, NfpaFactor } from "./reference";
import { CROWD_DENSITY } from "./reference";
import { SQ_FT_PER_SQ_M, UNIT, fmtDecimal, fmtInt } from "./units";

export type { CapacityMethodId } from "./reference";

export const CAPACITY_METHOD_IDS: readonly CapacityMethodId[] = [
  "fruin_sq_ft_per_person",
  "still_persons_per_sq_m",
  "nfpa_occupant_load",
];

export const NO_BLEND_RULE =
  "Capacity is computed from the one selected method. Stanchion never averages or blends methods: " +
  "Fruin, Still and NFPA answer different questions, so a blend answers none of them.";

/** What each method is actually for. Shown next to the selector. */
const METHOD_QUESTION: Record<CapacityMethodId, string> = {
  fruin_sq_ft_per_person:
    "How much floor does one queuing person need before movement degrades? Choose this for a barricaded queue you are designing to a comfort level.",
  still_persons_per_sq_m:
    "At what density does flow invert and crush risk begin? Choose this for a standing or holding area where the risk question dominates.",
  nfpa_occupant_load:
    "What occupant load would a code official calculate for this space? Choose this where an authority having jurisdiction will do the same arithmetic.",
};

const METHOD_PARAM_NOUN: Record<CapacityMethodId, string> = {
  fruin_sq_ft_per_person: "Area per person",
  still_persons_per_sq_m: "Density",
  nfpa_occupant_load: "Occupant load factor",
};

export interface MethodPresentation {
  readonly id: CapacityMethodId;
  readonly label: string;
  readonly provenance: ProvenanceTag;
  readonly source: string | null;
  readonly unitLabel: string;
  readonly paramNoun: string;
  readonly question: string;
  readonly note: string | null;
  readonly bands: readonly DensityBand[];
  readonly factors: readonly NfpaFactor[];
}

export function methodPresentation(id: CapacityMethodId): MethodPresentation {
  const doc = CROWD_DENSITY.methods[id];
  return {
    id,
    label: doc.label,
    provenance: doc.provenance,
    source: doc.source ?? null,
    unitLabel: doc.unit === "persons_per_sq_m" ? UNIT.perSqM : UNIT.perSqFt,
    paramNoun: METHOD_PARAM_NOUN[id],
    question: METHOD_QUESTION[id],
    note: doc.note ?? null,
    bands: doc.bands ?? [],
    factors: doc.factors ?? [],
  };
}

export const ALL_METHOD_PRESENTATIONS: readonly MethodPresentation[] =
  CAPACITY_METHOD_IDS.map(methodPresentation);

/**
 * The counter-intuitive fact that has to be on screen, not in a footnote:
 * between 2 and 3 persons/m2 the flow rate FALLS as density rises.
 */
export const FLOW_INVERSION_FACT = (() => {
  const still = CROWD_DENSITY.methods.still_persons_per_sq_m;
  const critical = (still.bands ?? []).find((b) => b.label === "Critical density");
  return {
    band: critical ?? null,
    headline:
      "Between 2 and 3 persons/m² the flow rate FALLS as density rises. Packing the line tighter " +
      "moves fewer people, not more.",
    source: still.source ?? "Keith Still, crowd science",
    provenance: still.provenance,
  };
})();

export interface SegmentCapacity {
  readonly zoneId: string;
  readonly label: string;
  readonly method: CapacityMethodId;
  readonly methodLabel: string;
  readonly methodProvenance: ProvenanceTag;
  readonly paramLabel: string;
  readonly capacity: Metric<number>;
  readonly exactBand: DensityBand | null;
  readonly nearestBand: DensityBand | null;
  readonly nfpaFactor: NfpaFactor | null;
}

function bandsFor(id: CapacityMethodId): readonly DensityBand[] {
  return CROWD_DENSITY.methods[id].bands ?? [];
}

export function exactBandFor(id: CapacityMethodId, param: number): DensityBand | null {
  for (const b of bandsFor(id)) if (b.value === param) return b;
  return null;
}

export function nearestBandFor(id: CapacityMethodId, param: number): DensityBand | null {
  let best: DensityBand | null = null;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const b of bandsFor(id)) {
    const delta = Math.abs(b.value - param);
    if (delta < bestDelta) {
      bestDelta = delta;
      best = b;
    }
  }
  return best;
}

export function nfpaFactorFor(param: number): NfpaFactor | null {
  const factors = CROWD_DENSITY.methods.nfpa_occupant_load.factors ?? [];
  for (const f of factors) if (f.value === param) return f;
  return null;
}

function paramLabel(id: CapacityMethodId, param: number): string {
  const unit = id === "still_persons_per_sq_m" ? UNIT.perSqM : UNIT.perSqFt;
  return fmtDecimal(param, param % 1 === 0 ? 0 : 2) + " " + unit;
}

/**
 * Capacity for one segment, from one method.
 *
 * A missing or non-positive dimension yields `unavailable`, never zero: "we did
 * not record the area" and "this segment holds nobody" are different claims.
 */
export function computeSegmentCapacity(spec: ZoneSpec): SegmentCapacity {
  const presentation = methodPresentation(spec.capacityMethod);
  const base = {
    zoneId: spec.id,
    label: spec.label,
    method: spec.capacityMethod,
    methodLabel: presentation.label,
    methodProvenance: presentation.provenance,
    paramLabel: paramLabel(spec.capacityMethod, spec.capacityParam),
    exactBand: exactBandFor(spec.capacityMethod, spec.capacityParam),
    nearestBand: nearestBandFor(spec.capacityMethod, spec.capacityParam),
    nfpaFactor: spec.capacityMethod === "nfpa_occupant_load" ? nfpaFactorFor(spec.capacityParam) : null,
  };

  if (!Number.isFinite(spec.areaSqFt) || spec.areaSqFt <= 0) {
    return {
      ...base,
      capacity: unavailable(
        "insufficient_data",
        "Usable area is not recorded for “" + spec.label + "”. Capacity cannot be computed and is not zero.",
      ),
    };
  }
  if (!Number.isFinite(spec.capacityParam) || spec.capacityParam <= 0) {
    return {
      ...base,
      capacity: unavailable(
        "insufficient_data",
        "No positive parameter selected for the " + presentation.label + " method on “" + spec.label + "”.",
      ),
    };
  }

  const areaText = fmtInt(spec.areaSqFt) + " " + UNIT.sqFt;

  // ONE method. One branch. Never a combination of branches.
  switch (spec.capacityMethod) {
    case "fruin_sq_ft_per_person": {
      const value = Math.floor(spec.areaSqFt / spec.capacityParam);
      return {
        ...base,
        capacity: measured(value, "DERIVED", {
          formula:
            "floor(usable_area_sq_ft ÷ fruin_sq_ft_per_person) = floor(" +
            areaText + " ÷ " + base.paramLabel + ") = " + fmtInt(value) + " " + UNIT.people,
          source: presentation.source ?? undefined,
          caveat: NO_BLEND_RULE,
        }),
      };
    }
    case "nfpa_occupant_load": {
      const value = Math.floor(spec.areaSqFt / spec.capacityParam);
      const factorCaveat = base.nfpaFactor?.caveat;
      return {
        ...base,
        capacity: measured(value, "DERIVED", {
          formula:
            "floor(net_area_sq_ft ÷ nfpa_occupant_load_factor) = floor(" +
            areaText + " ÷ " + base.paramLabel + ") = " + fmtInt(value) + " " + UNIT.people,
          source: presentation.source ?? undefined,
          caveat: factorCaveat ? factorCaveat + " " + NO_BLEND_RULE : NO_BLEND_RULE,
        }),
      };
    }
    case "still_persons_per_sq_m": {
      const areaSqM = spec.areaSqFt / SQ_FT_PER_SQ_M;
      const value = Math.floor(areaSqM * spec.capacityParam);
      return {
        ...base,
        capacity: measured(value, "DERIVED", {
          formula:
            "floor((usable_area_sq_ft ÷ " + SQ_FT_PER_SQ_M + " ft²/m²) × persons_per_sq_m) = floor((" +
            areaText + " ÷ " + SQ_FT_PER_SQ_M + ") × " + base.paramLabel + ") = floor(" +
            fmtDecimal(areaSqM, 1) + " " + UNIT.sqM + " × " + fmtDecimal(spec.capacityParam, 2) + ") = " +
            fmtInt(value) + " " + UNIT.people,
          source: presentation.source ?? undefined,
          caveat: NO_BLEND_RULE,
        }),
      };
    }
    default: {
      // Exhaustive: the contract's union has exactly three members.
      const impossible: never = spec.capacityMethod;
      return {
        ...base,
        capacity: unavailable("not_applicable", "Unknown capacity method: " + String(impossible)),
      };
    }
  }
}
