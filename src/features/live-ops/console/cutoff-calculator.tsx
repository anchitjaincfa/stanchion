"use client";

/**
 * The line-cut calculator and the cutoff approval.
 *
 * Two constraints, evaluated separately: the units genuinely free to back new
 * promises, and the people the bottleneck station can still process before
 * close. A party has to satisfy both, and the result names which one binds.
 * Inventory is never multiplied by throughput.
 *
 * The approval gate is deliberate friction. A cutoff is a decision that changes
 * what hundreds of people are told, so it needs a named person, the
 * CUTOFF_APPROVER authority and a reason before the command is dispatched — and
 * even then it records a decision rather than rewriting a promise. Parties
 * beyond the cut who already hold a firm promise are listed and excluded from
 * the change count.
 */
import { useMemo, useState } from "react";
import type { ConsoleProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { useActor } from "../components/actor";
import { Dialog, Field, Problem, ProvenanceChip } from "../components/chrome";
import type { CommandHandle } from "../hooks/use-command";
import { computeCutoff, type CutoffResult } from "../lib/cutoff";
import { buildQueueModel, counterFromCode } from "../lib/queue-model";
import { CLOSE_CUSHION_MINUTES, THROUGHPUT_METHODS } from "../lib/reference";

const BINDING_TEXT: Record<CutoffResult["bindingConstraint"], string> = {
  none: "Neither constraint binds within the modelled queue. Every modelled position fits.",
  inventory: "INVENTORY binds. There are not enough free units to back the next position.",
  throughput: "THROUGHPUT binds. The bottleneck cannot process the next position before close.",
  both: "BOTH bind at the same position. Units and throughput run out together.",
};

function toInt(value: string, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.floor(parsed) : fallback;
}

export function CutoffCalculator({
  snapshot,
  open,
  onClose,
  command,
}: {
  snapshot: ConsoleProjection;
  open: boolean;
  onClose: () => void;
  command: CommandHandle;
}) {
  const { actor, holds } = useActor();

  const saleable = snapshot.inventory.byState.saleable ?? 0;
  const bufferMetric = snapshot.ledger.safetyBuffer;
  const bufferKnown = isMeasured(bufferMetric);

  const defaultPrefix =
    snapshot.ledger.contiguousFirmThrough !== null
      ? snapshot.ledger.contiguousFirmThrough.split("-")[0]
      : "CR";
  const defaultLast = isMeasured(snapshot.checkedIn) ? snapshot.checkedIn.value : 0;

  const [prefix, setPrefix] = useState(defaultPrefix);
  const [firstCounter, setFirstCounter] = useState("1");
  const [lastCounter, setLastCounter] = useState(String(defaultLast));
  const [assumedPartySize, setAssumedPartySize] = useState("1");
  const [perPersonLimit, setPerPersonLimit] = useState("1");
  const [bufferOverride, setBufferOverride] = useState(bufferKnown ? String(bufferMetric.value) : "");
  const [methodId, setMethodId] = useState("bag_check_magnetometer");
  const [serviceMinutes, setServiceMinutes] = useState("60");
  const [reason, setReason] = useState("");
  const [confirmedAuthority, setConfirmedAuthority] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);

  const method = THROUGHPUT_METHODS.find((candidate) => candidate.id === methodId) ?? THROUGHPUT_METHODS[0];
  const buffer = bufferOverride.trim() === "" ? null : toInt(bufferOverride, 0);

  const model = useMemo(
    () =>
      buildQueueModel({
        codePrefix: prefix,
        firstCounter: toInt(firstCounter, 1),
        lastCounter: toInt(lastCounter, 0),
        codeWidth: 4,
        contiguousFirmThrough: snapshot.ledger.contiguousFirmThrough,
        firmExceptions: snapshot.ledger.firmExceptions,
        atRisk: snapshot.ledger.atRisk,
        assumedPartySize: toInt(assumedPartySize, 1),
      }),
    [prefix, firstCounter, lastCounter, assumedPartySize, snapshot.ledger],
  );

  const result = useMemo(
    () =>
      computeCutoff({
        positions: model.positions,
        unitsAvailableForNewPromises: Math.max(0, saleable - (buffer ?? 0)),
        // The configured LOWER bound is used, never the optimistic figure.
        bottleneckPeoplePerMinute: method.low,
        serviceMinutes: toInt(serviceMinutes, 0),
        perPersonLimit: toInt(perPersonLimit, 1),
        basisSeq: snapshot.throughSeq,
      }),
    [model, saleable, buffer, method, serviceMinutes, perPersonLimit, snapshot.throughSeq],
  );

  const submit = async (): Promise<void> => {
    setProblem(null);
    setAccepted(null);
    if (result.servedThrough === null) {
      setProblem(
        "The model serves nobody. That is not a cutoff position; it is a stop. Escalate before recording anything.",
      );
      return;
    }
    if (actor.name.trim() === "") {
      setProblem("A cutoff requires a named approver at this terminal.");
      return;
    }
    if (!holds("CUTOFF_APPROVER")) {
      setProblem("ApproveCutoff requires the CUTOFF_APPROVER authority.");
      return;
    }
    if (!confirmedAuthority) {
      setProblem("Confirm that you are approving this cutoff under that authority.");
      return;
    }
    if (reason.trim() === "") {
      setProblem("A cutoff requires a reason. It is the sentence the report will show.");
      return;
    }
    if (buffer === null) {
      setProblem(
        "The safety buffer is unavailable and was not entered. Approving a cutoff against an unknown buffer would be publishing false precision.",
      );
      return;
    }
    const outcome = await command.send(
      "ApproveCutoff",
      { throughCredentialCode: result.servedThrough, reason: reason.trim() },
      snapshot.throughSeq,
    );
    if (outcome.ok) {
      setAccepted(
        "Cutoff recorded at seq " +
          String(outcome.throughSeq) +
          (outcome.replayed ? " (replay of an identical command)." : "."),
      );
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <Dialog
      title="Line cut — last position that can be served"
      open={open}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="lo-btn is-ghost" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="lo-btn is-primary"
            disabled={command.inFlight}
            onClick={() => void submit()}
          >
            {command.inFlight ? "Recording…" : "Approve cutoff through " + (result.servedThrough ?? "—")}
          </button>
        </>
      }
    >
      <div className="lo-row">
        <Field label="Units free for new promises" hint="Saleable minus the safety buffer. Nothing else counts.">
          <input value={String(Math.max(0, saleable - (buffer ?? 0)))} readOnly />
        </Field>
        <Field
          label="Safety buffer"
          htmlFor="lo-cut-buffer"
          hint={
            bufferKnown ? (
              <>
                <ProvenanceChip tag={bufferMetric.provenance} /> from the ledger projection.
              </>
            ) : (
              "The ledger did not publish a buffer. Enter one explicitly; it is not assumed to be zero."
            )
          }
        >
          <input
            id="lo-cut-buffer"
            inputMode="numeric"
            value={bufferOverride}
            onChange={(event) => setBufferOverride(event.target.value)}
            placeholder="units"
          />
        </Field>
        <Field label="Saleable on hand" hint="Physically received, inspected, released, unreserved.">
          <input value={String(saleable)} readOnly />
        </Field>
      </div>

      <div className="lo-row">
        <Field label="Bottleneck station" htmlFor="lo-cut-method">
          <select id="lo-cut-method" value={methodId} onChange={(event) => setMethodId(event.target.value)}>
            {THROUGHPUT_METHODS.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.label} ({String(candidate.low)}–{String(candidate.high)}/min)
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Service minutes"
          htmlFor="lo-cut-minutes"
          hint={
            "close_time − now − close_cushion. Cushion default " +
            String(CLOSE_CUSHION_MINUTES.value) +
            " min, tagged " +
            CLOSE_CUSHION_MINUTES.provenance +
            "."
          }
        >
          <input
            id="lo-cut-minutes"
            inputMode="numeric"
            value={serviceMinutes}
            onChange={(event) => setServiceMinutes(event.target.value)}
          />
        </Field>
        <Field label="Per-person limit" htmlFor="lo-cut-limit" hint="From the governing policy version.">
          <input
            id="lo-cut-limit"
            inputMode="numeric"
            value={perPersonLimit}
            onChange={(event) => setPerPersonLimit(event.target.value)}
          />
        </Field>
      </div>

      <div className="lo-row">
        <Field label="Code prefix" htmlFor="lo-cut-prefix">
          <input id="lo-cut-prefix" value={prefix} onChange={(event) => setPrefix(event.target.value)} />
        </Field>
        <Field label="First position" htmlFor="lo-cut-first">
          <input
            id="lo-cut-first"
            inputMode="numeric"
            value={firstCounter}
            onChange={(event) => setFirstCounter(event.target.value)}
          />
        </Field>
        <Field label="Last position" htmlFor="lo-cut-last">
          <input
            id="lo-cut-last"
            inputMode="numeric"
            value={lastCounter}
            onChange={(event) => setLastCounter(event.target.value)}
          />
        </Field>
        <Field label="Assumed party size" htmlFor="lo-cut-party">
          <input
            id="lo-cut-party"
            inputMode="numeric"
            value={assumedPartySize}
            onChange={(event) => setAssumedPartySize(event.target.value)}
          />
        </Field>
      </div>

      <p className="lo-note">
        <ProvenanceChip tag="ESTIMATE" /> {model.assumption}
      </p>

      <div className="lo-frontiers">
        <article className="lo-frontier is-firm">
          <h3>Served through</h3>
          <div className={"lo-value" + (result.servedThrough === null ? " is-absent" : "")}>
            {result.servedThrough ?? "nobody"}
          </div>
          <dl>
            <dt>units used</dt>
            <dd>
              {String(result.unitsCommitted)} / {String(result.unitsAvailable)}
            </dd>
            <dt>people</dt>
            <dd>
              {String(result.peopleCommitted)} / {String(result.peopleCapacity)}
            </dd>
          </dl>
          <p className="lo-note">{BINDING_TEXT[result.bindingConstraint]}</p>
        </article>

        <article className="lo-frontier is-risk">
          <h3>Affected band</h3>
          <div className={"lo-value" + (result.affectedBandLabel === null ? " is-absent" : "")}>
            {result.affectedBandLabel ?? "none"}
          </div>
          <dl>
            <dt>parties</dt>
            <dd>{String(result.affectedPartyCount)}</dd>
            <dt>guests</dt>
            <dd>{String(result.affectedGuestCount)}</dd>
            <dt>status changes</dt>
            <dd>
              {String(result.statusChangeGuestCount)} guests in{" "}
              {String(result.statusChangePartyCount)} parties
            </dd>
          </dl>
          <p className="lo-note">
            Guest counts follow from the assumed party size above and are therefore an estimate, not
            an observation.
          </p>
        </article>

        <article className="lo-frontier is-exception">
          <h3>Promised beyond the cut</h3>
          <div className={"lo-value" + (result.promisedBeyondCutoff.length === 0 ? " is-absent" : "")}>
            {result.promisedBeyondCutoff.length === 0
              ? "none"
              : String(result.promisedBeyondCutoff.length)}
          </div>
          {result.promisedBeyondCutoff.length > 0 ? (
            <div className="lo-codes">
              {result.promisedBeyondCutoff.slice(0, 24).map((code) => (
                <span className="lo-code" key={code}>
                  {code}
                </span>
              ))}
            </div>
          ) : null}
          <p className="lo-note">
            These parties already hold firm promises. The cutoff does <b>not</b> touch them and they
            are excluded from the status-change count. A cutoff records a decision about future
            service; it is not a revocation instrument.
          </p>
        </article>
      </div>

      <p className="lo-note">
        <ProvenanceChip tag="DERIVED" /> {result.formula} Basis seq {String(result.basisSeq)}.
      </p>

      {snapshot.ledger.inventoryUncertain || snapshot.ledger.unresolvedOrder ? (
        <div className="lo-freeze">
          <h4>The ledger is frozen</h4>
          <p>
            New firm promises are frozen
            {snapshot.ledger.inventoryUncertain ? " (inventory uncertain)" : ""}
            {snapshot.ledger.unresolvedOrder ? " (queue order unresolved)" : ""}. A cutoff may still
            be recorded — recording where service stops is exactly what a freeze calls for — but the
            positions below the cut are provisional until reconciliation completes.
          </p>
        </div>
      ) : null}

      <Field
        label="Reason for the cutoff"
        htmlFor="lo-cut-reason"
        hint="Recorded verbatim and shown in the launch report."
      >
        <textarea
          id="lo-cut-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Brand withdrew 76 units for a quality hold; remaining saleable stock cannot back the tail of the queue."
        />
      </Field>

      <label className="lo-check">
        <input
          type="checkbox"
          checked={confirmedAuthority}
          onChange={(event) => setConfirmedAuthority(event.target.checked)}
        />
        <span>
          I am <b>{actor.name === "" ? "(unnamed)" : actor.name}</b> and I approve this cutoff under
          CUTOFF_APPROVER authority.
        </span>
      </label>
      <p className="lo-note">
        The recorded approver comes from the signed session on the server, which is also where the
        authority is enforced. This confirmation is the local gate, not the audit record.
      </p>

      {problem !== null ? <Problem>{problem}</Problem> : null}
      {accepted !== null ? <p className="lo-ok">{accepted}</p> : null}
    </Dialog>
  );
}
