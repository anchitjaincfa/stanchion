"use client";

/**
 * "Execute response" — one button that does five things at once.
 *
 * Because it does five things at once, it says all five before it does any of
 * them. A control that fires a compound crisis response without showing its
 * effects is how an operator finds out what happened by reading the report
 * afterwards.
 */
import { useState } from "react";
import type { ConsoleProjection } from "../../../contracts/projections";
import { useActor } from "../components/actor";
import { Dialog, Field, Problem } from "../components/chrome";
import type { CommandHandle } from "../hooks/use-command";

export function ExecuteResponse({
  snapshot,
  command,
}: {
  snapshot: ConsoleProjection;
  command: CommandHandle;
}) {
  const { actor, holds } = useActor();
  const [open, setOpen] = useState(false);
  const [holdZoneId, setHoldZoneId] = useState(snapshot.zones.length > 0 ? snapshot.zones[0].id : "");
  const [cutoffThrough, setCutoffThrough] = useState(snapshot.ledger.cutoffThrough ?? snapshot.ledger.contiguousFirmThrough ?? "");
  const [policyVersion, setPolicyVersion] = useState(String(snapshot.policyVersion + 1));
  const [confirmation, setConfirmation] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);

  const holdZone = snapshot.zones.find((zone) => zone.id === holdZoneId) ?? null;

  const submit = async (): Promise<void> => {
    setProblem(null);
    setAccepted(null);
    if (actor.name.trim() === "") {
      setProblem("A crisis response requires a named approver at this terminal.");
      return;
    }
    if (!holds("CUTOFF_APPROVER") || !holds("SAFETY_OFFICER") || !holds("POLICY_PUBLISHER")) {
      setProblem(
        "This response approves a cutoff, holds a zone and publishes a policy version. It requires CUTOFF_APPROVER, SAFETY_OFFICER and POLICY_PUBLISHER together.",
      );
      return;
    }
    if (cutoffThrough.trim() === "") {
      setProblem("Name the position the cutoff runs through.");
      return;
    }
    if (holdZoneId === "") {
      setProblem("Select the zone to hold.");
      return;
    }
    if (confirmation.trim().toUpperCase() !== "EXECUTE") {
      setProblem('Type EXECUTE to confirm. This dispatches five changes at once.');
      return;
    }
    const parsedPolicy = Number(policyVersion);
    if (!Number.isInteger(parsedPolicy) || parsedPolicy <= 0) {
      setProblem("The policy version must be a positive whole number.");
      return;
    }
    const outcome = await command.send(
      "ExecuteCrisisResponse",
      { cutoffThrough: cutoffThrough.trim(), holdZoneId, policyVersion: parsedPolicy },
      snapshot.throughSeq,
    );
    if (outcome.ok) {
      setAccepted(
        "Response executed at seq " +
          String(outcome.throughSeq) +
          ". Emitted: " +
          (outcome.emitted.length > 0 ? outcome.emitted.join(", ") : "recorded") +
          ".",
      );
      setConfirmation("");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <>
      <button type="button" className="lo-btn is-danger" onClick={() => setOpen(true)}>
        Execute response
      </button>

      <Dialog
        title="Execute crisis response"
        open={open}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="lo-btn is-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="lo-btn is-danger"
              disabled={command.inFlight}
              onClick={() => void submit()}
            >
              {command.inFlight ? "Executing…" : "Execute"}
            </button>
          </>
        }
      >
        <p className="lo-note is-strong">
          One command, five effects. Everything below happens in a single transaction; if any part
          fails, none of it occurs.
        </p>

        <ul className="lo-effects">
          <li>
            <b>1. Hold entry.</b> Zone <b>{holdZone !== null ? holdZone.label : holdZoneId}</b> moves
            to <b>hold</b>. Nobody new is admitted into it until density falls. Its current state is{" "}
            {holdZone !== null ? holdZone.state : "unknown"}.
          </li>
          <li>
            <b>2. Approve the cutoff.</b> Service is cut through <b>{cutoffThrough || "—"}</b>. The
            decision is recorded. Promises already issued beyond that position are not rewritten,
            deleted or revoked by this action.
          </li>
          <li>
            <b>3. Publish policy version {policyVersion}.</b> The prior version is superseded, never
            edited. Everything already published under version {String(snapshot.policyVersion)}{" "}
            remains historical fact.
          </li>
          <li>
            <b>4. Republish station scripts.</b> Every station moves to a new script version and its
            acknowledgement is cleared, so an unacknowledged station is visible rather than assumed.
            Current script version is {String(snapshot.stationScriptVersion)}.
          </li>
          <li>
            <b>5. Notify the affected band.</b> Messages are drafted and dispatch is attempted. A
            mock adapter accepting a message yields <i>accepted, delivery unverified</i> — never{" "}
            <i>delivered</i>. A failed attempt stays visible forever, including after a later manual
            announcement succeeds.
          </li>
        </ul>

        <div className="lo-row">
          <Field label="Zone to hold" htmlFor="lo-resp-zone">
            <select
              id="lo-resp-zone"
              value={holdZoneId}
              onChange={(event) => setHoldZoneId(event.target.value)}
            >
              {snapshot.zones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.label} ({zone.state})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Cut through position" htmlFor="lo-resp-cut">
            <input
              id="lo-resp-cut"
              value={cutoffThrough}
              onChange={(event) => setCutoffThrough(event.target.value)}
              placeholder="CR-0264"
            />
          </Field>
          <Field label="New policy version" htmlFor="lo-resp-policy">
            <input
              id="lo-resp-policy"
              inputMode="numeric"
              value={policyVersion}
              onChange={(event) => setPolicyVersion(event.target.value)}
            />
          </Field>
        </div>

        <Field
          label="Type EXECUTE to confirm"
          htmlFor="lo-resp-confirm"
          hint={
            "Approving as " +
            (actor.name === "" ? "(unnamed operator)" : actor.name) +
            (actor.icsPosition !== "" ? ", " + actor.icsPosition : "") +
            ". The recorded actor comes from the signed session on the server."
          }
        >
          <input
            id="lo-resp-confirm"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            placeholder="EXECUTE"
          />
        </Field>

        <p className="lo-note">
          This does not conclude that the launch is safe, compliant, or handled correctly. It records
          a decision a named human made, with its reason, at a recorded sequence.
        </p>

        {problem !== null ? <Problem>{problem}</Problem> : null}
        {accepted !== null ? <p className="lo-ok">{accepted}</p> : null}
      </Dialog>
    </>
  );
}
