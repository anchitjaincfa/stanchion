/**
 * Permits and compliance checklist.
 *
 * This is a CHECKLIST, not a legal database. Every item carries the city, the
 * authority, the source document, the verification date and an instruction to
 * confirm. Where research could not verify a figure — the LA sidewalk fee, the
 * Miami fee formula, IL and FL guard licensing — the item renders as UNVERIFIED
 * with its caveat attached. It is never presented as law.
 */
import type { Metric, Measured, ProvenanceTag } from "../../kernel/ports/provenance";
import { measured } from "../../kernel/ports/provenance";
import type { PermitCityDoc } from "./reference";
import {
  COMPLIANCE,
  CONFIRM_WITH_AUTHORITY,
  GUARD_LICENSING,
  PERMITS,
  REFERENCE_VERIFIED_AS_OF,
  permitCity,
} from "./reference";
import { UNIT, fmtInt, fmtUsd } from "./units";

export type PermitFigure =
  | { readonly kind: "usd"; readonly amount: number }
  | { readonly kind: "days"; readonly amount: number }
  | { readonly kind: "text"; readonly text: string };

export function figureText(figure: PermitFigure): string {
  switch (figure.kind) {
    case "usd":
      return fmtUsd(figure.amount);
    case "days":
      return fmtInt(figure.amount) + " " + UNIT.days;
    default:
      return figure.text;
  }
}

export type PermitCategory =
  | "process"
  | "lead_time"
  | "fee"
  | "insurance"
  | "police"
  | "trigger"
  | "guidance";

export interface PermitItem {
  readonly id: string;
  readonly cityId: string;
  readonly cityLabel: string;
  readonly authority: string;
  readonly category: PermitCategory;
  readonly title: string;
  readonly detail: string;
  readonly figure: Metric<PermitFigure>;
  readonly source: string;
  readonly verifiedAsOf: string;
  readonly confirmation: string;
}

function fig(
  value: PermitFigure,
  provenance: ProvenanceTag,
  source: string,
  caveat?: string,
): Measured<PermitFigure> {
  return measured(value, provenance, { source, caveat });
}

const DOC_SOURCE = "contracts/reference/permits.json";

function item(
  city: PermitCityDoc,
  id: string,
  category: PermitCategory,
  title: string,
  detail: string,
  figure: Metric<PermitFigure>,
): PermitItem {
  return {
    id: city.id + ":" + id,
    cityId: city.id,
    cityLabel: city.label,
    authority: city.authority,
    category,
    title,
    detail,
    figure,
    source: city.authority + " — " + DOC_SOURCE,
    verifiedAsOf: PERMITS.verifiedAsOf,
    confirmation: CONFIRM_WITH_AUTHORITY,
  };
}

export function permitItemsForCity(cityId: string): readonly PermitItem[] {
  const city = permitCity(cityId);
  if (city === null) return [];
  const src = city.authority + " — " + DOC_SOURCE;
  const items: PermitItem[] = [];

  if (city.applyVia !== undefined) {
    items.push(
      item(city, "apply-via", "process", "How to apply", "Applications are filed through " + city.applyVia + ".",
        fig({ kind: "text", text: city.applyVia }, city.provenance, src)),
    );
  }
  if (city.process !== undefined) {
    items.push(
      item(city, "process", "process", "Process", city.process,
        fig({ kind: "text", text: city.process }, city.provenance, src)),
    );
  }

  if (typeof city.applicationFeeUsd === "number") {
    items.push(
      item(city, "application-fee", "fee", "Application fee", city.applicationFeeNote ?? "Application fee.",
        fig({ kind: "usd", amount: city.applicationFeeUsd }, city.provenance, src, city.applicationFeeNote)),
    );
  } else if (city.applicationFeeNote !== undefined) {
    items.push(
      item(city, "application-fee", "fee", "Application fee", city.applicationFeeNote,
        fig({ kind: "text", text: "Not published" }, "UNVERIFIED", src,
          city.applicationFeeNote + " Research could not obtain the formula; do not budget from a guess.")),
    );
  }

  for (const lt of city.leadTimes ?? []) {
    items.push(
      item(city, "lead-" + lt.permitType.toLowerCase().replace(/[^a-z0-9]+/g, "-"), "lead_time",
        "Lead time — " + lt.permitType,
        lt.note ?? "File at least " + fmtInt(lt.days) + " days before the event date.",
        fig({ kind: "days", amount: lt.days }, city.provenance, src, lt.note)),
    );
  }

  if (city.practicalGuidance !== undefined) {
    items.push(
      item(city, "practical-guidance", "guidance", "Practical lead time", city.practicalGuidance,
        fig({ kind: "text", text: "Plan earlier than the minimum" }, "INDUSTRY-PRACTICE", src,
          "Practitioner guidance, not a published requirement.")),
    );
  }

  if (city.window !== undefined) {
    items.push(
      item(city, "window-earliest", "lead_time", "Earliest filing", city.window.note,
        fig({ kind: "days", amount: city.window.earliestDays }, city.provenance, src)),
    );
    items.push(
      item(city, "window-latest", "lead_time", "Latest filing (hard cut-off)", city.window.note,
        fig({ kind: "days", amount: city.window.latestDays }, city.provenance, src,
          "Applications later than this are rejected outright.")),
    );
  }

  for (const tier of city.slidingFee ?? []) {
    items.push(
      item(city, "sliding-" + tier.daysOutFrom + "-" + tier.daysOutTo, "fee",
        "Fee — filed " + fmtInt(tier.daysOutTo) + "–" + fmtInt(tier.daysOutFrom) + " days out",
        "The fee rises as the filing date approaches. Filing early is the cheapest control you have.",
        fig({ kind: "usd", amount: tier.feeUsd }, city.provenance, src)),
    );
  }

  if (typeof city.lateFeeUsd === "number") {
    items.push(
      item(city, "late-fee", "fee", "Late filing fee", city.lateFeeNote ?? "Late filing fee.",
        fig({ kind: "usd", amount: city.lateFeeUsd }, city.provenance, src, city.lateFeeNote)),
    );
  }

  if (city.insurance !== undefined) {
    const ins = city.insurance;
    const detail =
      (ins.type ?? "General liability") + ", " + fmtUsd(ins.perOccurrenceUsd) + " per occurrence, naming " +
      ins.additionalInsured + " as additional insured." +
      (ins.exceptions !== undefined ? " Exceptions: " + ins.exceptions : "") +
      (ins.hardshipWaiver === true ? " A hardship waiver exists." : "");
    items.push(
      item(city, "insurance", "insurance", "Insurance requirement", detail,
        fig({ kind: "usd", amount: ins.perOccurrenceUsd }, city.provenance, src,
          "Per-occurrence general liability limit. Confirm the certificate wording with the authority before binding.")),
    );
  }

  if (city.policeDetail !== undefined) {
    const pd = city.policeDetail;
    for (const rate of pd.rates) {
      items.push(
        item(city, "police-" + rate.rank.toLowerCase().replace(/[^a-z0-9]+/g, "-"), "police",
          pd.programme + " — " + rate.rank,
          fmtUsd(rate.hourlyUsd) + "/hour plus " + fmtUsd(rate.adminFeeUsd) + " administrative fee (" +
            fmtInt(pd.adminFeePct) + "%).",
          fig({ kind: "usd", amount: rate.hourlyUsd }, pd.provenance, src,
            "Hourly rate before the " + fmtInt(pd.adminFeePct) + "% administrative fee.")),
      );
    }
    items.push(
      item(city, "police-threshold", "police", "When is off-duty police required?", pd.mandatoryThresholdNote,
        fig({ kind: "text", text: "No fixed attendee threshold" }, "UNVERIFIED", src, pd.mandatoryThresholdNote)),
    );
  }

  if (city.sidewalkOnly !== undefined) {
    const so = city.sidewalkOnly;
    items.push(
      item(city, "sidewalk-fee", "fee", "Sidewalk-only occupancy fee",
        so.authority + ". " + so.feeNote,
        typeof so.feeUsd === "number"
          ? fig({ kind: "usd", amount: so.feeUsd }, so.provenance, src, so.feeNote)
          : fig({ kind: "text", text: "No published figure" }, so.provenance, src,
              so.feeNote + " Research could not verify a fee schedule. Request a written quote; do not budget from an estimate.")),
    );
  }

  for (const trigger of city.triggers ?? []) {
    items.push(
      item(city, "trigger-" + trigger.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40), "trigger",
        "Permit trigger", trigger,
        fig({ kind: "text", text: "Triggers a permit" }, city.provenance, src)),
    );
  }

  for (const district of city.specialDistricts ?? []) {
    items.push(
      item(city, "district-" + district.district.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40), "lead_time",
        "Special district — " + district.district,
        "This district requires a longer lead time than the city default.",
        fig({ kind: "days", amount: district.leadTimeDays }, city.provenance, src)),
    );
  }

  if (city.additionalPermits !== undefined) {
    items.push(
      item(city, "additional-permits", "trigger", "Additional permits", city.additionalPermits,
        fig({ kind: "text", text: "May apply" }, city.provenance, src)),
    );
  }
  if (city.additionalRequirements !== undefined) {
    items.push(
      item(city, "additional-requirements", "process", "Additional requirements", city.additionalRequirements,
        fig({ kind: "text", text: "Required before issuance" }, city.provenance, src)),
    );
  }
  if (city.damageDeposit !== undefined) {
    items.push(
      item(city, "damage-deposit", "fee", "Damage deposit", city.damageDeposit,
        fig({ kind: "text", text: "Amount not published" }, "UNVERIFIED", src,
          "The deposit is required upfront but no published schedule was found. Request a determination.")),
    );
  }
  if (city.cityServices !== undefined) {
    items.push(
      item(city, "city-services", "fee", "City services billing", city.cityServices,
        fig({ kind: "text", text: "Billed on determination" }, "UNVERIFIED", src,
          "Assigned and billed on the City Administration's staffing determination. No flat published schedule exists.")),
    );
  }

  return items;
}

export const PERMIT_CITIES: readonly { readonly id: string; readonly label: string }[] =
  PERMITS.cities.map((c) => ({ id: c.id, label: c.label }));

export const PERMITS_STANDING_DISCLOSURE = PERMITS.standingDisclosure;

// ---- compliance reference -------------------------------------------------

export interface ComplianceItem {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly bullets: readonly string[];
  readonly figure: Metric<PermitFigure> | null;
  readonly provenance: ProvenanceTag;
  readonly source: string;
  readonly verifiedAsOf: string;
}

const COMPLIANCE_SOURCE = "contracts/reference/compliance.json";

export const COMPLIANCE_ITEMS: readonly ComplianceItem[] = [
  {
    id: "heat-ca",
    title: "Cal/OSHA heat illness prevention — 80°F and 95°F tiers",
    body: COMPLIANCE.heat.california.rule + ". " + COMPLIANCE.heat.california.status,
    bullets: COMPLIANCE.heat.california.requirements,
    figure: fig(
      {
        kind: "text",
        text:
          fmtInt(COMPLIANCE.heat.california.triggerTiersF[0]) + "°F shade · " +
          fmtInt(COMPLIANCE.heat.california.triggerTiersF[1]) + "°F high-heat procedures",
      },
      COMPLIANCE.heat.california.provenance,
      COMPLIANCE_SOURCE,
      "Binding in California only. It is the only enforceable numeric heat standard found in research, " +
        "which is why Stanchion uses these two tiers as its defaults everywhere — as a default, not as law " +
        "outside California.",
    ),
    provenance: COMPLIANCE.heat.california.provenance,
    source: COMPLIANCE.heat.california.rule + " — " + COMPLIANCE_SOURCE,
    verifiedAsOf: COMPLIANCE.verifiedAsOf,
  },
  {
    id: "heat-federal",
    title: "Federal OSHA heat rule — PROPOSED, not binding",
    body: COMPLIANCE.heat.federal.rule + ". " + COMPLIANCE.heat.federal.status,
    bullets: [
      "Do not model this as a requirement, do not cite it to a client as law, and do not build a gate on it.",
      "Proposed initial trigger: " + fmtInt(COMPLIANCE.heat.federal.proposedInitialTriggerF) + "°F.",
    ],
    figure: fig(
      { kind: "text", text: fmtInt(COMPLIANCE.heat.federal.proposedInitialTriggerF) + "°F proposed trigger" },
      COMPLIANCE.heat.federal.provenance,
      COMPLIANCE_SOURCE,
      "PROPOSED RULE ONLY, published in the Federal Register on 2024-08-30. Not in force.",
    ),
    provenance: COMPLIANCE.heat.federal.provenance,
    source: COMPLIANCE.heat.federal.rule + " — " + COMPLIANCE_SOURCE,
    verifiedAsOf: COMPLIANCE.verifiedAsOf,
  },
  {
    id: "ada-queue-width",
    title: "36 in clear queue pathway — industry practice, not statute",
    body:
      COMPLIANCE.accessibility.regime + " applies to " + COMPLIANCE.accessibility.appliesTo.toLowerCase() +
      " " + COMPLIANCE.accessibility.queueGuidance.accessibleLane,
    bullets: [
      COMPLIANCE.accessibility.queueGuidance.caveat,
      ...COMPLIANCE.accessibility.obligations,
      COMPLIANCE.accessibility.dataHandling,
    ],
    figure: fig(
      { kind: "text", text: fmtInt(COMPLIANCE.accessibility.queueGuidance.minClearPathwayInches) + " " + UNIT.inches },
      COMPLIANCE.accessibility.queueGuidance.provenance,
      COMPLIANCE_SOURCE,
      COMPLIANCE.accessibility.queueGuidance.caveat,
    ),
    provenance: COMPLIANCE.accessibility.queueGuidance.provenance,
    source: "ADA-compliance vendor guidance — " + COMPLIANCE_SOURCE,
    verifiedAsOf: COMPLIANCE.verifiedAsOf,
  },
  {
    id: "minors-curfew",
    title: "Minors and municipal curfew",
    body: COMPLIANCE.minors.curfew.note,
    bullets: [COMPLIANCE.minors.curfew.example, COMPLIANCE.minors.waivers],
    figure: null,
    provenance: COMPLIANCE.minors.curfew.provenance,
    source: "Municipal codes — " + COMPLIANCE_SOURCE,
    verifiedAsOf: COMPLIANCE.verifiedAsOf,
  },
  {
    id: "waivers",
    title: "Waivers — what they do not do",
    body: COMPLIANCE.waivers.criticalLimit,
    bullets: COMPLIANCE.waivers.typicalContents,
    figure: null,
    provenance: COMPLIANCE.waivers.provenance,
    source: COMPLIANCE_SOURCE,
    verifiedAsOf: COMPLIANCE.verifiedAsOf,
  },
];

export interface GuardLicensingItem {
  readonly state: string;
  readonly credential: string;
  readonly requirements: string;
  readonly figure: Metric<PermitFigure>;
  readonly source: string;
  readonly verifiedAsOf: string;
}

export const GUARD_LICENSING_ITEMS: readonly GuardLicensingItem[] = GUARD_LICENSING.map((g) => ({
  state: g.state,
  credential: g.credential,
  requirements: g.requirements,
  figure: fig(
    { kind: "text", text: g.credential },
    g.provenance,
    "contracts/reference/staffing.json",
    g.provenance === "UNVERIFIED"
      ? g.requirements + " Do not staff against this line until it is confirmed."
      : undefined,
  ),
  source: "State licensing authority — contracts/reference/staffing.json",
  verifiedAsOf: REFERENCE_VERIFIED_AS_OF,
}));
