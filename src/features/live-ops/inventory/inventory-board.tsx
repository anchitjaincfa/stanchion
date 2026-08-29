"use client";

/**
 * The inventory state board.
 *
 * Units move `expected → received → inspected → saleable → reserved → redeemed`
 * with `held`, `damaged`, `staff_allocated` and `withdrawn` off to the side.
 * Nothing on this screen ever collapses those into a single figure, because
 * "420 units" is exactly the claim that gets a queue promised stock that is
 * still on a truck.
 *
 * Invalid transitions are refused here as well as on the server. The server is
 * the authority; the client refusing early is how an operator learns the rule
 * instead of learning an error message.
 */
import { useMemo, useState } from "react";
import type { InventoryState } from "../../../contracts/events";
import type { ConsoleProjection } from "../../../contracts/projections";
import { isMeasured } from "../../../kernel/ports/provenance";
import { ActorProvider, useActor } from "../components/actor";
import { AbsenceChip, Field, formatAge, MetricFigure, Panel, Problem, ProvenanceChip } from "../components/chrome";
import { ConnectionStrip, LiveOpsTopBar, PollDiagnostics } from "../components/nav";
import { useCommand } from "../hooks/use-command";
import { useConsolePoll } from "../hooks/use-console-poll";
import {
  INVENTORY_COMMAND_RULES,
  INVENTORY_STATE_MEANING,
  allowedInventoryMoves,
  validateInventoryCommand,
  type InventoryCommand,
} from "../lib/inventory-transitions";
import {
  inventoryCountAgeMetric,
  inventoryLotCountMetric,
  inventoryStateMetric,
} from "../lib/inventory-metrics";
import { INVENTORY_STATE_COLOR, INVENTORY_STATE_ORDER } from "../lib/palette";
import { readConsoleSnapshot } from "../lib/snapshot";
import "../live-ops.css";

const COMMANDS: readonly InventoryCommand[] = [
  "ReceiveInventory",
  "InspectInventory",
  "ReleaseInventory",
  "WithdrawInventory",
  "ReturnInventoryToInspection",
];

export function InventoryBoardPage({ launchId }: { launchId: string }) {
  return (
    <ActorProvider>
      <InventoryBoard launchId={launchId} />
    </ActorProvider>
  );
}

function InventoryBoard({ launchId }: { launchId: string }) {
  const { state, refresh, resync } = useConsolePoll<ConsoleProjection>({
    launchId,
    view: "console",
    readSnapshot: readConsoleSnapshot,
  });
  const command = useCommand(launchId);
  const { actor } = useActor();
  const snapshot = state.snapshot;

  const [lotId, setLotId] = useState("");
  const [commandType, setCommandType] = useState<InventoryCommand>("InspectInventory");
  const [units, setUnits] = useState("1");
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const lots = snapshot !== null ? snapshot.inventory.lots : [];
  const lot = lots.find((candidate) => candidate.lotId === lotId) ?? null;
  const countAgeMetric =
    snapshot !== null ? inventoryCountAgeMetric(snapshot.inventory, snapshot.throughSeq) : null;
  const lotCountMetric =
    snapshot !== null ? inventoryLotCountMetric(snapshot.inventory, snapshot.throughSeq) : null;

  const check = useMemo(() => {
    if (lot === null) return null;
    return validateInventoryCommand({
      command: commandType,
      lotState: lot.state,
      lotUnits: lot.units,
      units: Number(units),
      reason,
      heldAuthorities: actor.authorities,
    });
  }, [lot, commandType, units, reason, actor.authorities]);

  const submit = async (): Promise<void> => {
    setProblem(null);
    setNotice(null);
    if (snapshot === null) return;
    if (actor.name.trim() === "") {
      setProblem("Enter the operator at this terminal first.");
      return;
    }
    if (lot === null) {
      setProblem("Select a lot.");
      return;
    }
    if (check === null) {
      setProblem("Select a lot.");
      return;
    }
    if (!check.ok) {
      setProblem(check.message);
      return;
    }
    const parsedUnits = Number(units);
    const payload =
      commandType === "ReceiveInventory"
        ? { lots: [{ lotId: lot.lotId, variantId: lot.variantId, units: parsedUnits }] }
        : commandType === "WithdrawInventory" || commandType === "ReturnInventoryToInspection"
          ? { lotId: lot.lotId, units: parsedUnits, reason: reason.trim() }
          : { lotId: lot.lotId, units: parsedUnits };

    const outcome = await command.send(commandType, payload, snapshot.throughSeq);
    if (outcome.ok) {
      setNotice(
        INVENTORY_COMMAND_RULES[commandType].label +
          " recorded at seq " +
          String(outcome.throughSeq) +
          ". The board redraws on the next poll, not before.",
      );
      setReason("");
    } else {
      setProblem(outcome.code + ": " + outcome.message);
    }
  };

  return (
    <div className="lo">
      <LiveOpsTopBar launchId={launchId} title="Inventory" current="inventory">
        <ConnectionStrip state={state} onRefresh={refresh} onResync={resync} />
      </LiveOpsTopBar>

      <div className="lo-shell">
        <PollDiagnostics state={state} />

        <h2 className="lo-heading">Inventory state board</h2>
        <p className="lo-lede">
          Only physically received, inspected, currently saleable units can back a new promise.
          Everything else is shown in its own state with its own count. The count age below drives
          the ledger&apos;s safety-buffer tier and, past sixty minutes, freezes new promises outright.
        </p>

        {snapshot === null ? (
          <p className="lo-empty">Waiting for the console projection.</p>
        ) : (
          <div className="lo-grid">
            <Panel
              title="By state"
              sub={
                countAgeMetric !== null && isMeasured(countAgeMetric) ? (
                  <>
                    count age {formatAge(countAgeMetric.value)}{" "}
                    <ProvenanceChip tag={countAgeMetric.provenance} />
                  </>
                ) : (
                  <>
                    count age <AbsenceChip reason="not measured" />
                  </>
                )
              }
              className="lo-col-12"
            >
              <div className="lo-legend">
                {INVENTORY_STATE_ORDER.map((inventoryState) => (
                  <div key={inventoryState} title={INVENTORY_STATE_MEANING[inventoryState]}>
                    <span
                      className="lo-swatch"
                      style={{ background: INVENTORY_STATE_COLOR[inventoryState] }}
                    />
                    <span className="lo-legend-label">{inventoryState}</span>
                    <span className="lo-legend-value">
                      {String(snapshot.inventory.byState[inventoryState])}
                    </span>
                  </div>
                ))}
              </div>

              {snapshot.inventory.uncertain ? (
                <div className="lo-freeze">
                  <h4>Inventory uncertain — new firm promises frozen</h4>
                  <ul>
                    {snapshot.inventory.uncertaintyReasons.length > 0 ? (
                      snapshot.inventory.uncertaintyReasons.map((entry) => <li key={entry}>{entry}</li>)
                    ) : (
                      <li>No reason recorded by the projection.</li>
                    )}
                  </ul>
                  <p className="lo-note">
                    The freeze withholds new commitments. It never revokes one already issued.
                  </p>
                </div>
              ) : null}

              <div className="lo-row">
                {INVENTORY_STATE_ORDER.map((inventoryState) => (
                  <MetricFigure
                    key={inventoryState}
                    label={inventoryState}
                    metric={inventoryStateMetric(snapshot.inventory, inventoryState, snapshot.throughSeq)}
                    format={(value) => String(value)}
                    small
                    hint={INVENTORY_STATE_MEANING[inventoryState]}
                  />
                ))}
              </div>
            </Panel>

            <Panel
              title="Lots"
              sub={
                lotCountMetric !== null && isMeasured(lotCountMetric) ? (
                  <>
                    {String(lotCountMetric.value)} lots{" "}
                    <ProvenanceChip tag={lotCountMetric.provenance} />
                  </>
                ) : (
                  <>
                    {String(lots.length)} lots <AbsenceChip reason="not measured" />
                  </>
                )
              }
              className="lo-col-8">
              {lots.length === 0 ? (
                <p className="lo-empty">No lots recorded.</p>
              ) : (
                <div className="lo-scroll">
                  <table className="lo-table">
                    <thead>
                      <tr>
                        <th className="lo-mono">Lot</th>
                        <th className="lo-mono">Variant</th>
                        <th className="lo-mono">State</th>
                        <th className="lo-mono">Units</th>
                        <th>Can move to</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {lots.map((row) => (
                        <tr key={row.lotId}>
                          <td className="lo-mono">{row.lotId}</td>
                          <td className="lo-mono">{row.variantId}</td>
                          <td className="lo-mono">
                            <span
                              className="lo-swatch"
                              style={{
                                background: INVENTORY_STATE_COLOR[row.state as InventoryState],
                                display: "inline-block",
                                marginRight: 6,
                              }}
                            />
                            {row.state}
                          </td>
                          <td className="lo-mono">{String(row.units)}</td>
                          <td className="lo-mono">
                            {allowedInventoryMoves(row.state).join(", ") || "terminal"}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="lo-btn is-ghost"
                              onClick={() => {
                                setLotId(row.lotId);
                                setUnits(String(row.units));
                              }}
                            >
                              Select
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Move a lot" sub={lot !== null ? lot.lotId : "no lot selected"} className="lo-col-4">
              <Field label="Lot" htmlFor="lo-inv-lot">
                <select id="lo-inv-lot" value={lotId} onChange={(event) => setLotId(event.target.value)}>
                  <option value="">— select —</option>
                  {lots.map((row) => (
                    <option key={row.lotId} value={row.lotId}>
                      {row.lotId} · {row.state} · {String(row.units)}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Command" htmlFor="lo-inv-cmd">
                <select
                  id="lo-inv-cmd"
                  value={commandType}
                  onChange={(event) => setCommandType(event.target.value as InventoryCommand)}
                >
                  {COMMANDS.map((candidate) => (
                    <option key={candidate} value={candidate}>
                      {INVENTORY_COMMAND_RULES[candidate].label} → {INVENTORY_COMMAND_RULES[candidate].to}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Units" htmlFor="lo-inv-units">
                <input
                  id="lo-inv-units"
                  inputMode="numeric"
                  value={units}
                  onChange={(event) => setUnits(event.target.value)}
                />
              </Field>

              {INVENTORY_COMMAND_RULES[commandType].requiresReason ? (
                <Field
                  label="Reason (required)"
                  htmlFor="lo-inv-reason"
                  hint={
                    "Requires the " +
                    String(INVENTORY_COMMAND_RULES[commandType].requiresAuthority) +
                    " authority. Recorded verbatim."
                  }
                >
                  <textarea
                    id="lo-inv-reason"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    placeholder="Brand quality hold on the lot; 76 units pulled pending inspection."
                  />
                </Field>
              ) : null}

              {commandType === "ReturnInventoryToInspection" ? (
                <p className="lo-note is-strong">
                  A withdrawal is never reversed or deleted. The units travel{" "}
                  <b>withdrawn → inspected → saleable</b>, and re-inspection is required before they
                  can back a new promise. On return, at-risk commitments are restored first, then new
                  promises are allocated in queue order.
                </p>
              ) : null}

              {check !== null && !check.ok ? <Problem>{check.message}</Problem> : null}

              <button
                type="button"
                className="lo-btn is-primary"
                disabled={command.inFlight || check === null || !check.ok}
                onClick={() => void submit()}
              >
                {INVENTORY_COMMAND_RULES[commandType].label}
              </button>

              {problem !== null ? <Problem>{problem}</Problem> : null}
              {notice !== null ? <p className="lo-ok">{notice}</p> : null}

              <p className="lo-note">
                Every movement goes through the command bus. This screen holds no inventory state of
                its own and never moves a unit optimistically.
              </p>
            </Panel>
          </div>
        )}
      </div>
    </div>
  );
}
