/**
 * Every URL this workstream talks to, in one file.
 *
 * This workstream defines no API routes of its own — rule 5, and `src/app/api/**`
 * belongs to the runtime-data workstream. These are the three routes that
 * workstream publishes:
 *
 *   POST /api/launches/{id}/queries   — read one audience-narrowed payload
 *   POST /api/launches/{id}/commands  — the single write path
 *   GET  /api/pass/{code}             — the public guest pass, keyed by opaque
 *                                        credential code. Returns
 *                                        { ok: true, pass: GuestPassProjection }
 *                                        on 200 and { ok: false, code: "NOT_FOUND" }
 *                                        on 404.
 *
 * The guest pass has no session and no audience class: the port's four classes
 * are operator, station, auditor and client, and a person on a pavement is none
 * of them. This route is its own, opaque-code-scoped, server-redacted read.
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
