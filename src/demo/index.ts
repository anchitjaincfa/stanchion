/**
 * The demo fixture's public surface.
 *
 * Other workstreams should import from here rather than reaching into a file,
 * so the internals can move without breaking anyone.
 *
 *   resetDemoTenant   the whole reset, driven through one injected exec
 *   generateFixture   the 473-event timeline
 *   markerState       an independent restatement of what the fixture claims
 *   GOLDEN_MARKERS    the four marker states, written out as literals
 */
export {
  ACTORS,
  CHECKED_IN,
  CUTOFF_APPROVER_NAME,
  CUTOFF_AUTHORITY,
  DEMO_CLOSES_AT,
  DEMO_LAUNCH_CITY,
  DEMO_LAUNCH_ID,
  DEMO_LAUNCH_NAME,
  DEMO_LAUNCH_VENUE,
  DEMO_OPENS_AT,
  DEMO_TENANT_ID,
  DEMO_TENANT_NAME,
  DEMO_TENANT_SLUG,
  DEMO_TIMEZONE,
  EXPECTED_UNITS,
  EXPECTED_UNRECEIVED_UNITS,
  FIXTURE_THROUGH_SEQ,
  GUEST_NO_PROMISE_CODE,
  HEADLINE_ZONE_ID,
  LOT_A,
  LOT_A_PROMISES,
  LOT_A_UNITS,
  LOT_Q,
  LOT_Q_PROMISES,
  LOT_Q_UNITS,
  MARKER_LABELS,
  MARKER_SEQS,
  PROMISE_COUNT,
  RECEIVED_UNITS,
  VARIANT_ID,
  WAIT_SAMPLES_MIN,
  WITHDRAWN_UNITS,
  credentialCode,
  credentialPosition,
  type DemoActor,
  type MarkerName,
} from "./constants";

export {
  CUTOFF_CODE,
  FORECAST_BASIS_455,
  IMPAIRMENT_REASONING,
  fixtureThrough,
  generateFixture,
  type FixtureEvent,
} from "./fixture";

export { canonicalJson, digest, fnv1a64 } from "./hash";

export {
  guestPassState,
  markerState,
  type MarkerComms,
  type MarkerInventory,
  type MarkerState,
} from "./marker-state";

export {
  GOLDEN_MARKERS,
  GOLDEN_MARKER_ORDER,
  GOLDEN_NO_PROMISE_CODE,
  type GoldenMarker,
} from "./golden";

export {
  DEFAULT_RESET_COOLDOWN_SECONDS,
  DEMO_RESET_LOCK_KEYS,
  DEMO_RESET_TABLES,
  demoFixtureDigest,
  demoMarkerDigest,
  isDemoTenant,
  resetDemoTenant,
  seedDemoTenant,
  type DemoExec,
  type DemoResetOptions,
  type DemoResetOutcome,
  type DemoResetRefusal,
  type DemoResetSuccess,
} from "./seed";

export {
  POLICY_V1,
  POLICY_V2,
  READINESS_GATES,
  RISK_ROWS,
  STAFFING_REQUIREMENTS,
  STANDBY_REQUIREMENTS,
  STATIONS,
  ZONES,
  buildCrewRoster,
  type CrewShift,
  type ReadinessGate,
  type StaffingRequirement,
} from "./plan-data";
