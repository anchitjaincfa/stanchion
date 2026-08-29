/**
 * Readiness gates.
 *
 * The rule this module exists to enforce: readiness cannot be concluded from
 * workforce data alone. A crew that is fully rostered and briefed is not a ready
 * launch if a blocking DIM-ICE row is still open, and a risk register that is
 * clean is not a ready launch if a required role is short at 11am.
 *
 * So two of the gates are DERIVED and cannot be ticked by their owner:
 *
 *   staffing_coverage  computed from the coverage grid
 *   blocking_risks     computed from the published risk register
 *
 * Every other gate is a human assertion, and every gate that depends on one of
 * the derived gates goes red with it. `ready` is false whenever either derived
 * condition fails, regardless of what anyone ticked.
 *
 * This screen informs a go/no-go decision. It does not make one and it certifies
 * nothing.
 */
import type { RiskRow } from "../../contracts/commands";
import type { ReadinessProjection } from "../../contracts/projections";
import type { ReadinessGateSpec } from "./model";
import type { CoverageResult } from "./staffing";
import type { RoleId } from "./reference";
import { roleRef } from "./reference";

export interface EvaluatedGate extends ReadinessGateSpec {
  readonly satisfied: boolean;
  /** Why it is where it is. Rendered; never hidden behind a colour. */
  readonly reasons: readonly string[];
  /** True when the gate is computed rather than asserted. */
  readonly derived: boolean;
}

export type BlockerKind =
  | "blocking_risk"
  | "staffing_shortfall"
  | "unsatisfied_gate"
  | "gate_dependency_cycle";

export interface ReadinessBlocker {
  readonly kind: BlockerKind;
  readonly label: string;
  readonly detail: string;
  readonly owner: string | null;
}

export interface ReadinessEvaluation {
  readonly ready: boolean;
  readonly gates: readonly EvaluatedGate[];
  readonly blockers: readonly ReadinessBlocker[];
  readonly unresolvedBlockingRisks: readonly RiskRow[];
  readonly shortRoles: readonly RoleId[];
  readonly projection: ReadinessProjection;
}

export interface ReadinessInput {
  readonly gates: readonly ReadinessGateSpec[];
  readonly coverage: CoverageResult;
  readonly riskRows: readonly RiskRow[];
}

/** DIM-ICE cell label: influence against phase. */
export function dimIceLabel(row: RiskRow): string {
  const influence = row.influence.charAt(0).toUpperCase() + row.influence.slice(1);
  const phase = row.phase.charAt(0).toUpperCase() + row.phase.slice(1);
  return influence + " / " + phase;
}

export function isUnresolvedBlockingRisk(row: RiskRow): boolean {
  return row.blocksReadiness;
}

export function unresolvedBlockingRisks(rows: readonly RiskRow[]): readonly RiskRow[] {
  return rows.filter(isUnresolvedBlockingRisk);
}

interface GateState {
  satisfied: boolean;
  reasons: string[];
  derived: boolean;
}

function baseSatisfaction(
  gate: ReadinessGateSpec,
  hasBlockingRisk: boolean,
  staffingShort: boolean,
): GateState {
  if (gate.kind === "blocking_risks") {
    return {
      satisfied: !hasBlockingRisk,
      derived: true,
      reasons: hasBlockingRisk
        ? ["A risk row flagged blocksReadiness is still open on the published register."]
        : ["No open risk row is flagged as blocking readiness."],
    };
  }
  if (gate.kind === "staffing_coverage") {
    return {
      satisfied: !staffingShort,
      derived: true,
      reasons: staffingShort
        ? ["The coverage grid still shows a shortfall against the published plan."]
        : ["Every required role is covered for every hour of the published plan."],
    };
  }
  return {
    satisfied: gate.ownerAsserted,
    derived: false,
    reasons: gate.ownerAsserted
      ? [
          "Asserted by " +
            (gate.assertedBy ?? "an unnamed owner") +
            (gate.assertedAt !== null ? " at " + gate.assertedAt : "") +
            ".",
        ]
      : ["Not yet asserted by " + gate.owner + "."],
  };
}

const UNVISITED = 0;
const IN_PROGRESS = 1;

/**
 * Resolve `blockedBy` by depth-first search, taking the LEAST fixed point.
 *
 * A mutual dependency is not two satisfied gates that happen to agree; it is a
 * graph nobody can vouch for. Resolving it optimistically would let two gates
 * hold each other up and report green, so a cycle is reported as unmet and named
 * as a cycle.
 */
export function evaluateReadiness(input: ReadinessInput): ReadinessEvaluation {
  const openRisks = unresolvedBlockingRisks(input.riskRows);
  const hasBlockingRisk = openRisks.length > 0;
  const staffingShort = input.coverage.totalShortfall > 0;

  const byId = new Map<string, ReadinessGateSpec>();
  const state = new Map<string, GateState>();
  for (const gate of input.gates) {
    byId.set(gate.id, gate);
    state.set(gate.id, baseSatisfaction(gate, hasBlockingRisk, staffingShort));
  }

  const colour = new Map<string, number>();
  const settled = new Map<string, boolean>();
  const cycleGateIds = new Set<string>();

  function resolve(id: string): boolean {
    const already = settled.get(id);
    if (already !== undefined) return already;
    if (colour.get(id) === IN_PROGRESS) {
      cycleGateIds.add(id);
      return false;
    }
    const gate = byId.get(id);
    const own = state.get(id);
    if (gate === undefined || own === undefined) return false;

    colour.set(id, IN_PROGRESS);
    let ok = own.satisfied;
    for (const dependencyId of gate.blockedBy) {
      if (!byId.has(dependencyId)) {
        own.reasons.push("Depends on unknown gate " + dependencyId + ".");
        ok = false;
        continue;
      }
      if (!resolve(dependencyId)) {
        own.reasons.push("Blocked by " + dependencyId + ".");
        ok = false;
      }
    }
    if (cycleGateIds.has(id)) {
      own.reasons.push("These gates depend on each other in a cycle, so none of them can be met.");
      ok = false;
    }
    colour.set(id, UNVISITED);
    own.satisfied = ok;
    settled.set(id, ok);
    return ok;
  }

  for (const gate of input.gates) resolve(gate.id);

  // A cycle is discovered part-way through the first walk, so any member that
  // settled before the cycle was known is re-marked here.
  for (const id of cycleGateIds) {
    const own = state.get(id);
    if (own !== undefined && own.satisfied) {
      own.satisfied = false;
      own.reasons.push("These gates depend on each other in a cycle, so none of them can be met.");
    }
  }

  const gates: EvaluatedGate[] = input.gates.map((gate) => {
    const resolved = state.get(gate.id) ?? { satisfied: false, reasons: ["Not evaluated."], derived: false };
    return { ...gate, satisfied: resolved.satisfied, reasons: resolved.reasons, derived: resolved.derived };
  });

  const blockers: ReadinessBlocker[] = [];

  for (const row of openRisks) {
    blockers.push({
      kind: "blocking_risk",
      label: "Blocking risk " + row.id + " (" + dimIceLabel(row) + ")",
      detail: row.hazard + " Residual " + row.residual + ". Mitigation: " + row.mitigation,
      owner: row.owner,
    });
  }

  for (const role of input.coverage.shortRoles) {
    const row = input.coverage.rows.find((candidate) => candidate.role === role);
    blockers.push({
      kind: "staffing_shortfall",
      label: roleRef(role).label + " is short",
      detail:
        row === undefined
          ? "Short against the published plan."
          : "Worst hour is " + String(row.worstShortfall) + " under a peak requirement of " +
            String(row.peakRequired) + ". Standby pool: " + String(row.standbyPool) + ".",
      owner: null,
    });
  }

  for (const gate of gates) {
    if (cycleGateIds.has(gate.id)) {
      blockers.push({
        kind: "gate_dependency_cycle",
        label: gate.label,
        detail: "This gate sits in a dependency cycle and cannot be resolved automatically.",
        owner: gate.owner,
      });
      continue;
    }
    if (gate.blocking && !gate.satisfied && !gate.derived) {
      blockers.push({
        kind: "unsatisfied_gate",
        label: gate.label,
        detail: gate.reasons.join(" "),
        owner: gate.owner,
      });
    }
  }

  // Belt and braces. Even if a future gate set forgot to include the derived
  // gates, readiness is still false while either condition holds.
  const allBlockingSatisfied = gates.every((gate) => !gate.blocking || gate.satisfied);
  const ready = allBlockingSatisfied && !hasBlockingRisk && !staffingShort;

  return {
    ready,
    gates,
    blockers,
    unresolvedBlockingRisks: openRisks,
    shortRoles: input.coverage.shortRoles,
    projection: {
      ready,
      gates: gates.map((gate) => ({
        id: gate.id,
        label: gate.label,
        blocking: gate.blocking,
        satisfied: gate.satisfied,
        owner: gate.owner,
        evidence: gate.evidence,
        blockedBy: gate.blockedBy,
      })),
    },
  };
}
