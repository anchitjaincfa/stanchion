"use client";

/**
 * Offline contingency: allocated blocks, a printable standard operating
 * procedure, and reconciliation.
 *
 * The reconciliation rule that matters: if two different devices submit the
 * same display code, BOTH are quarantined. Picking the first to arrive would
 * award a queue position on the basis of which radio reconnected first, and the
 * guest who loses has no way to know that is what happened.
 */
import { useMemo, useState } from "react";
import type { ZoneProjection } from "../../../contracts/projections";
import { useActor } from "../components/actor";
import { Field, Panel, Problem } from "../components/chrome";
import type { CommandHandle } from "../hooks/use-command";
import {
  blockCapacity,
  reconcileDisplayCodes,
  validateBlockAllocation,
  type OfflineSubmission,
} from "../lib/credential";
import { DEMO_TOKEN_BLOCKS, OFFLINE_SOP } from "../lib/device-blocks";

export function OfflinePanel({
  launchId,
  command,
  basisSeq,
  zones,
}: {
  launchId: string;
  command: CommandHandle;
  basisSeq: number;
  zones: readonly ZoneProjection[];
}) {
  const { actor } = useActor();
  const allocation = useMemo(() => validateBlockAllocation(DEMO_TOKEN_BLOCKS), []);

  const [submissions, setSubmissions] = useState<readonly OfflineSubmission[]>([]);
  const [deviceId, setDeviceId] = useState(DEMO_TOKEN_BLOCKS[0].deviceId);
  const [deviceSequence, setDeviceSequence] = useState("1");
  const [display, setDisplay] = useState("");
  const [size, setSize] = useState("1");
  const [problem, setProblem] = useState<string | null>(null);

  const [batchCount, setBatchCount] = useState("1");
  const [batchZone, setBatchZone] = useState(zones.length > 0 ? zones[0].id : "");
  const [batchProblem, setBatchProblem] = useState<string | null>(null);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);

  const outcomes = useMemo(() => reconcileDisplayCodes(submissions), [submissions]);
  const conflicts = outcomes.filter((outcome) => outcome.resolution === "quarantine_both");

  const addSubmission = (): void => {
    setProblem(null);
    const sequence = Number(deviceSequence);
    const party = Number(size);
    if (!Number.isInteger(sequence) || sequence <= 0) {
      setProblem("Device sequence must be a positive whole number.");
      return;
    }
    if (display.trim() === "") {
      setProblem("Enter the display code from the paper stub.");
      return;
    }
    if (!Number.isInteger(party) || party <= 0) {
      setProblem("Party size must be a positive whole number.");
      return;
    }
    setSubmissions((previous) => [
      ...previous,
      { deviceId, deviceSequence: sequence, display: display.trim().toUpperCase(), partySize: party },
    ]);
    setDeviceSequence(String(sequence + 1));
    setDisplay("");
  };

  const quarantineBoth = async (codes: readonly string[]): Promise<void> => {
    setProblem(null);
    if (actor.name.trim() === "") {
      setProblem("Enter the operator at this station before quarantining a credential.");
      return;
    }
    for (const code of codes) {
      const outcome = await command.send(
        "ChangeCredentialState",
        {
          credentialCode: code,
          to: "quarantined",
          reason:
            "Duplicate display code submitted by two offline devices. Both quarantined; the system does not resolve by arrival order.",
        },
        basisSeq,
      );
      if (!outcome.ok) {
        setProblem(outcome.code + ": " + outcome.message);
        return;
      }
    }
  };

  const recordBatch = async (): Promise<void> => {
    setBatchProblem(null);
    setBatchNotice(null);
    const count = Number(batchCount);
    if (!Number.isInteger(count) || count <= 0) {
      setBatchProblem("A batch count must be a positive whole number.");
      return;
    }
    if (batchZone === "") {
      setBatchProblem("Select the zone the batch was counted in.");
      return;
    }
    const outcome = await command.send(
      "RecordAnonymousCheckInBatch",
      { count, zoneId: batchZone },
      basisSeq,
    );
    if (outcome.ok) {
      setBatchNotice("Batch of " + String(count) + " recorded at seq " + String(outcome.throughSeq) + ".");
    } else {
      setBatchProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <>
      <Panel
        title="Offline contingency — allocated blocks"
        sub={allocation.ok ? "no overlaps" : "ALLOCATION PROBLEM"}
        className="lo-col-6"
        id="blocks"
      >
        <table className="lo-table">
          <thead>
            <tr>
              <th className="lo-mono">Block</th>
              <th className="lo-mono">Device</th>
              <th className="lo-mono">Range</th>
              <th className="lo-mono">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {DEMO_TOKEN_BLOCKS.map((block) => (
              <tr key={block.blockId}>
                <td className="lo-mono">{block.blockId}</td>
                <td className="lo-mono">{block.deviceId}</td>
                <td className="lo-mono">
                  {block.prefix}-{String(block.fromCounter).padStart(4, "0")} …{" "}
                  {block.prefix}-{String(block.toCounter).padStart(4, "0")}
                </td>
                <td className="lo-mono">{String(blockCapacity(block))}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {allocation.ok ? (
          <p className="lo-note">
            Blocks are allocated centrally and do not overlap. A device with no allocated block
            cannot issue offline at all.
          </p>
        ) : (
          <Problem>
            {[...allocation.overlaps, ...allocation.invalid].join(" ")}
          </Problem>
        )}

        <div className="lo-row">
          <Field label="Batch check-in count" htmlFor="lo-batch-count">
            <input
              id="lo-batch-count"
              inputMode="numeric"
              value={batchCount}
              onChange={(event) => setBatchCount(event.target.value)}
            />
          </Field>
          <Field label="Zone" htmlFor="lo-batch-zone">
            <select id="lo-batch-zone" value={batchZone} onChange={(event) => setBatchZone(event.target.value)}>
              {zones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <button
          type="button"
          className="lo-btn"
          disabled={command.inFlight}
          onClick={() => void recordBatch()}
        >
          Record an anonymous check-in batch
        </button>
        <p className="lo-note">
          A batch records a count in a zone and nothing about who was in it.
        </p>
        {batchProblem !== null ? <Problem>{batchProblem}</Problem> : null}
        {batchNotice !== null ? <p className="lo-ok">{batchNotice}</p> : null}
      </Panel>

      <Panel title="Standard operating procedure — print and carry" className="lo-col-6">
        <ol style={{ margin: 0, paddingLeft: 18 }}>
          {OFFLINE_SOP.map((step) => (
            <li key={step} style={{ fontSize: 12.5, lineHeight: 1.55, color: "var(--s-text-dim)", marginBottom: 7 }}>
              {step.replace(/^\d+\.\s*/, "")}
            </li>
          ))}
        </ol>
        <button type="button" className="lo-btn is-ghost lo-noprint" onClick={() => window.print()}>
          Print this procedure
        </button>
        <p className="lo-note">
          Launch {launchId}. Printed procedures are the fallback when the fallback fails.
        </p>
      </Panel>

      <Panel
        title="Reconciliation"
        sub={conflicts.length === 0 ? "no duplicates" : String(conflicts.length) + " duplicate code(s)"}
        className="lo-col-12"
        id="reconcile"
      >
        <p className="lo-note is-strong">
          Sync is idempotent on <code>(device, device sequence)</code>: re-sending a batch is safe.
          Two different devices submitting the same display code is not a race to be resolved — both
          credentials are quarantined and a human decides.
        </p>

        <div className="lo-row">
          <Field label="Device" htmlFor="lo-rec-device">
            <select id="lo-rec-device" value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
              {DEMO_TOKEN_BLOCKS.map((block) => (
                <option key={block.deviceId} value={block.deviceId}>
                  {block.deviceId} ({block.blockId})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Device sequence" htmlFor="lo-rec-seq">
            <input
              id="lo-rec-seq"
              inputMode="numeric"
              value={deviceSequence}
              onChange={(event) => setDeviceSequence(event.target.value)}
            />
          </Field>
          <Field label="Display code" htmlFor="lo-rec-display">
            <input
              id="lo-rec-display"
              value={display}
              onChange={(event) => setDisplay(event.target.value)}
              placeholder="CR-0121-9"
            />
          </Field>
          <Field label="Party size" htmlFor="lo-rec-size">
            <input
              id="lo-rec-size"
              inputMode="numeric"
              value={size}
              onChange={(event) => setSize(event.target.value)}
            />
          </Field>
        </div>
        <button type="button" className="lo-btn" onClick={addSubmission}>
          Add a synced submission
        </button>
        {problem !== null ? <Problem>{problem}</Problem> : null}

        {outcomes.length === 0 ? (
          <p className="lo-empty">Nothing synced yet.</p>
        ) : (
          <div className="lo-scroll">
            <table className="lo-table">
              <thead>
                <tr>
                  <th className="lo-mono">Display</th>
                  <th className="lo-mono">Devices</th>
                  <th className="lo-mono">Resolution</th>
                  <th>Note</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {outcomes.map((outcome) => (
                  <tr
                    key={outcome.display + outcome.resolution + String(outcome.submissions[0].deviceSequence)}
                    className={outcome.resolution === "quarantine_both" ? "is-correction" : undefined}
                  >
                    <td className="lo-mono">{outcome.display}</td>
                    <td className="lo-mono">
                      {outcome.submissions
                        .map((s) => s.deviceId + "#" + String(s.deviceSequence))
                        .join(", ")}
                    </td>
                    <td className="lo-mono">{outcome.resolution}</td>
                    <td>{outcome.note}</td>
                    <td>
                      {outcome.resolution === "quarantine_both" ? (
                        <button
                          type="button"
                          className="lo-btn is-danger"
                          disabled={command.inFlight}
                          onClick={() =>
                            void quarantineBoth(
                              outcome.submissions.map((s) => s.display.replace(/-\d$/, "")),
                            )
                          }
                        >
                          Quarantine both
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="lo-note">
          Offline-issued positions stay <b>provisional</b> until reconciliation completes. Unique
          ids do not establish fair queue order, so no position-based firm promise is issued against
          them before then.
        </p>
      </Panel>
    </>
  );
}
