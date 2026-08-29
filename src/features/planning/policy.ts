/**
 * Policy: one immutable version, three renderings.
 *
 * The public rules page, the printable signage and the verbatim staff script
 * are not three documents. They are three registers of the SAME clause list,
 * derived from the structured fields of one `PolicySpec`. That is the whole
 * point: a guest who reads the sign, a guest who reads the page, and a guest
 * who is told the rule by a staff member must be hearing the same rule.
 *
 * `deriveClauses` is the single source. `buildPolicySpec` fills the contract's
 * three string arrays from it, so the published payload cannot drift. If a
 * stored spec disagrees with its own derivation, `renderingDivergence` says so
 * rather than quietly preferring one of them.
 */
import type { PolicySpec } from "../../contracts/commands";
import type { Metric } from "../../kernel/ports/provenance";
import { measured } from "../../kernel/ports/provenance";
import { COMPLIANCE } from "./reference";
import { fmtInt, fmtInstant } from "./units";

export interface PolicyClause {
  readonly id: string;
  readonly title: string;
  /** Guest-facing sentence for the public rules page. */
  readonly publicText: string;
  /** Short line for printed signage. Read at distance, in daylight, in a hurry. */
  readonly signageText: string;
  /** Verbatim staff script. Said out loud, so it is written the way it is said. */
  readonly scriptText: string;
  readonly note?: string;
}

export interface PolicyDraft {
  readonly version: number;
  readonly supersedes?: number;
  readonly perPersonLimit: number;
  readonly idCheckRequired: boolean;
  readonly wristbandRequired: boolean;
  readonly minorsPolicy: string;
  readonly reentryPolicy: string;
  readonly resalePolicy: string;
  readonly weatherPolicy: string;
  readonly promiseGracePeriodMin: number;
}

const CAL_OSHA = COMPLIANCE.heat.california;
const ADA_QUEUE = COMPLIANCE.accessibility.queueGuidance;

function unitWord(limit: number): string {
  return limit === 1 ? "one item" : fmtInt(limit) + " items";
}

/**
 * The clause list. Everything downstream is a projection of this.
 */
export function deriveClauses(draft: PolicyDraft): readonly PolicyClause[] {
  const clauses: PolicyClause[] = [];

  clauses.push({
    id: "limit",
    title: "Purchase limit",
    publicText:
      "Limit " + unitWord(draft.perPersonLimit) + " per person. The limit is the same for everyone in the " +
      "line and it does not change during the day.",
    signageText: "LIMIT " + fmtInt(draft.perPersonLimit) + " PER PERSON",
    scriptText:
      "The limit is " + unitWord(draft.perPersonLimit) + " per person. It is the same for everyone and I " +
      "cannot change it. Asking again will not change it either.",
  });

  clauses.push({
    id: "position",
    title: "Your position in the line",
    publicText:
      "A position in the line is a forecast, not a guarantee. It becomes a firm promise only when there is " +
      "stock physically set aside for it, and you will be told clearly when that happens. If you leave the " +
      "line you have " + fmtInt(draft.promiseGracePeriodMin) + " minutes to return before your position is released.",
    signageText: "A PLACE IN LINE IS NOT A GUARANTEE · " + fmtInt(draft.promiseGracePeriodMin) + " MIN GRACE IF YOU STEP OUT",
    scriptText:
      "Right now your place in line is a forecast, not a promise. If it becomes a firm promise I will tell " +
      "you, and I will tell you just as clearly if it stops being one. If you step out you have " +
      fmtInt(draft.promiseGracePeriodMin) + " minutes to come back.",
    note: "This clause exists because the difference between a forecast and a commitment is the product's central claim.",
  });

  if (draft.idCheckRequired) {
    clauses.push({
      id: "identity",
      title: "ID check",
      publicText:
        "Photo ID is checked at the door and matched to your wristband. We look at it, we do not photograph " +
        "it, scan it or store it, and no identity document is recorded anywhere in our system.",
      signageText: "PHOTO ID CHECKED AT THE DOOR · NOT SCANNED, NOT STORED",
      scriptText:
        "I need to see photo ID and match it to your wristband. I am only looking — I am not scanning it, " +
        "photographing it or writing anything down from it.",
    });
  } else {
    clauses.push({
      id: "identity",
      title: "ID check",
      publicText: "No ID check is in force for this launch.",
      signageText: "NO ID CHECK",
      scriptText: "There is no ID check today.",
    });
  }

  if (draft.wristbandRequired) {
    clauses.push({
      id: "wristband",
      title: "Wristband",
      publicText:
        "Your wristband is your place in the line. It cannot be transferred, and a cut, swapped or damaged " +
        "wristband is void. Tell a member of crew immediately if yours is damaged.",
      signageText: "WRISTBAND = YOUR PLACE · NOT TRANSFERABLE",
      scriptText:
        "The wristband is your place in the line. It is not transferable, and if it is cut or swapped it is " +
        "void. If it gets damaged, tell me straight away rather than at the door.",
    });
  }

  clauses.push({
    id: "minors",
    title: "Under 18s",
    publicText: draft.minorsPolicy,
    signageText: "UNDER 18? SEE THE RULES FOR CURFEW AND GUARDIAN REQUIREMENTS",
    scriptText:
      "For anyone under 18: " + draft.minorsPolicy + " If you are not sure, ask me before you join the line " +
      "rather than at the door.",
    note:
      COMPLIANCE.minors.curfew.note + " Example: " + COMPLIANCE.minors.curfew.example + ". " +
      COMPLIANCE.minors.waivers,
  });

  clauses.push({
    id: "reentry",
    title: "Leaving and re-entering",
    publicText: draft.reentryPolicy,
    signageText: "RE-ENTRY: SEE THE RULES BEFORE YOU STEP OUT",
    scriptText: "On leaving and coming back: " + draft.reentryPolicy,
  });

  clauses.push({
    id: "resale",
    title: "Resale",
    publicText: draft.resalePolicy,
    signageText: "NO RESALE ON SITE",
    scriptText: "On resale: " + draft.resalePolicy,
  });

  clauses.push({
    id: "weather",
    title: "Weather and heat",
    publicText:
      draft.weatherPolicy + " Shade and water are provided from " + fmtInt(CAL_OSHA.triggerTiersF[0]) +
      "°F, and additional heat procedures start at " + fmtInt(CAL_OSHA.triggerTiersF[1]) + "°F.",
    signageText:
      "WATER AND SHADE FROM " + fmtInt(CAL_OSHA.triggerTiersF[0]) + "°F · HEAT PROCEDURES FROM " +
      fmtInt(CAL_OSHA.triggerTiersF[1]) + "°F",
    scriptText:
      draft.weatherPolicy + " If you feel unwell in the heat, tell any member of crew immediately — you " +
      "will not lose your place for stepping out to cool down.",
    note:
      CAL_OSHA.rule + " (" + CAL_OSHA.provenance + "): " + CAL_OSHA.status + " The federal OSHA heat rule is " +
      COMPLIANCE.heat.federal.provenance + " and is not binding.",
  });

  clauses.push({
    id: "accessible",
    title: "Accessible route",
    publicText:
      "There is a signed accessible queue and entrance. Tell any member of crew and they will route you to " +
      "it. You do not have to explain why, and we do not record a reason.",
    signageText: "ACCESSIBLE ENTRANCE — ASK ANY CREW MEMBER",
    scriptText:
      "We have an accessible route. If you need it, I will walk you to it. You do not need to tell me why " +
      "and I am not writing anything down about it.",
    note:
      "Clear pathway default " + fmtInt(ADA_QUEUE.minClearPathwayInches) + " in (" + ADA_QUEUE.provenance +
      "). " + ADA_QUEUE.caveat,
  });

  return clauses;
}

/**
 * Build the contract payload. The three arrays are filled from one clause list,
 * so the public page, the signage and the script cannot disagree.
 */
export function buildPolicySpec(draft: PolicyDraft): PolicySpec {
  const clauses = deriveClauses(draft);
  return {
    version: draft.version,
    supersedes: draft.supersedes,
    perPersonLimit: draft.perPersonLimit,
    idCheckRequired: draft.idCheckRequired,
    wristbandRequired: draft.wristbandRequired,
    minorsPolicy: draft.minorsPolicy,
    reentryPolicy: draft.reentryPolicy,
    resalePolicy: draft.resalePolicy,
    weatherPolicy: draft.weatherPolicy,
    promiseGracePeriodMin: draft.promiseGracePeriodMin,
    publicRules: clauses.map((c) => c.publicText),
    signageLines: clauses.map((c) => c.signageText),
    staffScript: clauses.map((c) => c.scriptText),
  };
}

export function draftFromSpec(spec: PolicySpec): PolicyDraft {
  return {
    version: spec.version,
    supersedes: spec.supersedes,
    perPersonLimit: spec.perPersonLimit,
    idCheckRequired: spec.idCheckRequired,
    wristbandRequired: spec.wristbandRequired,
    minorsPolicy: spec.minorsPolicy,
    reentryPolicy: spec.reentryPolicy,
    resalePolicy: spec.resalePolicy,
    weatherPolicy: spec.weatherPolicy,
    promiseGracePeriodMin: spec.promiseGracePeriodMin,
  };
}

export interface RenderingDivergence {
  readonly register: "publicRules" | "signageLines" | "staffScript";
  readonly index: number;
  readonly stored: string;
  readonly derived: string;
}

/**
 * A stored spec should be exactly what its own clause list derives. Divergence
 * means a register was edited in isolation, which is the failure this design
 * exists to prevent.
 */
export function renderingDivergence(spec: PolicySpec): readonly RenderingDivergence[] {
  const clauses = deriveClauses(draftFromSpec(spec));
  const out: RenderingDivergence[] = [];
  const registers: readonly ["publicRules" | "signageLines" | "staffScript", readonly string[], readonly string[]][] = [
    ["publicRules", spec.publicRules, clauses.map((c) => c.publicText)],
    ["signageLines", spec.signageLines, clauses.map((c) => c.signageText)],
    ["staffScript", spec.staffScript, clauses.map((c) => c.scriptText)],
  ];
  for (const [register, stored, derived] of registers) {
    const length = Math.max(stored.length, derived.length);
    for (let i = 0; i < length; i += 1) {
      const s = stored[i] ?? "";
      const d = derived[i] ?? "";
      if (s !== d) out.push({ register, index: i, stored: s, derived: d });
    }
  }
  return out;
}

/**
 * Publication metadata.
 *
 * NOTE ON THE CONTRACT: `PolicySpec` carries `version` and `supersedes` but no
 * effective time and no approver. Those live on the emitted
 * `PolicyVersionPublished` event (`recordedAt`, `approvedBy`, `authority`), so
 * a surface that has to display them needs this wrapper alongside the spec.
 */
export interface PublishedPolicy {
  readonly spec: PolicySpec;
  readonly effectiveAt: string;
  readonly approver: string;
  readonly approverRole: string;
  readonly authority: "POLICY_PUBLISHER";
  readonly publishedAtSeq: number | null;
}

export function policyHeadline(published: PublishedPolicy): string {
  const supersedes = published.spec.supersedes;
  return (
    "Version " + published.spec.version +
    (supersedes === undefined ? " — the first published version" : " — supersedes version " + supersedes) +
    ", effective " + fmtInstant(published.effectiveAt)
  );
}

export function perPersonLimitMetric(spec: PolicySpec): Metric<number> {
  return measured(spec.perPersonLimit, "OBSERVED", {
    source: "Published policy version " + spec.version,
    caveat:
      "A commercial limit set by the brand and the agency, published as policy version " + spec.version +
      ". It is not a legal maximum.",
  });
}

export function gracePeriodMetric(spec: PolicySpec): Metric<number> {
  return measured(spec.promiseGracePeriodMin, "OBSERVED", {
    source: "Published policy version " + spec.version,
    caveat: "Operational grace period from the published policy, not a statutory period.",
  });
}
