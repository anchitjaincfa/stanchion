/**
 * DIM-ICE risk register.
 *
 * DIM-ICE (Still) is a 3x3 matrix: phases Ingress / Circulation / Egress
 * against influences Design / Information / Management, run twice — once for
 * normal operation and once for emergency.
 *
 * This is a REGISTER, not an assessment and not a certificate. It records what
 * a named human identified, what they decided to do about it, and who owns it.
 * There is deliberately no aggregate score, no traffic light for the launch as
 * a whole, and no function anywhere in this module that returns "safe".
 */
import type { RiskRow } from "../../contracts/commands";
import type { Metric } from "../../kernel/ports/provenance";
import { measured } from "../../kernel/ports/provenance";

export type RiskPhase = RiskRow["phase"];
export type RiskInfluence = RiskRow["influence"];
export type RiskMode = RiskRow["mode"];
export type Residual = RiskRow["residual"];

export const RISK_PHASES: readonly RiskPhase[] = ["ingress", "circulation", "egress"];
export const RISK_INFLUENCES: readonly RiskInfluence[] = ["design", "information", "management"];
export const RISK_MODES: readonly RiskMode[] = ["normal", "emergency"];

export const PHASE_LABEL: Record<RiskPhase, string> = {
  ingress: "Ingress",
  circulation: "Circulation",
  egress: "Egress",
};

export const INFLUENCE_LABEL: Record<RiskInfluence, string> = {
  design: "Design",
  information: "Information",
  management: "Management",
};

export const PHASE_MEANING: Record<RiskPhase, string> = {
  ingress: "Arrival, queueing and admission — everything before a guest is inside.",
  circulation: "Movement and dwell once inside the controlled area.",
  egress: "Departure, both routine and under an emergency instruction.",
};

export const INFLUENCE_MEANING: Record<RiskInfluence, string> = {
  design: "The physical layout: barriers, widths, routes, sightlines.",
  information: "What people are told, when, by whom, and through which channel.",
  management: "Staffing, procedures, decisions and the authority to make them.",
};

export const REGISTER_DISCLAIMER =
  "This is a DIM-ICE risk register. It records identified hazards, decided mitigations and named owners. " +
  "It is not a certified safety assessment, it does not conclude that the launch is safe, and no figure " +
  "in it should be read as a compliance conclusion.";

export const RESIDUAL_ORDER: Record<Residual, number> = { low: 0, medium: 1, high: 2 };

export interface MatrixCell {
  readonly phase: RiskPhase;
  readonly influence: RiskInfluence;
  readonly rows: readonly RiskRow[];
  readonly blockingCount: number;
  readonly worstResidual: Residual | null;
}

export function buildMatrix(rows: readonly RiskRow[], mode: RiskMode | "all" = "all"): readonly MatrixCell[] {
  const scoped = mode === "all" ? rows : rows.filter((r) => r.mode === mode);
  const cells: MatrixCell[] = [];
  for (const phase of RISK_PHASES) {
    for (const influence of RISK_INFLUENCES) {
      const cellRows = scoped.filter((r) => r.phase === phase && r.influence === influence);
      let worst: Residual | null = null;
      for (const r of cellRows) {
        if (worst === null || RESIDUAL_ORDER[r.residual] > RESIDUAL_ORDER[worst]) worst = r.residual;
      }
      cells.push({
        phase,
        influence,
        rows: cellRows,
        blockingCount: cellRows.filter(isBlocking).length,
        worstResidual: worst,
      });
    }
  }
  return cells;
}

/**
 * Register arithmetic, shown per row so a reader can see how the rows were
 * ranked. It is severity multiplied by likelihood and nothing more: it is not a
 * probability, not a safety rating, and there is no aggregate of it.
 */
export function exposureIndex(row: RiskRow): Metric<number> {
  return measured(row.severity * row.likelihood, "DERIVED", {
    formula: "severity × likelihood = " + row.severity + " × " + row.likelihood + " = " + row.severity * row.likelihood,
    caveat:
      "Register arithmetic used to order rows. Not a probability, not a safety rating, and never summed " +
      "across the register into an overall score.",
  });
}

/** A row blocks only when it is BOTH marked as blocking AND carries a high residual. */
export function isBlocking(row: RiskRow): boolean {
  return row.blocksReadiness && row.residual === "high";
}

/** Marked as blocking, but the recorded residual does not (yet) justify it. */
export function isDisputedBlocking(row: RiskRow): boolean {
  return row.blocksReadiness && row.residual !== "high";
}

export interface RiskReadiness {
  /** False when any high-residual row is marked as blocking. */
  readonly ready: boolean;
  readonly blocking: readonly RiskRow[];
  readonly disputed: readonly RiskRow[];
  readonly counts: Readonly<Record<Residual, number>>;
  readonly note: string;
}

export function riskReadiness(rows: readonly RiskRow[]): RiskReadiness {
  const blocking = rows.filter(isBlocking);
  const disputed = rows.filter(isDisputedBlocking);
  const counts: Record<Residual, number> = { low: 0, medium: 0, high: 0 };
  for (const r of rows) counts[r.residual] += 1;
  return {
    ready: blocking.length === 0,
    blocking,
    disputed,
    counts,
    note:
      blocking.length === 0
        ? "No high-residual register row is currently marked as blocking. That is a statement about this " +
          "register only — it is not a finding that the launch is safe."
        : blocking.length + " high-residual row(s) are marked as blocking. Readiness cannot pass while " +
          "they stand: close them, or have a named owner accept and record the residual.",
  };
}

/** Rows ordered for the table: blocking first, then by residual, then by exposure. */
export function orderedRows(rows: readonly RiskRow[]): readonly RiskRow[] {
  return rows.slice().sort((a, b) => {
    const blockDelta = Number(isBlocking(b)) - Number(isBlocking(a));
    if (blockDelta !== 0) return blockDelta;
    const residualDelta = RESIDUAL_ORDER[b.residual] - RESIDUAL_ORDER[a.residual];
    if (residualDelta !== 0) return residualDelta;
    const exposureDelta = b.severity * b.likelihood - a.severity * a.likelihood;
    if (exposureDelta !== 0) return exposureDelta;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
