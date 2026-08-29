"use client";

/**
 * The frozen launch report surface.
 *
 * The load path is the whole argument. `loadFrozenReport` is handed a
 * `FrozenReportSource`, an interface that has no method returning current
 * state, so the document on screen cannot contain a fact recorded after its
 * basis sequence. The freeze control below needs to know how far the stream has
 * run in order to propose a basis, so it reads the head sequence through a
 * SEPARATE call that the report builder never sees.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactElement } from "react";
import "./after-action.css";
import { createHttpSource } from "./projection-source";
import type { ReportVersionRecord } from "./projection-source";
import { createFallbackSource, createFixtureSource } from "./fixture/source";
import { loadFrozenReport } from "./report-model";
import type { FrozenReport } from "./report-model";
import type { ReportSection, ReportTable } from "./report-types";
import { DEMO_AUTHORED_AAR } from "./aar-model";
import { FigureGrid } from "./metric-view";
import { AttendanceChart, InventoryChart, WaitChart } from "./report-charts";
import { AarView } from "./aar-view";
import { freezeLaunchReportCommand, submitCommand } from "./commands";
import { AfterActionNav, OriginBanner } from "./chrome";

type LoadStatus = "loading" | "ready" | "error";

function TableBlock({ table }: { table: ReportTable }): ReactElement {
  return (
    <div className="aa-table-wrap">
      <table className="aa-table">
        <caption>{table.caption}</caption>
        {table.rows.length > 0 ? (
          <>
            <thead>
              <tr>
                {table.columns.map((column) => (
                  <th scope="col" key={column}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={String(i)}>
                  {row.map((cell, j) => (
                    <td key={String(j)}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </>
        ) : (
          <tbody>
            <tr>
              <td colSpan={table.columns.length}>
                <div className="aa-empty">{table.emptyMessage}</div>
              </td>
            </tr>
          </tbody>
        )}
      </table>
      {table.footnote ? <div className="aa-footnote">{table.footnote}</div> : null}
    </div>
  );
}

function SectionBlock({
  section,
  report,
}: {
  section: ReportSection;
  report: FrozenReport;
}): ReactElement {
  return (
    <section className="aa-section" id={section.id}>
      <h2>{section.title}</h2>
      <p className="aa-blurb">{section.blurb}</p>
      {section.figures.length > 0 ? <FigureGrid figures={section.figures} /> : null}
      {section.chart === "attendance" ? (
        <AttendanceChart points={report.charts.attendance} basisSeq={report.meta.basisSeq} />
      ) : null}
      {section.chart === "wait" ? <WaitChart distribution={report.charts.wait} /> : null}
      {section.chart === "inventory" ? <InventoryChart rows={report.charts.inventory} /> : null}
      {section.tables.map((table) => (
        <TableBlock key={table.id} table={table} />
      ))}
      {section.notes.length > 0 ? (
        <ul className="aa-notes">
          {section.notes.map((note, i) => (
            <li key={String(i)}>{note}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function LaunchReportView({ launchId }: { launchId: string }): ReactElement {
  const source = useMemo(() => createFallbackSource(createHttpSource(), createFixtureSource()), []);

  const [versions, setVersions] = useState<readonly ReportVersionRecord[]>([]);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [report, setReport] = useState<FrozenReport | null>(null);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [headSeq, setHeadSeq] = useState<number | null>(null);
  const [freezeMessage, setFreezeMessage] = useState<string | null>(null);
  const [freezing, setFreezing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const list = await source.reportVersions(launchId);
        if (cancelled) return;
        setVersions(list);
        setSelectedVersion((current) =>
          current !== null ? current : list.length > 0 ? list[list.length - 1].version : null,
        );
        if (list.length === 0) {
          setStatus("error");
          setError(
            "No frozen report version exists for this launch. A report is produced by freezing one at a basis sequence; nothing is generated on the fly.",
          );
        }
      } catch (e) {
        if (cancelled) return;
        setStatus("error");
        setError(e instanceof Error ? e.message : "Could not read the report version list.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, launchId]);

  // Read separately from the report, and never passed to the report builder.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const head = await source.headSeq(launchId);
        if (!cancelled) setHeadSeq(head);
      } catch {
        if (!cancelled) setHeadSeq(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, launchId]);

  useEffect(() => {
    if (selectedVersion === null) return;
    const version = versions.find((v) => v.version === selectedVersion);
    if (!version) return;
    let cancelled = false;
    setStatus("loading");
    setReport(null);
    void (async () => {
      try {
        const built = await loadFrozenReport(source, launchId, version, DEMO_AUTHORED_AAR);
        if (cancelled) return;
        setReport(built);
        setStatus("ready");
        setError(null);
      } catch (e) {
        if (cancelled) return;
        setStatus("error");
        setError(
          e instanceof Error
            ? e.message
            : "The report could not be rebuilt from its basis sequence.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [source, launchId, selectedVersion, versions]);

  const onFreeze = useCallback(async () => {
    if (headSeq === null) return;
    setFreezing(true);
    setFreezeMessage(null);
    const result = await submitCommand(freezeLaunchReportCommand(launchId, headSeq));
    setFreezing(false);
    if (result.ok) {
      setFreezeMessage(
        "FreezeLaunchReport accepted at sequence " +
          String(headSeq) +
          ". Recorded through sequence " +
          String(result.throughSeq) +
          (result.replayed ? " (idempotent replay: this basis was already frozen)." : "."),
      );
      const list = await source.reportVersions(launchId);
      setVersions(list);
    } else {
      setFreezeMessage("Not frozen. " + result.error.message);
    }
  }, [headSeq, launchId, source]);

  const onPrint = useCallback(() => {
    if (typeof window !== "undefined") window.print();
  }, []);

  return (
    <main className="aa">
      <div className="aa-wrap">
        <header className="aa-head">
          <p className="aa-kicker">After the launch — the proof</p>
          <h1>Launch report</h1>
          <p>
            The document the agency hands the brand to justify the invoice, and the one an insurer
            reads if something went wrong. Every figure states how it was obtained. A figure that
            was never measured says so instead of reading as a zero.
          </p>
          <AfterActionNav launchId={launchId} current="report" />
        </header>

        {report ? <OriginBanner origin={report.origin} /> : null}

        <section className="aa-section" id="versions">
          <h2>Versions</h2>
          <p className="aa-blurb">
            A frozen report is never edited. A correction produces a new version at a later basis
            sequence, and every earlier version stays exactly as it was issued, including the values
            the correction changed. Select a version to rebuild it from its own basis.
          </p>
          <div className="aa-versions">
            {versions.length === 0 ? (
              <div className="aa-empty">No version has been frozen for this launch.</div>
            ) : (
              versions.map((v) => (
                <button
                  type="button"
                  className="aa-version"
                  key={v.version}
                  data-active={v.version === selectedVersion}
                  aria-pressed={v.version === selectedVersion}
                  onClick={() => setSelectedVersion(v.version)}
                >
                  <span className="v">Version {v.version}</span>
                  <span>basis sequence {v.basisSeq}</span>
                  <span>frozen at sequence {v.frozenAtSeq}</span>
                  <span>signed {v.signatory === "" ? "not recorded" : v.signatory}</span>
                  <span>{v.authority === "" ? "authority not recorded" : v.authority}</span>
                  {v.supersedes !== null ? <span>supersedes v{v.supersedes}</span> : null}
                  {v.reason ? <span className="reason">{v.reason}</span> : null}
                </button>
              ))
            )}
          </div>

          <div className="aa-actions aa-noprint">
            <button type="button" className="aa-btn primary" onClick={onPrint} disabled={!report}>
              Print / save as PDF
            </button>
            <button
              type="button"
              className="aa-btn"
              onClick={() => {
                void onFreeze();
              }}
              disabled={freezing || headSeq === null}
            >
              {headSeq === null
                ? "Freeze a version (head sequence unknown)"
                : "Freeze a new version at sequence " + String(headSeq)}
            </button>
          </div>
          {freezeMessage ? <div className="aa-banner warn">{freezeMessage}</div> : null}
        </section>

        {status === "loading" ? (
          <div className="aa-skeleton">Rebuilding the report from its basis sequence…</div>
        ) : null}

        {status === "error" ? (
          <div className="aa-banner stop">
            <strong>The report could not be built.</strong> {error}
          </div>
        ) : null}

        {report ? (
          <>
            <div className="aa-banner frozen">
              <strong>
                {report.meta.launchName} — version {report.meta.version}, frozen at basis sequence{" "}
                {report.meta.basisSeq}.
              </strong>{" "}
              Projector version {report.meta.projectorVersion}. Phase at basis:{" "}
              {report.meta.phaseAtBasis}. Signed by{" "}
              {report.meta.signatory === "" ? "an unrecorded signatory" : report.meta.signatory} under{" "}
              {report.meta.authority === "" ? "an unrecorded authority" : report.meta.authority}, on
              the freeze event recorded at sequence {report.meta.frozenAtSeq}
              {report.meta.frozenAt === "" ? "" : " (" + report.meta.frozenAt + ")"}. Rebuild digest{" "}
              <code>{report.contentDigest}</code>.{" "}
              {report.meta.recordedDigest === null
                ? "No digest was recorded on the freeze event, so this rebuild cannot be checked against one."
                : report.meta.recordedDigest === report.contentDigest
                  ? "This matches the digest recorded at freeze time."
                  : "This does NOT match the digest recorded at freeze time (" +
                    report.meta.recordedDigest +
                    "). Treat the document as unverified and escalate."}
            </div>

            {report.sections.map((section) => (
              <SectionBlock key={section.id} section={section} report={report} />
            ))}

            <AarView aar={report.aar} />

            <section className="aa-section" id="method">
              <h2>How this document was produced</h2>
              <p className="aa-blurb">
                The report was rebuilt by reading the projection as of sequence{" "}
                {report.meta.basisSeq} and at {report.meta.ladderSeqs.length} earlier sequences for
                the attendance curve. No current projection was read: the interface this page was
                handed has no method that returns one. That is why freezing at a sequence and
                re-opening the document after later events produces the same bytes.
              </p>
              <ul className="aa-notes">
                <li>
                  Sample ladder: {report.meta.ladderSeqs.join(", ")}. The ladder is a pure function
                  of the first and basis sequences, so two rebuilds sample the same points.
                </li>
                <li>
                  Digest: {report.contentDigest}. Computed over canonical JSON of the document with
                  object keys sorted, so structurally identical documents digest identically. It is
                  a tamper-evidence check beside an event log, not a security primitive.
                </li>
                <li>
                  Ordering: every list in this document is ordered by recorded sequence. Device
                  clocks are shown as evidence and are never used to sort.
                </li>
              </ul>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
