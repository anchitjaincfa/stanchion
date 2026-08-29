/**
 * A `ReplaySource` backed by the golden fixture fold.
 *
 * Used in two places and nowhere else:
 *
 *  - the unit tests, which must be able to ask "what was true at 471?" without
 *    a database;
 *  - a branch preview, where the runtime projection endpoint does not exist
 *    yet. The surface renders, and it says in plain words at the top of the
 *    page that it is reading a local fixture rather than a live projection. A
 *    report that silently looks live when it is not would be exactly the kind
 *    of document this product exists to make impossible.
 */
import type {
  AsOfRequest,
  ReplaySnapshot,
  ReplaySource,
  ReportVersionRecord,
  SnapshotEnvelope,
} from "../projection-source";
import { findForbiddenFields } from "../projection-source";
import {
  FIRST_SEQ,
  FIXTURE_REPORT_VERSIONS,
  HEAD_SEQ,
  goldenClientAsOf,
  goldenConsoleAsOf,
  goldenStationAsOf,
} from "./timeline";
import { PROJECTOR_VERSION } from "../../../contracts/projections";

function snapshotFor(request: AsOfRequest): ReplaySnapshot {
  if (request.audience === "client") {
    return { kind: "client", audience: "client", state: goldenClientAsOf(request.seq) };
  }
  if (request.audience === "station") {
    return { kind: "station", audience: "station", state: goldenStationAsOf(request.seq) };
  }
  return { kind: "console", audience: request.audience, state: goldenConsoleAsOf(request.seq) };
}

export function createFixtureSource(): ReplaySource {
  return {
    async asOf(request: AsOfRequest): Promise<SnapshotEnvelope> {
      const snapshot = snapshotFor(request);
      const forbidden = findForbiddenFields(request.audience, snapshot.state);
      if (forbidden.length > 0) {
        throw new Error(
          "Fixture produced restricted field(s) for the client audience: " + forbidden.join(", "),
        );
      }
      const bounded = Math.max(0, Math.min(HEAD_SEQ, Math.floor(request.seq)));
      return {
        projectorVersion: PROJECTOR_VERSION,
        throughSeq: bounded,
        requestedSeq: request.seq,
        snapshot,
        origin: "local-fixture",
      };
    },
    async reportVersions(): Promise<readonly ReportVersionRecord[]> {
      return FIXTURE_REPORT_VERSIONS.map((v) => ({
        version: v.version,
        basisSeq: v.basisSeq,
        projectorVersion: v.projectorVersion,
        frozenAtSeq: v.frozenAtSeq,
        frozenAt: v.frozenAt,
        signatory: v.signatory,
        authority: v.authority,
        reason: v.reason,
        supersedes: v.supersedes,
        contentDigest: v.contentDigest,
      }));
    },
    async headSeq(): Promise<number> {
      return HEAD_SEQ;
    },
    async firstSeq(): Promise<number> {
      return FIRST_SEQ;
    },
  };
}

/**
 * Live first, fixture second.
 *
 * The API is tried once; if the projection endpoint is not reachable the
 * fixture answers and every envelope it returns is stamped `local-fixture`, so
 * the origin travels with the data instead of being decided by the page.
 */
export function createFallbackSource(primary: ReplaySource, fallback: ReplaySource): ReplaySource {
  return {
    async asOf(request: AsOfRequest): Promise<SnapshotEnvelope> {
      try {
        return await primary.asOf(request);
      } catch {
        return await fallback.asOf(request);
      }
    },
    async reportVersions(launchId: string): Promise<readonly ReportVersionRecord[]> {
      try {
        const live = await primary.reportVersions(launchId);
        if (live.length > 0) return live;
        return await fallback.reportVersions(launchId);
      } catch {
        return await fallback.reportVersions(launchId);
      }
    },
    async headSeq(launchId: string): Promise<number> {
      try {
        const head = await primary.headSeq(launchId);
        if (head > 0) return head;
        return await fallback.headSeq(launchId);
      } catch {
        return await fallback.headSeq(launchId);
      }
    },
    async firstSeq(launchId: string): Promise<number> {
      try {
        return await primary.firstSeq(launchId);
      } catch {
        return await fallback.firstSeq(launchId);
      }
    },
  };
}
