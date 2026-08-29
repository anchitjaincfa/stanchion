/**
 * Canonical identifiers and dimensions for the one demo launch.
 *
 * Everything here is a literal. Nothing is computed from a clock, a random
 * source, or the environment, because two resets must produce byte-identical
 * events and a byte-identical projection hash.
 *
 * Imports in `src/demo/**` are relative rather than `@/`-aliased: the
 * conformance tests run under Vitest, which has no tsconfig-path resolver in
 * this repository and no dependency may be added to give it one.
 */

/** The only tenant a demo reset is ever permitted to touch. */
export const DEMO_TENANT_ID = "tenant_cinder";
export const DEMO_TENANT_SLUG = "cinder";
export const DEMO_TENANT_NAME = "Cinder (demo)";

export const DEMO_LAUNCH_ID = "launch_cinder_rook_la_2026_08_29";
export const DEMO_LAUNCH_NAME = "Cinder x Rook — LA flagship drop";
export const DEMO_LAUNCH_CITY = "Los Angeles";
export const DEMO_LAUNCH_VENUE = "Cinder flagship, 8420 Melrose Avenue";

/**
 * Display timezone. Every instant in the stream is UTC ISO-8601; this is the
 * zone a surface should render them in. `CommandPayloads.CreateLaunch` has no
 * timezone field, so it travels as an extra key on the event payload.
 */
export const DEMO_TIMEZONE = "America/Los_Angeles";

/** Doors and close, in UTC. 10:00 and 18:00 America/Los_Angeles (UTC-7). */
export const DEMO_OPENS_AT = "2026-08-29T17:00:00.000Z";
export const DEMO_CLOSES_AT = "2026-08-30T01:00:00.000Z";

/**
 * The console headline zone state is the state of this zone. Zone state is
 * per-zone in the contract; a single headline needs a nominated zone, and the
 * gate is the one an operator means when they say "we are open".
 */
export const HEADLINE_ZONE_ID = "zone_entry";

export const VARIANT_ID = "CR-ROOK-LOW-ASHFALL";
export const LOT_A = "lot_a";
export const LOT_Q = "lot_q";

export const EXPECTED_UNITS = 420;
export const LOT_A_UNITS = 278;
export const LOT_Q_UNITS = 108;
export const RECEIVED_UNITS = LOT_A_UNITS + LOT_Q_UNITS; // 386
export const EXPECTED_UNRECEIVED_UNITS = EXPECTED_UNITS - RECEIVED_UNITS; // 34

/** CR-0001..CR-0340 hold a promise. CR-0341 checked in and never got one. */
export const PROMISE_COUNT = 340;
/** CR-0001..CR-0248 are backed by lot_a; CR-0249..CR-0340 by lot_q. */
export const LOT_A_PROMISES = 248;
export const LOT_Q_PROMISES = PROMISE_COUNT - LOT_A_PROMISES; // 92
export const GUEST_NO_PROMISE_CODE = "CR-0341";

export const CHECKED_IN = 684;
export const WITHDRAWN_UNITS = 76;

/** Wait samples, in minutes, exactly as recorded. Never averaged into one number. */
export const WAIT_SAMPLES_MIN: readonly number[] = [14, 16, 17, 18, 18, 19, 20, 21, 22, 24, 26, 29];

/** The four scrubber markers. Named because a demo needs somewhere to stand. */
export const MARKER_SEQS = {
  baseline: 358,
  crisis: 455,
  response: 471,
  frozen: 473,
} as const;

export type MarkerName = keyof typeof MARKER_SEQS;

export const MARKER_LABELS: Readonly<Record<MarkerName, string>> = {
  baseline: "Open baseline",
  crisis: "Inventory crisis",
  response: "Response executed",
  frozen: "Frozen proof",
};

export const FIXTURE_THROUGH_SEQ = MARKER_SEQS.frozen;

/** `CR-0007` for 7. The display code, not the internal identity. */
export function credentialCode(position: number): string {
  return "CR-" + String(position).padStart(4, "0");
}

/** Inverse of `credentialCode`. Returns null for anything else. */
export function credentialPosition(code: string): number | null {
  if (!/^CR-\d{4}$/.test(code)) return null;
  const n = Number.parseInt(code.slice(3), 10);
  return Number.isFinite(n) ? n : null;
}

export interface DemoActor {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  /** `Role` from the command bus, plus `system` for consequences of a command. */
  readonly role: "operator" | "supervisor" | "auditor" | "client" | "system";
}

export const ACTORS = {
  director: {
    id: "actor_maya_chen",
    name: "Maya Chen",
    title: "Launch Director",
    role: "supervisor",
  },
  safety: {
    id: "actor_dana_okafor",
    name: "Dana Okafor",
    title: "Safety Officer",
    role: "supervisor",
  },
  inventory: {
    id: "actor_ravi_patel",
    name: "Ravi Patel",
    title: "Inventory Controller",
    role: "supervisor",
  },
  planner: {
    id: "actor_sofia_marchetti",
    name: "Sofia Marchetti",
    title: "Operations Planner",
    role: "supervisor",
  },
  entryLead: {
    id: "actor_jonah_reyes",
    name: "Jonah Reyes",
    title: "Entry Lead",
    role: "operator",
  },
  lineCaptain: {
    id: "actor_elena_ortiz",
    name: "Elena Ortiz",
    title: "Line Captain",
    role: "operator",
  },
} as const satisfies Record<string, DemoActor>;

/**
 * The brand-side person who decided the quality hold. She is not a Stanchion
 * user: she appears as the approver on an event an authorised operator records.
 */
export const BRAND_QUALITY_LEAD = "Nadia Brandt, Brand Quality Lead (Cinder)";

export const CUTOFF_APPROVER_NAME = ACTORS.director.name;
export const CUTOFF_AUTHORITY = "CUTOFF_APPROVER";
