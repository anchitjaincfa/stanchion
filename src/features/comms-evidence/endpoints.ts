/**
 * Every URL this workstream talks to, in one file.
 *
 * This workstream defines no API routes of its own — rule 5, and `src/app/api/**`
 * belongs to the runtime-data workstream. These paths are therefore an
 * expectation, derived from `ProjectionQuery` in the projection-reader port
 * (launchId, audience, view) and from the single command endpoint named in the
 * brief. If runtime-data settles on a different shape, this is the only file
 * that changes.
 */
import type { AudienceClass } from "../../kernel/ports/command-bus";

export const COMMS_VIEW = "comms";
export const CLIENT_VIEW = "client";
export const MEDIA_VIEW = "media";

export function projectionEndpoint(
  launchId: string,
  audience: AudienceClass,
  view: string,
): string {
  return (
    "/api/launches/" +
    encodeURIComponent(launchId) +
    "/projection?audience=" +
    encodeURIComponent(audience) +
    "&view=" +
    encodeURIComponent(view)
  );
}

export function commandEndpoint(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/commands";
}

/**
 * The guest pass is public and has no session, so it has no `AudienceClass` —
 * the port's four classes are operator, station, auditor and client. Flagged in
 * the workstream report rather than resolved by inventing a fifth.
 */
export function guestPassEndpoint(code: string): string {
  return "/api/pass/" + encodeURIComponent(code);
}
