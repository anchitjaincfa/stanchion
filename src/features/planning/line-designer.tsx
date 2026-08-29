"use client";
/**
 * The zone-graph line designer.
 *
 * A typed segment table plus a schematic. Not a freehand CAD editor: the line
 * is a list of typed segments with explicit dimensions, one explicitly chosen
 * capacity method each, and named downstream links. Every number on this
 * surface says which method produced it and in which unit.
 */
import { useState } from "react";
import type { ZoneSpec } from "../../contracts/commands";
import type { ZoneType } from "../../contracts/events";
import { isMeasured } from "../../kernel/ports/provenance";
import { CAPACITY_METHOD_IDS, methodPresentation } from "./capacity";
import type { CapacityMethodId } from "./capacity";
import { FlowInversionCallout, MethodBandTable, MethodComparison } from "./capacity-education";
import { describeResult, dispatchCommand } from "./command-client";
import type { DispatchState } from "./command-client";
import { ZONE_TYPES, ZONE_TYPE_LABEL, buildLinePlan, isQueuePath } from "./line-plan";
import { MetricStat, MetricValue } from "./provenance-ui";
import { ThroughputPanel } from "./throughput-panel";
import type { LaneStage } from "./throughput";
import { SchematicLegend, ZoneSchematic } from "./zone-schematic";
import { UNIT, fmtInt } from "./units";
import type { Metric } from "../../kernel/ports/provenance";
import "./planning.css";

interface DraftZone {
  readonly id: string;
  readonly label: string;
  readonly type: ZoneType;
  readonly areaText: string;
  readonly lengthText: string;
  readonly capacityMethod: CapacityMethodId;
  readonly paramText: string;
  readonly requiresAttendant: boolean;
  readonly downstreamText: string;
}

function toDraft(zone: ZoneSpec): DraftZone {
  return {
    id: zone.id,
    label: zone.label,
    type: zone.type,
    areaText: Number.isFinite(zone.areaSqFt) ? String(zone.areaSqFt) : "",
    lengthText: zone.lengthFt === undefined ? "" : String(zone.lengthFt),
    capacityMethod: zone.capacityMethod,
    paramText: String(zone.capacityParam),
    requiresAttendant: zone.requiresAttendant,
    downstreamText: zone.downstream.join(", "),
  };
}

function parseNumber(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "") return Number.NaN;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

function toSpec(draft: DraftZone): ZoneSpec {
  const length = parseNumber(draft.lengthText);
  return {
    id: draft.id,
    label: draft.label,
    type: draft.type,
    areaSqFt: parseNumber(draft.areaText),
    lengthFt: Number.isFinite(length) ? length : undefined,
    capacityMethod: draft.capacityMethod,
    capacityParam: parseNumber(draft.paramText),
    requiresAttendant: draft.requiresAttendant,
    downstream: draft.downstreamText
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== ""),
  };
}

function paramOptions(method: CapacityMethodId): readonly { readonly value: number; readonly label: string }[] {
  const presentation = methodPresentation(method);
  if (presentation.factors.length > 0) {
    return presentation.factors.map((f) => ({
      value: f.value,
      label: f.value + " — " + f.use.replace(/_/g, " "),
    }));
  }
  return presentation.bands.map((b) => ({ value: b.value, label: b.value + " — " + b.label }));
}

export function LineDesigner({
  launchId,
  initialZones,
  expectedPeakArrivals,
  throughputStages,
  peopleAhead,
}: {
  launchId: string;
  initialZones: readonly ZoneSpec[];
  expectedPeakArrivals: Metric<number>;
  throughputStages: readonly LaneStage[];
  peopleAhead: number;
}) {
  const [drafts, setDrafts] = useState<readonly DraftZone[]>(() => initialZones.map(toDraft));
  const [focusedId, setFocusedId] = useState<string>(initialZones.length > 0 ? initialZones[0].id : "");
  const [state, setState] = useState<DispatchState>({ phase: "idle" });

  const zones = drafts.map(toSpec);
  const plan = buildLinePlan(zones, expectedPeakArrivals);
  const focused: DraftZone | undefined = drafts.find((d) => d.id === focusedId) ?? drafts[0];

  function update(id: string, patch: Partial<DraftZone>) {
    setDrafts(drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    setState({ phase: "idle" });
  }

  function addSegment() {
    let n = drafts.length + 1;
    let id = "z-" + n;
    while (drafts.some((d) => d.id === id)) {
      n += 1;
      id = "z-" + n;
    }
    setDrafts([
      ...drafts,
      {
        id,
        label: "New segment " + n,
        type: "switchback",
        areaText: "",
        lengthText: "",
        capacityMethod: "fruin_sq_ft_per_person",
        paramText: "7",
        requiresAttendant: true,
        downstreamText: "",
      },
    ]);
    setFocusedId(id);
    setState({ phase: "idle" });
  }

  function removeSegment(id: string) {
    setDrafts(
      drafts
        .filter((d) => d.id !== id)
        .map((d) => ({
          ...d,
          downstreamText: d.downstreamText
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s !== "" && s !== id)
            .join(", "),
        })),
    );
    setState({ phase: "idle" });
  }

  async function publish() {
    if (!plan.validation.publishable) return;
    setState({ phase: "sending" });
    const result = await dispatchCommand(launchId, "PublishZoneGraph", { zones });
    setState(describeResult(result));
  }

  return (
    <>
      <section className="pl-section">
        <h2>The line, as typed segments</h2>
        <p>
          Seven segment types, each with a usable area in {UNIT.sqFt}, an optional length in {UNIT.ft}, and
          ONE explicitly selected capacity method. The chosen method is printed next to every number it
          produced. Clear a dimension and the graph stops being publishable — a total that silently skips a
          segment is worse than no total.
        </p>

        <div className="pl-tablewrap">
          <table className="pl-table" style={{ minWidth: "1080px" }}>
            <caption>
              Segment table. Select a row to see the band table for the method it uses.
            </caption>
            <thead>
              <tr>
                <th scope="col">Id</th>
                <th scope="col">Label</th>
                <th scope="col">Type</th>
                <th scope="col">Area ({UNIT.sqFt})</th>
                <th scope="col">Length ({UNIT.ft})</th>
                <th scope="col">Capacity method</th>
                <th scope="col">Parameter</th>
                <th scope="col">Attendant</th>
                <th scope="col">Downstream</th>
                <th scope="col">Capacity</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => {
                const segment = plan.byId[d.id];
                const options = paramOptions(d.capacityMethod);
                const presentation = methodPresentation(d.capacityMethod);
                return (
                  <tr
                    key={d.id}
                    onFocus={() => setFocusedId(d.id)}
                    style={d.id === focusedId ? { background: "var(--s-surface-2)" } : undefined}
                  >
                    <td>
                      <code>{d.id}</code>
                    </td>
                    <td>
                      <input
                        style={{ minWidth: "180px" }}
                        value={d.label}
                        aria-label={"Label for " + d.id}
                        onChange={(e) => update(d.id, { label: e.target.value })}
                      />
                    </td>
                    <td>
                      <select
                        value={d.type}
                        aria-label={"Type for " + d.id}
                        onChange={(e) => update(d.id, { type: e.target.value as ZoneType })}
                      >
                        {ZONE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {ZONE_TYPE_LABEL[t]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">
                      <input
                        style={{ width: "86px" }}
                        inputMode="decimal"
                        value={d.areaText}
                        aria-label={"Usable area in square feet for " + d.id}
                        onChange={(e) => update(d.id, { areaText: e.target.value })}
                      />
                    </td>
                    <td className="num">
                      <input
                        style={{ width: "74px" }}
                        inputMode="decimal"
                        value={d.lengthText}
                        aria-label={"Length in feet for " + d.id}
                        onChange={(e) => update(d.id, { lengthText: e.target.value })}
                      />
                    </td>
                    <td>
                      <select
                        value={d.capacityMethod}
                        aria-label={"Capacity method for " + d.id}
                        onChange={(e) => {
                          const next = e.target.value as CapacityMethodId;
                          const nextOptions = paramOptions(next);
                          update(d.id, {
                            capacityMethod: next,
                            paramText: nextOptions.length > 0 ? String(nextOptions[0].value) : d.paramText,
                          });
                        }}
                      >
                        {CAPACITY_METHOD_IDS.map((m) => (
                          <option key={m} value={m}>
                            {methodPresentation(m).label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        value={options.some((o) => String(o.value) === d.paramText) ? d.paramText : ""}
                        aria-label={"Published band for " + d.id}
                        onChange={(e) => update(d.id, { paramText: e.target.value })}
                      >
                        <option value="">custom…</option>
                        {options.map((o) => (
                          <option key={o.value} value={String(o.value)}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <input
                        style={{ width: "74px", marginTop: "4px" }}
                        inputMode="decimal"
                        value={d.paramText}
                        aria-label={"Capacity parameter for " + d.id}
                        onChange={(e) => update(d.id, { paramText: e.target.value })}
                      />
                      <div className="metric__detail">{presentation.unitLabel}</div>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={d.requiresAttendant}
                        aria-label={"Requires an attendant: " + d.id}
                        onChange={(e) => update(d.id, { requiresAttendant: e.target.checked })}
                      />
                    </td>
                    <td>
                      <input
                        style={{ minWidth: "150px" }}
                        value={d.downstreamText}
                        aria-label={"Downstream segment ids for " + d.id}
                        onChange={(e) => update(d.id, { downstreamText: e.target.value })}
                      />
                    </td>
                    <td>
                      {segment === undefined ? (
                        "—"
                      ) : (
                        <>
                          <MetricValue
                            metric={segment.capacity}
                            format={fmtInt}
                            unit={UNIT.people}
                            inline
                            detail={false}
                          />
                          <div className="metric__detail">
                            {segment.methodLabel} · {segment.paramLabel}
                            {segment.exactBand !== null ? " · " + segment.exactBand.label : null}
                            {segment.nfpaFactor !== null ? " · " + segment.nfpaFactor.use.replace(/_/g, " ") : null}
                          </div>
                          {isMeasured(segment.capacity) && segment.capacity.formula !== undefined ? (
                            <div className="metric__detail formula">{segment.capacity.formula}</div>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="pl-btn pl-btn--ghost"
                        style={{ padding: "4px 9px", fontSize: "12px" }}
                        onClick={() => removeSegment(d.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="pl-btnrow" style={{ marginTop: "12px" }}>
          <button type="button" className="pl-btn pl-btn--ghost" onClick={addSegment}>
            Add segment
          </button>
          <button
            type="button"
            className="pl-btn"
            onClick={publish}
            disabled={!plan.validation.publishable || state.phase === "sending"}
          >
            {state.phase === "sending" ? "Publishing…" : "Publish zone graph"}
          </button>
          <span className="pl-tag">PublishZoneGraph</span>
        </div>

        {state.phase === "committed" ? (
          <div className="banner banner--ok" style={{ marginTop: "12px" }}>
            <h3>Committed through sequence {state.throughSeq}</h3>
            <p>
              {state.replayed
                ? "Idempotency key already seen; the existing result was replayed rather than written again."
                : "The zone graph was appended as an event. The console projection will pick it up on its next poll."}
            </p>
          </div>
        ) : null}
        {state.phase === "rejected" ? (
          <div className="banner banner--block" style={{ marginTop: "12px" }} role="alert">
            <h3>Not published</h3>
            <p>{state.message}</p>
          </div>
        ) : null}
      </section>

      <section className="pl-section">
        <h2>Totals</h2>
        <div className="pl-grid">
          <MetricStat label="Total line capacity" metric={plan.totalCapacity} format={fmtInt} unit={UNIT.people} />
          <MetricStat
            label="Queue-path capacity"
            metric={plan.queuePathCapacity}
            format={fmtInt}
            unit={UNIT.people}
          />
          <MetricStat label="Queue linear footage" metric={plan.linearFeet} format={fmtInt} unit={UNIT.ft} />
          <MetricStat
            label="Headroom against expected peak"
            metric={plan.overflow.headroom}
            format={fmtInt}
            unit={UNIT.people}
          />
        </div>

        <div
          className={
            "banner " +
            (plan.overflow.kind === "shortfall"
              ? "banner--block"
              : plan.overflow.kind === "within_plan"
                ? "banner--ok"
                : "banner--warn")
          }
          style={{ marginTop: "14px" }}
          role={plan.overflow.kind === "shortfall" ? "alert" : undefined}
        >
          <h3>{plan.overflow.headline}</h3>
          <p>{plan.overflow.detail}</p>
          {plan.overflow.constrainingZoneId !== null ? (
            <p style={{ marginTop: "6px" }}>
              Narrowest queue-path segment: <code>{plan.overflow.constrainingZoneId}</code>.
            </p>
          ) : null}
        </div>

        {plan.validation.blockers.length > 0 ? (
          <div className="banner banner--block" role="alert">
            <h3>{plan.validation.blockers.length} blocker(s) — this graph cannot be published</h3>
            <ul>
              {plan.validation.blockers.map((b, i) => (
                <li key={b.field + i}>{b.message}</li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="banner banner--ok">
            <h3>Publishable</h3>
            <p>
              Every segment carries the dimensions its method needs and every downstream link resolves. This
              says the graph is complete, not that the line is safe.
            </p>
          </div>
        )}

        {plan.validation.warnings.length > 0 ? (
          <div className="banner banner--warn">
            <h3>{plan.validation.warnings.length} warning(s)</h3>
            <ul>
              {plan.validation.warnings.map((w, i) => (
                <li key={w.field + i}>{w.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="pl-inline-note">
          Single-file planning figure:{" "}
          <MetricValue
            metric={plan.singleFileLinearFtPerPerson}
            inline
            detail={false}
            format={(v) => String(v) + " " + UNIT.ft + "/person"}
          />
          . Shown for comparison only — it is not used to compute any capacity above.
        </p>
      </section>

      <section className="pl-section">
        <h2>Schematic</h2>
        <ZoneSchematic zones={zones} segments={plan.segments} />
        <SchematicLegend />
      </section>

      <section className="pl-section">
        <h2>The method you selected, and the ones you did not</h2>
        <FlowInversionCallout />
        <div className="pl-split">
          <div>
            {focused !== undefined ? (
              <>
                <p className="pl-inline-note" style={{ marginTop: 0 }}>
                  Showing the full band table for <strong>{focused.label}</strong> (
                  {methodPresentation(focused.capacityMethod).label}). Select another row to switch.
                </p>
                <MethodBandTable
                  methodId={focused.capacityMethod}
                  selectedParam={parseNumber(focused.paramText)}
                />
              </>
            ) : null}
          </div>
          <MethodComparison selected={focused !== undefined ? focused.capacityMethod : "fruin_sq_ft_per_person"} />
        </div>
      </section>

      <section className="pl-section">
        <h2>Throughput and wait</h2>
        <p>
          Capacity is how many people fit. Throughput is how fast they move through the door, and it is a
          different question with a different bottleneck. Queue-path segments in this plan:{" "}
          {zones.filter((z) => isQueuePath(z.type)).length} of {zones.length}.
        </p>
        <ThroughputPanel initialStages={throughputStages} initialPeopleAhead={peopleAhead} />
      </section>
    </>
  );
}
