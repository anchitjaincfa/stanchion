/**
 * Pre-allocated offline token blocks for the demo launch.
 *
 * Blocks are allocated centrally and must not overlap. A device with no
 * allocated block cannot issue offline at all: unique ids do not establish fair
 * queue order, and two devices minting the same counter is precisely the
 * failure the reconciliation screen exists to catch.
 *
 * Fixed, deterministic, and covering CR-0001..CR-0340 to match the golden
 * fixture. Nothing here is generated.
 */
import type { TokenBlock } from "./credential";

export const DEMO_TOKEN_BLOCKS: readonly TokenBlock[] = [
  { blockId: "CR-A", prefix: "CR", deviceId: "DEV-01", fromCounter: 1, toCounter: 120 },
  { blockId: "CR-B", prefix: "CR", deviceId: "DEV-02", fromCounter: 121, toCounter: 240 },
  { blockId: "CR-C", prefix: "CR", deviceId: "DEV-03", fromCounter: 241, toCounter: 340 },
  { blockId: "CR-D", prefix: "CR", deviceId: "DEV-04", fromCounter: 341, toCounter: 460 },
];

export const OFFLINE_SOP: readonly string[] = [
  "1. Confirm the device is showing its allocated block. A device with no block does not issue. Send the guest to a device that has one.",
  "2. Issue in strict counter order from the block. Never skip and never reuse, even for a spoiled token.",
  "3. Write the display code on the paper stub and read it back to the guest. The final digit is a check digit; if it does not match, the code was mis-transcribed.",
  "4. Record party size and, if requested, the accessible-lane flag. Record nothing else. No name, no document, no photograph.",
  "5. If policy requires an ID check, tick the attestation. It records that a check happened under the policy version, by you, at this point in the log. It does not record what you saw.",
  "6. Keep the paper stubs in counter order. They are the reconciliation source if the device is lost.",
  "7. On reconnection, sync the whole batch. Sync is idempotent on (device, device sequence): re-sending is safe and will not double count.",
  "8. Positions issued offline remain PROVISIONAL until reconciliation completes. Do not tell a guest they hold a position that will be honoured.",
  "9. If two devices report the same display code, both are quarantined. Do not resolve it on the line; escalate to the line captain.",
];
