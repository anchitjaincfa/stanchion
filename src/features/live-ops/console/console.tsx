"use client";

/**
 * The live operations console.
 *
 * Dense on purpose. This is read standing up, outdoors, by somebody deciding
 * whether to hold a gate, so the ledger sits at the top and nothing below it is
 * allowed to imply a simpler answer than the ledger gives.
 *
 * State arrives by POLLING only. `since` is exclusive; a 304 changes nothing; a
 * 400 means the cursor ran ahead and every byte of local state is thrown away;
 * a `reset: true` or a change of projectorVersion or fixtureGeneration does the
 * same. Nothing on this screen is optimistic: a command that is accepted moves
 * the projection, and the projection arrives on the next poll.
 */
import { useState } from "react";
import type { ConsoleProjection, ZoneProjection } from "../../../contracts/projections";
import { ActorProvider } from "../components/actor";
import { Panel } from "../components/chrome";
import { ConnectionStrip, LiveOpsTopBar, PollDiagnostics } from "../components/nav";
import { useCommand } from "../hooks/use-command";
import { useConsolePoll } from "../hooks/use-console-poll";
import { readConsoleSnapshot } from "../lib/snapshot";
import "../live-ops.css";

import { CounterPanel } from "./counter-panel";
import { CutoffCalculator } from "./cutoff-calculator";
import { ExecuteResponse } from "./execute-response";
import { HeadcountPanel } from "./headcount-panel";
import { IncidentStrip } from "./incident-strip";
import { InventorySummary } from "./inventory-summary";
import { LedgerPanel } from "./ledger-panel";
import { RequiredActions } from "./required-actions";
import { StaffingPanel } from "./staffing-panel";
import { ZoneStateDialog, ZoneStrip } from "./zone-strip";

export function LiveOpsConsolePage({ launchId }: { launchId: string }) {
  return (
    <ActorProvider>
      <LiveOpsConsole launchId={launchId} />
    </ActorProvider>
  );
}

function LiveOpsConsole({ launchId }: { launchId: string }) {
  const { state, refresh, resync } = useConsolePoll<ConsoleProjection>({
    launchId,
    view: "console",
    readSnapshot: readConsoleSnapshot,
  });
  const command = useCommand(launchId);
  const [cutoffOpen, setCutoffOpen] = useState(false);
  const [holdZone, setHoldZone] = useState<ZoneProjection | null>(null);

  const snapshot = state.snapshot;

  return (
    <div className="lo">
      <LiveOpsTopBar
        launchId={launchId}
        title={snapshot !== null ? snapshot.name : "Live operations"}
        current="live"
      >
        <ConnectionStrip state={state} onRefresh={refresh} onResync={resync} />
        {snapshot !== null ? <ExecuteResponse snapshot={snapshot} command={command} /> : null}
      </LiveOpsTopBar>

      <div className="lo-shell">
        <PollDiagnostics state={state} />

        {snapshot === null ? (
          <section className="lo-panel" style={{ marginTop: 16 }}>
            <header>
              <h2>Waiting for the console projection</h2>
            </header>
            <div className="lo-panel-body">
              <p className="lo-note is-strong">
                Polling <code>/api/launches/{launchId}/console?since={String(state.since)}</code>.
                Nothing is rendered from a partial or unrecognised payload — a blank panel is
                honest, an invented one is not.
              </p>
              <p className="lo-note">
                Polls {String(state.polls)} · retry {String(state.retryAfterMs)}ms ·{" "}
                {state.error ?? "no transport error"}
              </p>
            </div>
          </section>
        ) : (
          <>
            <div className="lo-grid">
              <LedgerPanel
                ledger={snapshot.ledger}
                inventory={snapshot.inventory}
                throughSeq={snapshot.throughSeq}
              />

              <RequiredActions
                actions={snapshot.requiredActions}
                launchId={launchId}
                onHoldEntry={() => setHoldZone(snapshot.zones.length > 0 ? snapshot.zones[0] : null)}
                onApproveCutoff={() => setCutoffOpen(true)}
              />

              <ZoneStrip
                zones={snapshot.zones}
                command={command}
                basisSeq={snapshot.throughSeq}
                frozen={snapshot.ledger.inventoryUncertain || snapshot.ledger.unresolvedOrder}
              />

              <HeadcountPanel snapshot={snapshot} />

              <InventorySummary
                inventory={snapshot.inventory}
                launchId={launchId}
                throughSeq={snapshot.throughSeq}
              />

              <IncidentStrip incidents={snapshot.incidents} launchId={launchId} />

              <StaffingPanel staffing={snapshot.staffing} throughSeq={snapshot.throughSeq} />

              <CounterPanel
                zones={snapshot.zones}
                command={command}
                basisSeq={snapshot.throughSeq}
              />

              <Panel
                title="Line cut"
                sub={"policy v" + String(snapshot.policyVersion)}
                className="lo-col-6"
              >
                <p className="lo-note is-strong">
                  Compute the last position that can be served from the units genuinely free to back
                  new promises and the bottleneck throughput. The two constraints are evaluated
                  separately and the result names which one binds.
                </p>
                <p className="lo-note">
                  Approval requires a named actor, the CUTOFF_APPROVER authority and a reason. The
                  cutoff records a decision; it never rewrites a promise already issued.
                </p>
                <button type="button" className="lo-btn is-primary" onClick={() => setCutoffOpen(true)}>
                  Open the line-cut calculator
                </button>
                <p className="lo-note">
                  Current cutoff: {snapshot.ledger.cutoffThrough ?? "none approved"}
                  {snapshot.ledger.cutoffApprovedBy !== null
                    ? " (by " + snapshot.ledger.cutoffApprovedBy + ")"
                    : ""}
                </p>
              </Panel>

              <CommandLog command={command} />
            </div>

            <CutoffCalculator
              snapshot={snapshot}
              open={cutoffOpen}
              onClose={() => setCutoffOpen(false)}
              command={command}
            />

            <ZoneStateDialog
              zone={holdZone}
              initialState="hold"
              onClose={() => setHoldZone(null)}
              command={command}
              basisSeq={snapshot.throughSeq}
              frozen={snapshot.ledger.inventoryUncertain}
            />
          </>
        )}
      </div>
    </div>
  );
}

function CommandLog({ command }: { command: ReturnType<typeof useCommand> }) {
  if (command.log.length === 0) return null;
  return (
    <Panel title="Commands from this terminal" sub={String(command.log.length)} className="lo-col-6">
      <div className="lo-scroll">
        <table className="lo-table">
          <thead>
            <tr>
              <th className="lo-mono">#</th>
              <th>Command</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {command.log.map((entry) => (
              <tr key={String(entry.attempt)}>
                <td className="lo-mono">{String(entry.attempt)}</td>
                <td className="lo-mono">{entry.type}</td>
                <td>
                  {entry.outcome.ok ? (
                    <>
                      accepted at seq {String(entry.outcome.throughSeq)}
                      {entry.outcome.replayed ? " (replay)" : ""}
                      {entry.outcome.emitted.length > 0 ? (
                        <div className="lo-note">emitted {entry.outcome.emitted.join(", ")}</div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <span style={{ color: "var(--s-hold)" }}>{entry.outcome.code}</span>{" "}
                      {entry.outcome.message}
                      {entry.outcome.issues.length > 0 ? (
                        <div className="lo-note">{entry.outcome.issues.join(" · ")}</div>
                      ) : null}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="lo-note">
        Rejections stay in this list. A command that failed is a fact about the launch, not a
        transient error to be cleared away.
      </p>
    </Panel>
  );
}
