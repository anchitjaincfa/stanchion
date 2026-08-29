"use client";

/**
 * The brand's live window.
 *
 * It renders `ClientProjection` and nothing else. There is no operator payload
 * on this page to hide fields from, because rule 6 is explicit that hiding a
 * field in React is not redaction — the narrowing is the server's job, and this
 * surface's job is to consume the narrow thing and to notice loudly if the
 * server ever hands it a wide one.
 */
import { useMemo } from "react";
import { buildClientView, REDACTION_FAILURE_HEADLINE, redactionFailureDetail } from "./client-view";
import { CLIENT_VIEW, projectionEndpoint } from "./endpoints";
import { parseClientProjection } from "./read-model";
import { DemoNav, LoadingOrError, MetricValue, Notice, Panel, SurfaceHeader } from "./shell";
import { usePolledRaw } from "./use-projection";
import "./client.css";

export function ClientLiveView({ launchId }: { launchId: string }) {
  const url = projectionEndpoint(launchId, "client", CLIENT_VIEW);
  const { state } = usePolledRaw(url);

  const parsed = useMemo(
    () => (state.kind === "ready" ? parseClientProjection(state.data) : null),
    [state],
  );

  const view = useMemo(
    () => (parsed !== null && parsed.ok ? buildClientView(parsed.projection) : null),
    [parsed],
  );

  return (
    <main className="ce">
      <div className="ce-inner">
        <SurfaceHeader
          kicker="Client view"
          title={view === null ? "Launch status" : view.name}
          lede="Approved operational facts, and who approved them. This page is deliberately narrow: it carries no contact details, no accommodation information, no internal risk notes, no credential secrets and no raw event data, because none of that is the client's to hold."
          throughSeq={state.kind === "ready" ? state.throughSeq : null}
        />

        {state.kind !== "ready" ? (
          <LoadingOrError
            kind={state.kind === "loading" ? "loading" : "unavailable"}
            detail={state.kind === "unavailable" ? state.detail : undefined}
            what="the client projection"
          />
        ) : null}

        {parsed !== null && !parsed.ok && parsed.reason === "redaction_failure" ? (
          <Notice level="bad">
            <strong>{REDACTION_FAILURE_HEADLINE}</strong> {redactionFailureDetail(parsed.fields)}
          </Notice>
        ) : null}

        {parsed !== null && !parsed.ok && parsed.reason === "malformed" ? (
          <Notice level="warn">
            <strong>Nothing to show.</strong> The projection did not match the client shape, and
            this page will not guess at the parts it recognises.
          </Notice>
        ) : null}

        {view === null ? null : (
          <>
            <Panel title="Phase">
              <div className="ce-row">
                <span className="ce-client-phase">{view.phaseLabel}</span>
              </div>
            </Panel>

            <Panel
              title="Latest published update"
              note="The most recent update approved for publication. Drafts and internal traffic never appear here."
            >
              <p
                className={
                  view.lastUpdateHeadline === null
                    ? "ce-client-headline ce-none"
                    : "ce-client-headline"
                }
              >
                {view.lastUpdateHeadline === null
                  ? "No update has been published on this launch yet."
                  : view.lastUpdateHeadline}
              </p>
            </Panel>

            <Panel
              title="Position"
              note="Every figure states how it was obtained. A figure that was not measured says so rather than showing zero."
            >
              <div className="ce-grid">
                {view.facts.map((fact) => (
                  <div className="ce-cell" key={fact.key}>
                    <h3>{fact.label}</h3>
                    <MetricValue display={fact.display} />
                    <p>{fact.note}</p>
                    {fact.warning === null ? null : (
                      <p className="ce-fact-warning">{fact.warning}</p>
                    )}
                  </div>
                ))}
              </div>
            </Panel>

            <Panel
              title="Incidents"
              note="Counts by severity, and how many remain open. The narratives are an internal record and are not published to this view."
            >
              <dl className="ce-severity">
                {view.incidents.map((incident) => (
                  <div key={incident.severity}>
                    <dt>{incident.label}</dt>
                    <dd>{incident.count}</dd>
                  </div>
                ))}
              </dl>
            </Panel>

            <Panel title="What this page does not contain">
              <p className="ce-scope">
                This is not a filtered copy of the operator console. The server builds a separate,
                narrower projection for this audience, and the fields below are never part of it:
              </p>
              <ul className="ce-scope">
                <li>Contact details of any kind, for guests or for crew.</li>
                <li>Accommodation requests and accessible-lane usage.</li>
                <li>Internal risk register rows and incident narratives.</li>
                <li>Credential secrets, block identifiers and position counters.</li>
                <li>Raw event payloads.</li>
              </ul>
            </Panel>
          </>
        )}

        <DemoNav launchId={launchId} />
      </div>
    </main>
  );
}
