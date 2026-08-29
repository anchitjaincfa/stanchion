"use client";

/**
 * The human sign-off on the security headcount.
 *
 * This is the control that stands between a sourced range and a number someone
 * will actually staff to. It records who decided, when, and why. It does not
 * suggest a value, it does not default to the middle of the range, and it does
 * not accept a submission without a name and an instant.
 *
 * Submitting stages a PublishStaffingPlan envelope. It does not commit anything:
 * the command bus in src/server does that, and until it has, nothing here may
 * imply the plan changed.
 */
import { useState } from "react";
import type { SecuritySignOff, StaffingRequirement } from "./model";
import { buildPublishStaffingPlan, describeEnvelope } from "./commands";

export function SignOffControl({
  launchId,
  requirements,
  signOff,
  offsetSuffix,
}: {
  launchId: string;
  requirements: readonly StaffingRequirement[];
  signOff: SecuritySignOff;
  offsetSuffix: string;
}) {
  const [guards, setGuards] = useState(String(signOff.guardsSignedOff));
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [at, setAt] = useState("");
  const [rationale, setRationale] = useState("");
  const [staged, setStaged] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const parsed = Number.parseInt(guards, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError("Enter the number of guards being signed off.");
      setStaged(null);
      return;
    }
    if (name.trim().length === 0) {
      setError("A sign-off needs the name of the person taking the decision.");
      setStaged(null);
      return;
    }
    if (at.length === 0) {
      setError("A sign-off needs the instant it was taken.");
      setStaged(null);
      return;
    }
    if (rationale.trim().length === 0) {
      setError("Record why this number rather than another. The range alone is not a reason.");
      setStaged(null);
      return;
    }
    const revised = requirements.map((requirement) =>
      requirement.role === "security"
        ? {
            ...requirement,
            count: parsed,
            rationale:
              "Signed off at " + String(parsed) + " by " + name.trim() +
              (role.trim().length > 0 ? " (" + role.trim() + ")" : "") +
              " at " + at + offsetSuffix + ". " + rationale.trim(),
          }
        : requirement,
    );
    setError(null);
    setStaged(describeEnvelope(buildPublishStaffingPlan(launchId, revised)));
  }

  return (
    <div className="wf-form">
      <p className="wf-caveat" style={{ margin: 0 }}>
        <strong>On record:</strong> {String(signOff.guardsSignedOff)} guards, signed off by{" "}
        {signOff.signedOffBy} ({signOff.signedOffRole}) at {signOff.signedOffAt}.{" "}
        {signOff.rationale}
      </p>

      <div className="wf-row-2">
        <div className="wf-field">
          <label htmlFor="wf-guards">Guards signed off</label>
          <input
            id="wf-guards"
            type="number"
            min={0}
            value={guards}
            onChange={(event) => setGuards(event.target.value)}
          />
        </div>
        <div className="wf-field">
          <label htmlFor="wf-signed-at">Signed off at ({offsetSuffix})</label>
          <input
            id="wf-signed-at"
            type="datetime-local"
            value={at}
            onChange={(event) => setAt(event.target.value)}
          />
        </div>
      </div>

      <div className="wf-row-2">
        <div className="wf-field">
          <label htmlFor="wf-signed-by">Signed off by</label>
          <input
            id="wf-signed-by"
            type="text"
            value={name}
            placeholder="Full name"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="wf-field">
          <label htmlFor="wf-signed-role">Their role</label>
          <input
            id="wf-signed-role"
            type="text"
            value={role}
            placeholder="Safety Officer"
            onChange={(event) => setRole(event.target.value)}
          />
        </div>
      </div>

      <div className="wf-field">
        <label htmlFor="wf-rationale">Why this number</label>
        <textarea
          id="wf-rationale"
          value={rationale}
          placeholder="What about this site, this crowd and this product made this the right headcount."
          onChange={(event) => setRationale(event.target.value)}
        />
      </div>

      <button type="button" className="wf-button" onClick={submit}>
        Stage sign-off
      </button>

      {error !== null ? <p className="wf-error">{error}</p> : null}

      {staged !== null ? (
        <div className="wf-staged">
          <h4>Staged, not committed</h4>
          <p>
            This is the PublishStaffingPlan envelope the sign-off produces. It becomes real when the
            command bus accepts it and returns a sequence. Note that the frozen payload carries only
            the revised requirement counts: the signatory, the instant and the rationale ride on the
            command envelope and the resulting event, not on the payload.
          </p>
          <pre>{staged}</pre>
        </div>
      ) : null}
    </div>
  );
}
