"use client";

/**
 * Anonymous check-in.
 *
 * The credential is identified as `(launchId, blockId, counter)` and is bound
 * to a queue entry, not to a person. There is no field on this screen for a
 * name, a document number, a date of birth or an image, because the surface
 * that collects them is the surface that stores them.
 *
 * Where a policy requires an ID check, the operator ticks an ATTESTATION: a
 * check happened, under policy version X, by actor Y, at recorded sequence Z.
 * What was on the document is never recorded.
 *
 * The accessible-lane request is a single operational boolean. It is never a
 * description of anybody's condition.
 */
import { Fragment, useMemo, useRef, useState } from "react";
import type { ConsoleProjection } from "../../../contracts/projections";
import type { CredentialState } from "../../../contracts/events";
import { ActorProvider, useActor } from "../components/actor";
import { Field, Panel, Problem } from "../components/chrome";
import { ConnectionStrip, LiveOpsTopBar, PollDiagnostics } from "../components/nav";
import { useCommand } from "../hooks/use-command";
import { useConsolePoll } from "../hooks/use-console-poll";
import {
  allowedTransitions,
  buildIdCheckAttestation,
  canTransition,
  credentialCode,
  CREDENTIAL_STATE_MEANING,
  displayCode,
  parseDisplayCode,
  replaceCredential,
  type CredentialRecord,
} from "../lib/credential";
import { DEMO_TOKEN_BLOCKS } from "../lib/device-blocks";
import { readConsoleSnapshot } from "../lib/snapshot";
import "../live-ops.css";
import { OfflinePanel } from "./offline-panel";

export function CheckInPage({ launchId }: { launchId: string }) {
  return (
    <ActorProvider>
      <CheckInSurface launchId={launchId} />
    </ActorProvider>
  );
}

function CheckInSurface({ launchId }: { launchId: string }) {
  const { state, refresh, resync } = useConsolePoll<ConsoleProjection>({
    launchId,
    view: "console",
    readSnapshot: readConsoleSnapshot,
  });
  const command = useCommand(launchId);
  const { actor } = useActor();
  const snapshot = state.snapshot;
  const basisSeq = snapshot !== null ? snapshot.throughSeq : state.throughSeq;
  const policyVersion = snapshot !== null ? snapshot.policyVersion : 0;

  const [records, setRecords] = useState<readonly CredentialRecord[]>([]);
  const [blockId, setBlockId] = useState(DEMO_TOKEN_BLOCKS[0].blockId);
  const [counter, setCounter] = useState(String(DEMO_TOKEN_BLOCKS[0].fromCounter));
  const [partySize, setPartySize] = useState("1");
  const [accessibleLane, setAccessibleLane] = useState(false);
  const [idAttested, setIdAttested] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [scanInput, setScanInput] = useState("");
  const [scanProblem, setScanProblem] = useState<string | null>(null);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [transitionTo, setTransitionTo] = useState<CredentialState>("present");
  const [transitionReason, setTransitionReason] = useState("");

  const attestationsRef = useRef<Map<string, string>>(new Map());

  const block = DEMO_TOKEN_BLOCKS.find((candidate) => candidate.blockId === blockId) ?? DEMO_TOKEN_BLOCKS[0];
  const selected = records.find((record) => record.code === selectedCode) ?? null;

  const preview = useMemo(() => {
    const value = Number(counter);
    if (!Number.isInteger(value)) return null;
    return {
      code: credentialCode(block.prefix, value),
      display: displayCode(block.prefix, value),
      inBlock: value >= block.fromCounter && value <= block.toCounter,
    };
  }, [counter, block]);

  const issue = async (): Promise<void> => {
    setProblem(null);
    setNotice(null);
    if (actor.name.trim() === "") {
      setProblem("Enter the operator at this station before issuing a credential.");
      return;
    }
    const counterValue = Number(counter);
    if (!Number.isInteger(counterValue) || counterValue <= 0) {
      setProblem("The counter must be a positive whole number.");
      return;
    }
    if (counterValue < block.fromCounter || counterValue > block.toCounter) {
      setProblem(
        "Counter " +
          String(counterValue) +
          " is outside block " +
          block.blockId +
          " (" +
          String(block.fromCounter) +
          "–" +
          String(block.toCounter) +
          "). A device may only issue from its allocated block.",
      );
      return;
    }
    const size = Number(partySize);
    if (!Number.isInteger(size) || size <= 0) {
      setProblem("Party size must be a positive whole number.");
      return;
    }
    const code = credentialCode(block.prefix, counterValue);
    if (records.some((record) => record.code === code)) {
      setProblem(code + " has already been issued from this station.");
      return;
    }

    const outcome = await command.send(
      "IssueCredential",
      { blockId: block.blockId, counter: counterValue, partySize: size, accessibleLane },
      basisSeq,
    );
    if (!outcome.ok) {
      setProblem(outcome.code + ": " + outcome.message);
      return;
    }

    if (idAttested) {
      const attestation = buildIdCheckAttestation({
        credentialCode: code,
        policyVersion,
        actorId: actor.name,
        recordedAtSeq: outcome.throughSeq,
      });
      attestationsRef.current.set(code, attestation.statement);
    }

    setRecords((previous) => [
      {
        launchId,
        blockId: block.blockId,
        counter: counterValue,
        code,
        display: displayCode(block.prefix, counterValue),
        state: "issued",
        partySize: size,
        accessibleLane,
        replacedByCode: null,
        replacesCode: null,
        history: [
          {
            atSeq: outcome.throughSeq,
            from: null,
            to: "issued",
            actorId: actor.name,
            reason: null,
          },
        ],
      },
      ...previous,
    ]);
    setCounter(String(counterValue + 1));
    setAccessibleLane(false);
    setIdAttested(false);
    setNotice("Issued " + displayCode(block.prefix, counterValue) + " at seq " + String(outcome.throughSeq) + ".");
  };

  const scan = (): void => {
    setScanProblem(null);
    const parsed = parseDisplayCode(scanInput);
    if (!parsed.ok) {
      setScanProblem(
        parsed.problem === "check_digit_mismatch"
          ? "Check digit does not match. The code was mis-read or mis-transcribed. Do not admit on it."
          : "That is not a display code. The format is PREFIX-COUNTER-CHECK, for example CR-0001-4.",
      );
      setSelectedCode(null);
      return;
    }
    const found = records.find((record) => record.code === parsed.credentialCode) ?? null;
    if (found === null) {
      setScanProblem(
        parsed.credentialCode +
          " is a well-formed code but was not issued from this station. Its state lives in the event stream, not here.",
      );
      setSelectedCode(null);
      return;
    }
    setSelectedCode(found.code);
    setTransitionTo(allowedTransitions(found.state)[0] ?? found.state);
  };

  const changeState = async (): Promise<void> => {
    setScanProblem(null);
    if (selected === null) return;
    if (actor.name.trim() === "") {
      setScanProblem("Enter the operator at this station first.");
      return;
    }
    const check = canTransition(selected.state, transitionTo);
    if (!check.ok) {
      setScanProblem(check.message);
      return;
    }
    const outcome = await command.send(
      "ChangeCredentialState",
      {
        credentialCode: selected.code,
        to: transitionTo,
        reason: transitionReason.trim() === "" ? undefined : transitionReason.trim(),
      },
      basisSeq,
    );
    if (!outcome.ok) {
      setScanProblem(outcome.code + ": " + outcome.message);
      return;
    }
    setRecords((previous) =>
      previous.map((record) =>
        record.code === selected.code
          ? {
              ...record,
              state: transitionTo,
              history: [
                ...record.history,
                {
                  atSeq: outcome.throughSeq,
                  from: record.state,
                  to: transitionTo,
                  actorId: actor.name,
                  reason: transitionReason.trim() === "" ? null : transitionReason.trim(),
                },
              ],
            }
          : record,
      ),
    );
    setTransitionReason("");
  };

  const issueReplacement = async (): Promise<void> => {
    setScanProblem(null);
    if (selected === null) return;
    const nextCounter = Math.max(
      block.fromCounter,
      ...records.filter((r) => r.blockId === block.blockId).map((r) => r.counter + 1),
    );
    if (nextCounter > block.toCounter) {
      setScanProblem("Block " + block.blockId + " is exhausted. Allocate another block centrally.");
      return;
    }
    const built = replaceCredential(
      selected,
      { blockId: block.blockId, counter: nextCounter, blockPrefix: block.prefix },
      {
        atSeq: basisSeq,
        actorId: actor.name === "" ? "unnamed operator" : actor.name,
        reason: transitionReason.trim() === "" ? "Credential reported lost." : transitionReason.trim(),
      },
    );
    if (!built.ok || built.superseded === null || built.replacement === null) {
      setScanProblem(built.message ?? "The replacement could not be prepared.");
      return;
    }
    const first = await command.send(
      "ChangeCredentialState",
      { credentialCode: selected.code, to: "replaced", reason: built.replacement.history[0].reason },
      basisSeq,
    );
    if (!first.ok) {
      setScanProblem(first.code + ": " + first.message);
      return;
    }
    const second = await command.send(
      "IssueCredential",
      {
        blockId: block.blockId,
        counter: nextCounter,
        partySize: selected.partySize,
        accessibleLane: selected.accessibleLane,
      },
      basisSeq,
    );
    if (!second.ok) {
      setScanProblem(
        "The old credential was invalidated but the replacement was rejected (" +
          second.code +
          ": " +
          second.message +
          "). Issue the replacement manually; do not reinstate the old one.",
      );
    }
    setRecords((previous) => [
      built.replacement as CredentialRecord,
      ...previous.map((record) => (record.code === selected.code ? (built.superseded as CredentialRecord) : record)),
    ]);
    setSelectedCode(built.replacement.code);
  };

  return (
    <div className="lo">
      <LiveOpsTopBar launchId={launchId} title="Check-in" current="check-in">
        <ConnectionStrip state={state} onRefresh={refresh} onResync={resync} />
      </LiveOpsTopBar>

      <div className="lo-shell">
        <PollDiagnostics state={state} />

        <h2 className="lo-heading">Anonymous credentials</h2>
        <p className="lo-lede">
          A credential is <code>(launch, block, counter)</code> bound to a queue entry. It is not
          bound to a person and this screen has nowhere to put one. No identity document is stored
          under any policy: where a check is required, only an attestation that it happened is
          recorded.
        </p>

        <div className="lo-grid">
          <Panel title="Issue a credential" sub={"policy v" + String(policyVersion)} className="lo-col-6">
            <div className="lo-row">
              <Field label="Token block" htmlFor="lo-ci-block" hint={"Device " + block.deviceId}>
                <select
                  id="lo-ci-block"
                  value={blockId}
                  onChange={(event) => {
                    const next =
                      DEMO_TOKEN_BLOCKS.find((candidate) => candidate.blockId === event.target.value) ??
                      DEMO_TOKEN_BLOCKS[0];
                    setBlockId(next.blockId);
                    setCounter(String(next.fromCounter));
                  }}
                >
                  {DEMO_TOKEN_BLOCKS.map((candidate) => (
                    <option key={candidate.blockId} value={candidate.blockId}>
                      {candidate.blockId} · {candidate.deviceId} · {String(candidate.fromCounter)}–
                      {String(candidate.toCounter)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Counter" htmlFor="lo-ci-counter">
                <input
                  id="lo-ci-counter"
                  inputMode="numeric"
                  value={counter}
                  onChange={(event) => setCounter(event.target.value)}
                />
              </Field>
              <Field label="Party size" htmlFor="lo-ci-size">
                <input
                  id="lo-ci-size"
                  inputMode="numeric"
                  value={partySize}
                  onChange={(event) => setPartySize(event.target.value)}
                />
              </Field>
            </div>

            {preview !== null ? (
              <p className="lo-note is-strong">
                Display code <b>{preview.display}</b> · internal code <b>{preview.code}</b>
                {preview.inBlock ? "" : " — OUTSIDE THE ALLOCATED BLOCK"}
              </p>
            ) : null}

            <label className="lo-check">
              <input
                type="checkbox"
                checked={accessibleLane}
                onChange={(event) => setAccessibleLane(event.target.checked)}
              />
              <span>
                Accessible lane requested. A minimal operational flag so the lane is staffed and the
                party is routed. No description of anybody&apos;s condition is recorded, asked for, or
                stored.
              </span>
            </label>

            <label className="lo-check">
              <input
                type="checkbox"
                checked={idAttested}
                onChange={(event) => setIdAttested(event.target.checked)}
              />
              <span>
                Policy required an ID check and it was carried out. This records only:{" "}
                <i>
                  checked under policy version {String(policyVersion)}, by{" "}
                  {actor.name === "" ? "(name the operator above)" : actor.name}, at the recorded
                  sequence
                </i>
                . No document number, image, name or date of birth is stored.
              </span>
            </label>

            <button
              type="button"
              className="lo-btn is-primary"
              disabled={command.inFlight}
              onClick={() => void issue()}
            >
              Issue credential
            </button>

            {problem !== null ? <Problem>{problem}</Problem> : null}
            {notice !== null ? <p className="lo-ok">{notice}</p> : null}
          </Panel>

          <Panel title="Scan or key a display code" className="lo-col-6">
            <Field
              label="Display code"
              htmlFor="lo-ci-scan"
              hint="Final digit is a transcription check digit. It is not a secret and authorises nothing on its own."
            >
              <input
                id="lo-ci-scan"
                value={scanInput}
                onChange={(event) => setScanInput(event.target.value)}
                placeholder="CR-0001-4"
              />
            </Field>
            <button type="button" className="lo-btn" onClick={scan}>
              Look up
            </button>

            {scanProblem !== null ? <Problem>{scanProblem}</Problem> : null}

            {selected !== null ? (
              <>
                <dl className="lo-kv">
                  <dt>code</dt>
                  <dd>{selected.code}</dd>
                  <dt>display</dt>
                  <dd>{selected.display}</dd>
                  <dt>state</dt>
                  <dd>{selected.state}</dd>
                  <dt>party</dt>
                  <dd>{String(selected.partySize)}</dd>
                  <dt>lane</dt>
                  <dd>{selected.accessibleLane ? "accessible" : "standard"}</dd>
                  {selected.replacesCode !== null ? (
                    <>
                      <dt>replaces</dt>
                      <dd>{selected.replacesCode}</dd>
                    </>
                  ) : null}
                  {selected.replacedByCode !== null ? (
                    <>
                      <dt>replaced by</dt>
                      <dd>{selected.replacedByCode}</dd>
                    </>
                  ) : null}
                </dl>
                <p className="lo-note">{CREDENTIAL_STATE_MEANING[selected.state]}</p>

                {attestationsRef.current.has(selected.code) ? (
                  <p className="lo-note is-strong">{attestationsRef.current.get(selected.code)}</p>
                ) : null}

                <div className="lo-row">
                  <Field label="Move to" htmlFor="lo-ci-to">
                    <select
                      id="lo-ci-to"
                      value={transitionTo}
                      onChange={(event) => setTransitionTo(event.target.value as CredentialState)}
                    >
                      {allowedTransitions(selected.state).map((next) => (
                        <option key={next} value={next}>
                          {next}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Reason (optional except where noted)" htmlFor="lo-ci-reason">
                    <input
                      id="lo-ci-reason"
                      value={transitionReason}
                      onChange={(event) => setTransitionReason(event.target.value)}
                    />
                  </Field>
                </div>
                {allowedTransitions(selected.state).length === 0 ? (
                  <p className="lo-note">
                    {selected.state} is terminal. Nothing further can be recorded against this
                    credential; issue a new one if the guest needs to be handled again.
                  </p>
                ) : (
                  <button
                    type="button"
                    className="lo-btn is-primary"
                    disabled={command.inFlight}
                    onClick={() => void changeState()}
                  >
                    Record state change
                  </button>
                )}

                <button
                  type="button"
                  className="lo-btn is-danger"
                  disabled={command.inFlight}
                  onClick={() => void issueReplacement()}
                >
                  Issue a replacement
                </button>
                <p className="lo-note">
                  A replacement invalidates this credential without erasing its history: every entry
                  below is kept and the replacement points back at what it superseded.
                </p>

                <table className="lo-table">
                  <thead>
                    <tr>
                      <th className="lo-mono">seq</th>
                      <th>Transition</th>
                      <th>Actor</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.history.map((entry, index) => (
                      <tr key={String(entry.atSeq) + "-" + String(index)}>
                        <td className="lo-mono">{String(entry.atSeq)}</td>
                        <td className="lo-mono">
                          {(entry.from ?? "—") + " → " + entry.to}
                        </td>
                        <td>{entry.actorId}</td>
                        <td>{entry.reason ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : null}
          </Panel>

          <Panel
            title="Credentials issued at this station"
            sub={String(records.length)}
            className="lo-col-12"
          >
            {records.length === 0 ? (
              <p className="lo-empty">
                Nothing issued from this terminal yet. This list is session-local; the launch record
                is the event stream.
              </p>
            ) : (
              <div className="lo-scroll">
                <table className="lo-table">
                  <thead>
                    <tr>
                      <th className="lo-mono">Display</th>
                      <th className="lo-mono">Block</th>
                      <th className="lo-mono">State</th>
                      <th className="lo-mono">Party</th>
                      <th>Lane</th>
                      <th>Lineage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((record) => (
                      <Fragment key={record.code}>
                        <tr className={record.state === "replaced" ? "is-superseded" : undefined}>
                          <td className="lo-mono">{record.display}</td>
                          <td className="lo-mono">{record.blockId}</td>
                          <td className="lo-mono">{record.state}</td>
                          <td className="lo-mono">{String(record.partySize)}</td>
                          <td>{record.accessibleLane ? "accessible" : "standard"}</td>
                          <td>
                            {record.replacesCode !== null ? "replaces " + record.replacesCode : ""}
                            {record.replacedByCode !== null
                              ? "replaced by " + record.replacedByCode
                              : ""}
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <OfflinePanel launchId={launchId} command={command} basisSeq={basisSeq} zones={snapshot?.zones ?? []} />
        </div>
      </div>
    </div>
  );
}
