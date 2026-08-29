"use client";

/**
 * Charts for the frozen report.
 *
 * Every series here is read out of the report model, which was built from
 * as-of snapshots. There is no random data and no smoothing: a chart that
 * interpolates is asserting values that were never observed, and this document
 * is read by people who may have to defend it.
 *
 * The x axis is RECORDED SEQUENCE on every chart that has one. It is labelled
 * that way so nobody mistakes it for a clock.
 */
import type { ReactElement } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AttendancePoint } from "./report-types";
import { REPLAY_MARKERS } from "./markers";
import { isMeasured } from "../../kernel/ports/provenance";
import type { Metric } from "../../kernel/ports/provenance";

const AXIS = { stroke: "#6b7480", fontSize: 11 } as const;
const GRID = "#2c323c";

const labelSequence = (label: unknown): string => "Recorded sequence " + String(label);

export function AttendanceChart({
  points,
  basisSeq,
}: {
  points: readonly AttendancePoint[];
  basisSeq: number;
}): ReactElement {
  const measuredPoints = points.filter((p) => !p.unavailable);
  if (measuredPoints.length < 2) {
    return (
      <div className="aa-chart">
        <div className="aa-empty">
          unavailable — insufficient data. Fewer than two sampled sequences carried a check-in
          count, so no curve can be drawn. This is not a flat line at zero.
        </div>
      </div>
    );
  }
  const data = points.map((p) => ({ seq: p.seq, checkedIn: p.checkedIn }));
  const markers = REPLAY_MARKERS.filter((m) => m.seq <= basisSeq);
  const seqs = points.map((p) => p.seq);
  const domain: [number, number] = [Math.min(...seqs), Math.max(...seqs)];
  return (
    <div className="aa-chart">
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 6, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="2 4" />
          <XAxis dataKey="seq" type="number" domain={domain} tick={AXIS} stroke={GRID} />
          <YAxis tick={AXIS} stroke={GRID} width={44} />
          <Tooltip
            labelFormatter={labelSequence}
            contentStyle={{ background: "#14171c", border: "1px solid #3d4550", fontSize: 12 }}
          />
          {markers.map((m) => (
            <ReferenceLine key={m.seq} x={m.seq} stroke="#a371f7" strokeDasharray="3 3" />
          ))}
          <Line
            type="linear"
            dataKey="checkedIn"
            stroke="#3fb950"
            strokeWidth={2}
            dot={{ r: 2 }}
            isAnimationActive={false}
            connectNulls={false}
          />
        </LineChart>
      </ResponsiveContainer>
      <div className="aa-chart-caption">
        Cumulative parties checked in, sampled at {String(points.length)} recorded sequences up to the
        basis. Straight segments join sampled points; nothing between two samples is asserted. Gaps
        are sequences where no check-in count was recorded, which is not the same as a count of zero.
        Dashed lines mark the named replay positions.
      </div>
    </div>
  );
}

export function WaitChart({
  distribution,
}: {
  distribution: Metric<{ min: number; median: number; p90: number; max: number; samples: number }>;
}): ReactElement {
  if (!isMeasured(distribution)) {
    return (
      <div className="aa-chart">
        <div className="aa-empty">
          unavailable — no wait distribution exists at the basis sequence, so there is nothing to
          plot. An empty chart is not a chart of zeros.
        </div>
      </div>
    );
  }
  const v = distribution.value;
  const data = [
    { label: "min", minutes: v.min },
    { label: "median", minutes: v.median },
    { label: "p90", minutes: v.p90 },
    { label: "max", minutes: v.max },
  ];
  const colours = ["#3fb950", "#58a6ff", "#d29922", "#f85149"];
  return (
    <div className="aa-chart">
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} margin={{ top: 6, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="2 4" vertical={false} />
          <XAxis dataKey="label" tick={AXIS} stroke={GRID} />
          <YAxis tick={AXIS} stroke={GRID} width={44} />
          <Tooltip
            cursor={{ fill: "#1b1f26" }}
            contentStyle={{ background: "#14171c", border: "1px solid #3d4550", fontSize: 12 }}
          />
          <Bar dataKey="minutes" isAnimationActive={false}>
            {data.map((row, i) => (
              <Cell key={row.label} fill={colours[i % colours.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="aa-chart-caption">
        Minutes, over {String(v.samples)} staff-taken point samples. p90 is nearest rank, so every
        bar is a wait somebody actually had. No average is shown, because an average would hide the
        tail this chart exists to show.
      </div>
    </div>
  );
}

export function InventoryChart({
  rows,
}: {
  rows: readonly { readonly state: string; readonly units: number }[];
}): ReactElement {
  const nonZero = rows.filter((r) => r.units > 0);
  if (nonZero.length === 0) {
    return (
      <div className="aa-chart">
        <div className="aa-empty">
          No units were recorded in any inventory state at the basis sequence.
        </div>
      </div>
    );
  }
  const colour = (state: string): string => {
    if (state === "withdrawn" || state === "damaged") return "#f85149";
    if (state === "reserved") return "#3fb950";
    if (state === "saleable") return "#58a6ff";
    if (state === "redeemed") return "#a371f7";
    return "#d29922";
  };
  return (
    <div className="aa-chart">
      <ResponsiveContainer width="100%" height={Math.max(160, nonZero.length * 38)}>
        <BarChart data={nonZero.slice()} layout="vertical" margin={{ top: 6, right: 24, bottom: 4, left: 8 }}>
          <CartesianGrid stroke={GRID} strokeDasharray="2 4" horizontal={false} />
          <XAxis type="number" tick={AXIS} stroke={GRID} />
          <YAxis type="category" dataKey="state" tick={AXIS} stroke={GRID} width={110} />
          <Tooltip
            cursor={{ fill: "#1b1f26" }}
            contentStyle={{ background: "#14171c", border: "1px solid #3d4550", fontSize: 12 }}
          />
          <Bar dataKey="units" isAnimationActive={false}>
            {nonZero.map((row) => (
              <Cell key={row.state} fill={colour(row.state)} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <div className="aa-chart-caption">
        Units by state on the floor at the basis sequence. States holding no units are omitted from
        the chart and shown as an explicit zero in the table above, so a reader can tell an empty
        bucket from an absent measurement.
      </div>
    </div>
  );
}
