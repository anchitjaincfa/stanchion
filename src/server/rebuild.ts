/**
 * Rebuilds every projection for a launch from its whole event stream.
 *
 * The append path projects incrementally, but a demo reset writes 473 events in
 * bulk and then has nothing materialised. This walks the stream once, writing a
 * snapshot on each SNAPSHOT_EVERY boundary so "state as of N" stays a bounded
 * replay afterwards, and writes the current projection for every audience class.
 */
import { PROJECTOR_VERSION } from "@/contracts/projections";
import type { OperationalEvent } from "@/contracts/events";
import { AUDIENCE_CLASSES, assertClientSafe, narrowFor } from "./audience";
import { SNAPSHOT_EVERY } from "./config";
import { buildStationContext, project } from "./projector";
import { CANONICAL_STATION, loadEvents, toEvidence } from "./event-store";

type Tx = {
  unsafe: (text: string, params?: readonly unknown[]) => Promise<unknown>;
};

function jsonText(value: unknown): string {
  return JSON.stringify(value ?? null);
}

export interface RebuildInput {
  readonly tenantId: string;
  readonly launchId: string;
  readonly nowIso: string;
  readonly fixtureGeneration: number;
  readonly events?: readonly OperationalEvent[];
}

export interface RebuildOutcome {
  readonly throughSeq: number;
  readonly eventCount: number;
  readonly snapshots: number;
}

export async function rebuildProjections(
  tx: Tx,
  input: RebuildInput,
): Promise<RebuildOutcome> {
  const events = input.events ?? (await loadEvents(input.tenantId, input.launchId));
  if (events.length === 0) {
    return { throughSeq: 0, eventCount: 0, snapshots: 0 };
  }

  // Snapshots first, walking the stream in order. Each boundary snapshot holds
  // the console state as of exactly that sequence.
  let snapshots = 0;
  let lastBoundary = 0;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event === undefined) continue;
    const seq = event.seq;
    if (Math.floor(seq / SNAPSHOT_EVERY) > Math.floor(lastBoundary / SNAPSHOT_EVERY)) {
      const upTo = events.slice(0, i + 1);
      const projectedAt = project({
        events: upTo,
        nowIso: input.nowIso,
        fixtureGeneration: input.fixtureGeneration,
      });
      await tx.unsafe(
        `insert into stanchion.launch_state_snapshot
           (tenant_id, launch_id, projector_version, seq, state)
         values ($1, $2, $3, $4, $5::jsonb)
         on conflict (tenant_id, launch_id, projector_version, seq) do nothing`,
        [input.tenantId, input.launchId, PROJECTOR_VERSION, seq, jsonText(projectedAt.console)],
      );
      snapshots += 1;
    }
    lastBoundary = seq;
  }

  const projected = project({
    events,
    nowIso: input.nowIso,
    fixtureGeneration: input.fixtureGeneration,
  });
  const throughSeq = events[events.length - 1]?.seq ?? 0;
  const evidence = toEvidence(events);
  const station = buildStationContext(projected.state, CANONICAL_STATION);

  for (const audience of AUDIENCE_CLASSES) {
    const payload = narrowFor(audience, { console: projected.console, station, evidence });
    // Same guard the append path uses: a leak rolls the transaction back rather
    // than reaching a browser.
    if (audience === "client") assertClientSafe(payload);
    await tx.unsafe(
      `insert into stanchion.launch_projection_current
         (tenant_id, launch_id, audience_class, projector_version, through_seq, state, updated_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, now())
       on conflict (tenant_id, launch_id, audience_class, projector_version)
       do update set through_seq = excluded.through_seq,
                     state = excluded.state,
                     updated_at = now()`,
      [input.tenantId, input.launchId, audience, PROJECTOR_VERSION, throughSeq, jsonText(payload)],
    );
  }

  return { throughSeq, eventCount: events.length, snapshots };
}
