/**
 * The crew roster: shifts, statuses, standby, replacements and attestations.
 *
 * Two things this table refuses to do.
 *
 * It does not present a certification as verified. Stanchion never contacts a
 * licensing authority, so every attestation is rendered with the disclosure of
 * how it was obtained. A bare "BSIS G-4419862" in a cell would read as a checked
 * fact; it is a string somebody typed.
 *
 * It does not overwrite a name when someone fails to show. The replacement is a
 * record with a who, a when and an approver, and the failed shift stays on the
 * roster, because the period the launch ran short-handed is the part an insurer
 * will ask about.
 */
import type { CrewRoster } from "./model";
import { STATUS_LABEL } from "./model";
import {
  REQUIRED_ATTESTATION_BY_ROLE,
  attestationDisclosure,
  effectiveVerificationStatus,
  findAttestationGaps,
  findShiftConflicts,
} from "./roster";
import { roleRef } from "./reference";
import { hourLabel, dayLabel } from "./time";
import { titleCase } from "./format";
import { BackfillControl } from "./backfill-control";

export function CrewRosterTable({ roster }: { roster: CrewRoster }) {
  const conflicts = findShiftConflicts(roster.shifts);
  const conflictShiftIds = new Set<string>();
  for (const conflict of conflicts) {
    conflictShiftIds.add(conflict.shiftA);
    conflictShiftIds.add(conflict.shiftB);
  }

  return (
    <>
      <div className="wf-scroll">
        <table className="wf-table">
          <thead>
            <tr>
              <th>Shift</th>
              <th>Role</th>
              <th>Person</th>
              <th>Call</th>
              <th>End</th>
              <th>Zone</th>
              <th>Cover</th>
              <th>Status</th>
              <th className="wf-wrap">Record</th>
            </tr>
          </thead>
          <tbody>
            {roster.shifts.map((shift) => {
              const reference = roleRef(shift.role);
              return (
                <tr key={shift.id}>
                  <td>{shift.id}</td>
                  <td>
                    {reference.label}
                    {reference.safetyRole ? <span className="wf-safety-flag">SAFETY</span> : null}
                  </td>
                  <td>{shift.person}</td>
                  <td>{hourLabel(shift.callTime)}</td>
                  <td>{hourLabel(shift.endTime)}</td>
                  <td>{shift.zoneId ?? "—"}</td>
                  <td>
                    {shift.standby ? (
                      <span className="wf-standby-flag">STANDBY</span>
                    ) : (
                      "Primary"
                    )}
                  </td>
                  <td>
                    <span className={"wf-status wf-status-" + shift.status}>
                      {STATUS_LABEL[shift.status]}
                    </span>
                  </td>
                  <td className="wf-wrap">
                    {shift.backfilledForShiftId !== null ? (
                      <span className="wf-attest-note">
                        Promoted from standby to cover {shift.backfilledForShiftId}.
                      </span>
                    ) : null}
                    {conflictShiftIds.has(shift.id) ? (
                      <span className="wf-attest-note wf-attest-bad">
                        Overlaps another live shift for this person.
                      </span>
                    ) : null}
                    {shift.note !== undefined ? (
                      <span className="wf-attest-note">{shift.note}</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="wf-caveat">
        Shifts are half-open windows. A shift ending at 14:00 and one beginning at 14:00 are a
        handover, not a double booking; only genuine overlap is flagged. Times are venue-local on{" "}
        {dayLabel(roster.shifts.length > 0 ? roster.shifts[0].callTime : "")}.
      </p>

      {conflicts.length > 0 ? (
        <ul className="wf-alerts" style={{ marginTop: "12px" }}>
          {conflicts.map((conflict) => (
            <li key={conflict.shiftA + conflict.shiftB} className="wf-alert-hard">
              <b>{conflict.person}</b> is double-booked. {conflict.detail}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

export function AttestationsTable({ roster, asOf }: { roster: CrewRoster; asOf: string }) {
  const personName = new Map<string, string>();
  for (const shift of roster.shifts) personName.set(shift.personId, shift.person);

  const gaps = findAttestationGaps(roster, REQUIRED_ATTESTATION_BY_ROLE, asOf);

  return (
    <>
      <div className="wf-scroll">
        <table className="wf-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Attestation</th>
              <th>Asserted identifier</th>
              <th>Jurisdiction</th>
              <th>Status</th>
              <th>Recorded by</th>
              <th>Expires</th>
              <th className="wf-wrap">What this actually means</th>
            </tr>
          </thead>
          <tbody>
            {roster.attestations.map((attestation) => {
              const status = effectiveVerificationStatus(attestation, asOf);
              const bad = status === "expired" || status === "rejected";
              const soft = status === "self_attested";
              return (
                <tr key={attestation.id}>
                  <td>{personName.get(attestation.personId) ?? attestation.personId}</td>
                  <td>{attestation.label}</td>
                  <td>{attestation.assertedIdentifier ?? "none supplied"}</td>
                  <td>{attestation.jurisdiction ?? "—"}</td>
                  <td className={bad ? "wf-attest-bad" : soft ? "wf-attest-warning" : undefined}>
                    {titleCase(status)}
                  </td>
                  <td>{attestation.verifiedBy ?? "—"}</td>
                  <td className={bad ? "wf-attest-bad" : undefined}>
                    {attestation.expiresAt !== null ? dayLabel(attestation.expiresAt) : "not stated"}
                  </td>
                  <td className="wf-wrap">
                    <span className="wf-attest-note">
                      {attestationDisclosure(attestation, asOf)}
                      {attestation.note !== undefined ? " " + attestation.note : ""}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="wf-caveat">
        Every row above is <strong>self-asserted or manually recorded</strong>. Stanchion does not
        query the California Bureau of Security and Investigative Services, any state licensing
        register, or any training provider, and it never will on this data path. The strongest status
        available is that a named supervisor recorded sighting the credential. Expiry is evaluated
        against {asOf}, the launch instant, not against the time this page was opened.
      </p>

      {gaps.length > 0 ? (
        <ul className="wf-alerts" style={{ marginTop: "12px" }}>
          {gaps.map((gap) => (
            <li key={gap.personId + gap.role} className="wf-alert-hard">
              <b>
                {gap.person} &mdash; {roleRef(gap.role).label}
              </b>{" "}
              {gap.detail} This is a prompt to check with the person before doors, not a finding that
              they are unqualified.
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

export function BackfillRecords({ roster }: { roster: CrewRoster }) {
  if (roster.backfills.length === 0) {
    return (
      <p className="wf-empty">
        No standby has been called in. When one is, the failed shift stays on the roster and the
        replacement is recorded beside it with its approver.
      </p>
    );
  }
  return (
    <div className="wf-scroll">
      <table className="wf-table">
        <thead>
          <tr>
            <th>Record</th>
            <th>Role</th>
            <th>Replaced</th>
            <th>Standby called</th>
            <th>Approved by</th>
            <th>Approved at</th>
            <th className="wf-wrap">Reason</th>
            <th>Sequence</th>
          </tr>
        </thead>
        <tbody>
          {roster.backfills.map((record) => (
            <tr key={record.id}>
              <td>{record.id}</td>
              <td>{roleRef(record.role).label}</td>
              <td>
                {record.replacedPerson} ({record.replacedShiftId})
              </td>
              <td>
                {record.standbyPerson} ({record.standbyShiftId})
              </td>
              <td>{record.approvedBy}</td>
              <td>{record.approvedAt}</td>
              <td className="wf-wrap">{record.reason}</td>
              <td>{record.recordedAtSeq !== null ? String(record.recordedAtSeq) : "staged"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CrewRosterSection({
  roster,
  asOf,
  launchId,
}: {
  roster: CrewRoster;
  asOf: string;
  launchId: string;
}) {
  return (
    <>
      <CrewRosterTable roster={roster} />

      <section className="wf-section">
        <h2>Certification attestations</h2>
        <p className="wf-note">
          What crew members have told us they hold, and how much checking sits behind each claim.
        </p>
        <AttestationsTable roster={roster} asOf={asOf} />
      </section>

      <section className="wf-section">
        <h2>Standby backfill</h2>
        <p className="wf-note">
          Calling a standby in creates a replacement record, not an edit. The shift that failed stays
          visible, so the report can say how long the launch ran a role short and who authorised the
          cover.
        </p>
        <BackfillControl roster={roster} launchId={launchId} />
        <div style={{ marginTop: "16px" }}>
          <BackfillRecords roster={roster} />
        </div>
      </section>
    </>
  );
}
