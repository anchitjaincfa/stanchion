"use client";
/**
 * Throughput and wait, as an operator control rather than a readout.
 *
 * Little's Law is evaluated in 5-minute buckets and the answer is a RANGE.
 * There is no field on this panel that asks for a queue position and no output
 * that gives one an ETA, because "you are number 340, you will be served at
 * 12:47" is the promise this product refuses to make.
 */
import { useState } from "react";
import { isMeasured } from "../../kernel/ports/provenance";
import { MetricStat, MetricValue, ProvenanceChip } from "./provenance-ui";
import type { LaneStage } from "./throughput";
import {
  BUCKET_MINUTES,
  EXACT_ETA_PROHIBITION,
  OBSERVED_RATE_POLICY,
  THROUGHPUT_METHOD_OPTIONS,
  planThroughput,
} from "./throughput";
import { UNIT, fmtDecimal, fmtInt } from "./units";
import "./planning.css";

function RemainingSparkline({
  points,
  peak,
}: {
  points: readonly { readonly slow: number; readonly fast: number }[];
  peak: number;
}) {
  if (points.length < 2 || peak <= 0) return null;
  const w = 560;
  const h = 90;
  const stepX = w / (points.length - 1);
  const path = (key: "slow" | "fast") =>
    points
      .map((p, i) => (i === 0 ? "M " : "L ") + i * stepX + " " + (h - (p[key] / peak) * (h - 6)))
      .join(" ");
  return (
    <svg
      viewBox={"0 0 " + w + " " + h}
      width="100%"
      height="90"
      role="img"
      aria-label="People remaining in the queue over five-minute buckets, fast and slow bounds."
      style={{ display: "block" }}
    >
      <path d={path("slow")} fill="none" stroke="var(--s-constrained)" strokeWidth="2" />
      <path d={path("fast")} fill="none" stroke="var(--s-forecast)" strokeWidth="2" strokeDasharray="4 3" />
    </svg>
  );
}

export function ThroughputPanel({
  initialStages,
  initialPeopleAhead,
}: {
  initialStages: readonly LaneStage[];
  initialPeopleAhead: number;
}) {
  const [lanes, setLanes] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const s of initialStages) initial[s.methodId] = s.lanes;
    return initial;
  });
  const [peopleAhead, setPeopleAhead] = useState(String(initialPeopleAhead));

  const stages: LaneStage[] = Object.keys(lanes)
    .filter((methodId) => lanes[methodId] > 0)
    .map((methodId) => ({ methodId, lanes: lanes[methodId] }));

  const peopleAheadNumber = Number(peopleAhead);
  const plan = planThroughput({
    stages,
    peopleAhead: Number.isFinite(peopleAheadNumber) ? peopleAheadNumber : 0,
  });

  const peak = Number.isFinite(peopleAheadNumber) ? peopleAheadNumber : 0;
  const points = plan.buckets.map((b) => ({ slow: b.remainingSlow, fast: b.remainingFast }));

  return (
    <div className="pl-card">
      <h3 style={{ margin: "0 0 4px", fontSize: "15px" }}>Throughput and wait</h3>
      <p className="pl-inline-note" style={{ marginTop: 0 }}>
        {plan.law}. {plan.steadyStateCaveat}
      </p>

      <div className="pl-tablewrap" style={{ marginTop: "14px" }}>
        <table className="pl-table" style={{ minWidth: "0" }}>
          <caption>Check-in stages in the entry path. Set lanes to zero to remove a stage.</caption>
          <thead>
            <tr>
              <th scope="col">Stage</th>
              <th scope="col">Per lane</th>
              <th scope="col">Lanes</th>
              <th scope="col">Stage rate</th>
              <th scope="col">Provenance</th>
            </tr>
          </thead>
          <tbody>
            {THROUGHPUT_METHOD_OPTIONS.map((m) => {
              const count = lanes[m.id] ?? 0;
              const isBinding = plan.bottleneck !== null && plan.bottleneck.methodId === m.id;
              return (
                <tr key={m.id} className={isBinding ? "is-blocking" : undefined}>
                  <td>
                    <strong>{m.label}</strong>
                    {m.isBottleneckFloor === true ? (
                      <div className="metric__detail">{m.note}</div>
                    ) : null}
                  </td>
                  <td className="num">
                    {fmtDecimal(m.peoplePerMinuteLow, 2)}–{fmtDecimal(m.peoplePerMinuteHigh, 2)} {UNIT.perMinute}
                  </td>
                  <td className="num">
                    <input
                      style={{ width: "68px" }}
                      inputMode="numeric"
                      value={String(count)}
                      aria-label={"Lanes for " + m.label}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setLanes({
                          ...lanes,
                          [m.id]: Number.isFinite(next) && next > 0 ? Math.floor(next) : 0,
                        });
                      }}
                    />
                  </td>
                  <td className="num">
                    {count > 0
                      ? fmtDecimal(m.peoplePerMinuteLow * count, 2) +
                        "–" +
                        fmtDecimal(m.peoplePerMinuteHigh * count, 2)
                      : "—"}
                  </td>
                  <td>
                    <ProvenanceChip tag={m.provenance} />
                    {m.source !== undefined ? <div className="metric__detail">{m.source}</div> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <label className="pl-field" style={{ marginTop: "14px", maxWidth: "260px" }}>
        <span>People ahead in the queue (L)</span>
        <input value={peopleAhead} onChange={(e) => setPeopleAhead(e.target.value)} inputMode="numeric" />
      </label>

      <div className={"banner " + (plan.bottleneck === null ? "banner--warn" : "banner--info")} style={{ marginTop: "14px" }}>
        <h3>{plan.bottleneck === null ? "No bottleneck to identify" : "Bottleneck: " + plan.bottleneck.label}</h3>
        <p>{plan.bottleneckReason}</p>
      </div>

      <div className="pl-grid" style={{ marginTop: "12px" }}>
        <MetricStat
          label={"Service rate at the bottleneck"}
          metric={plan.serviceRate}
          format={(v) => fmtDecimal(v.low, 2) + "–" + fmtDecimal(v.high, 2)}
          unit={UNIT.perMinute}
        />
        <MetricStat
          label={"Time to clear the queue (range)"}
          metric={plan.waitRange}
          format={(v) => fmtInt(v.lowMin) + "–" + fmtInt(v.highMin)}
          unit={UNIT.minutes}
        />
        <MetricStat
          label="Close cushion"
          metric={plan.closeCushion}
          format={fmtInt}
          unit={UNIT.minutes}
        />
      </div>

      {points.length >= 2 ? (
        <div style={{ marginTop: "14px" }}>
          <RemainingSparkline points={points} peak={peak} />
          <p className="pl-inline-note" style={{ marginTop: "4px" }}>
            People remaining per {BUCKET_MINUTES}-minute bucket. Solid line is the slow bound, dashed is the
            fast bound. The gap between them is the honest width of the answer.
          </p>
        </div>
      ) : null}

      {plan.buckets.length > 0 ? (
        <div className="pl-tablewrap" style={{ marginTop: "12px" }}>
          <table className="pl-table" style={{ minWidth: "0" }}>
            <caption>
              Little&apos;s Law evaluated bucket by bucket rather than once across the whole event. The first
              buckets after doors are the ones the steady-state form gets wrong.
            </caption>
            <thead>
              <tr>
                <th scope="col">Bucket</th>
                <th scope="col">Minutes</th>
                <th scope="col">Served (slow)</th>
                <th scope="col">Served (fast)</th>
                <th scope="col">Remaining (slow)</th>
                <th scope="col">Remaining (fast)</th>
              </tr>
            </thead>
            <tbody>
              {plan.buckets.map((b) => (
                <tr key={b.index}>
                  <td className="num">{b.index}</td>
                  <td className="num">
                    {b.fromMinute}–{b.toMinute}
                  </td>
                  <td className="num">{fmtDecimal(b.servedSlow, 1)}</td>
                  <td className="num">{fmtDecimal(b.servedFast, 1)}</td>
                  <td className="num">{fmtDecimal(b.remainingSlow, 0)}</td>
                  <td className="num">{fmtDecimal(b.remainingFast, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="banner banner--block" style={{ marginTop: "14px" }}>
        <h3>What this panel will not tell you</h3>
        <p>{EXACT_ETA_PROHIBITION}</p>
        <p style={{ marginTop: "6px" }}>
          Rate sourcing: {OBSERVED_RATE_POLICY.rule} Fewer than {OBSERVED_RATE_POLICY.minimumBuckets}{" "}
          valid observed buckets and {OBSERVED_RATE_POLICY.fallback.toLowerCase()}{" "}
          <ProvenanceChip tag={OBSERVED_RATE_POLICY.provenance} />
        </p>
      </div>

      {isMeasured(plan.waitRange) ? (
        <p className="pl-inline-note">
          Shown as a range on every guest-facing surface. The underlying figure is{" "}
          <MetricValue
            metric={plan.waitRange}
            inline
            detail={false}
            format={(v) => fmtInt(v.lowMin) + "–" + fmtInt(v.highMin) + " " + UNIT.minutes}
          />
          .
        </p>
      ) : null}
    </div>
  );
}
