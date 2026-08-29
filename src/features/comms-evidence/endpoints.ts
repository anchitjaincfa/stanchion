/**
 * Every URL this workstream talks to, in one file.
 *
 * This workstream defines no API routes of its own — rule 5, and `src/app/api/**`
 * belongs to the runtime-data workstream. These are the two routes that
 * workstream publishes, plus one it does not yet publish:
 *
 *   POST /api/launches/{id}/queries   — read one audience-narrowed payload
 *   POST /api/launches/{id}/commands  — the single write path
 *   GET  /api/pass/{code}             — EXPECTED, not yet published
 *
 * The guest pass has no route and no audience class: the port's four classes are
 * operator, station, auditor and client, and a person on a pavement is none of
 * them. The pass surface therefore degrades to an honest "we cannot show your
 * pass" until that route exists. Flagged in the workstream report rather than
 * resolved by inventing a fifth audience.
 */

export function queriesEndpoint(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/queries";
}

export function commandEndpoint(launchId: string): string {
  return "/api/launches/" + encodeURIComponent(launchId) + "/commands";
}

export function guestPassEndpoint(code: string): string {
  return "/api/pass/" + encodeURIComponent(code);
}
