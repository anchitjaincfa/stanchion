/**
 * Schematic render of the zone graph.
 *
 * Deliberately NOT a CAD editor. It is a legible diagram of a typed segment
 * list: one box per segment, sized so that box area tracks usable floor area,
 * placed in columns by how far it sits from the back of the line, with arrows
 * for the downstream links. There is no drag-and-drop geometry engine, because
 * a plan that looks like a survey drawing invites people to measure it.
 */
import type { ZoneSpec } from "../../contracts/commands";
import type { ZoneState } from "../../contracts/events";
import { isMeasured } from "../../kernel/ports/provenance";
import type { SegmentCapacity } from "./capacity";
import { ZONE_TYPE_LABEL } from "./line-plan";
import { UNIT, fmtInt } from "./units";
import "./planning.css";

const COL_WIDTH = 218;
const ROW_HEIGHT = 132;
const MAX_BOX_W = 168;
const MAX_BOX_H = 86;
const MIN_SCALE = 0.46;

const STATE_STROKE: Record<ZoneState, string> = {
  open: "var(--s-open)",
  constrained: "var(--s-constrained)",
  hold: "var(--s-hold)",
  evacuate: "var(--s-evacuate)",
};

interface Placed {
  readonly zone: ZoneSpec;
  readonly segment: SegmentCapacity;
  readonly state: ZoneState | null;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function computeDepths(zones: readonly ZoneSpec[]): Map<string, number> {
  const depth = new Map<string, number>();
  for (const z of zones) depth.set(z.id, 0);
  for (let pass = 0; pass < zones.length; pass += 1) {
    let changed = false;
    for (const z of zones) {
      const here = depth.get(z.id) ?? 0;
      for (const target of z.downstream) {
        if (!depth.has(target)) continue;
        if (here + 1 > (depth.get(target) ?? 0)) {
          depth.set(target, here + 1);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return depth;
}

function plannedState(segment: SegmentCapacity): ZoneState | null {
  if (segment.exactBand?.state !== undefined) return segment.exactBand.state;
  if (segment.nearestBand?.state !== undefined) return segment.nearestBand.state;
  return null;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}

export function ZoneSchematic({
  zones,
  segments,
}: {
  zones: readonly ZoneSpec[];
  segments: readonly SegmentCapacity[];
}) {
  if (zones.length === 0) {
    return <p className="pl-inline-note">No segments to draw.</p>;
  }

  const byId = new Map<string, SegmentCapacity>();
  for (const s of segments) byId.set(s.zoneId, s);

  const depth = computeDepths(zones);
  const columns = new Map<number, ZoneSpec[]>();
  let maxDepth = 0;
  for (const z of zones) {
    const d = depth.get(z.id) ?? 0;
    const bucket = columns.get(d);
    if (bucket === undefined) columns.set(d, [z]);
    else bucket.push(z);
    if (d > maxDepth) maxDepth = d;
  }

  let maxRows = 1;
  for (let d = 0; d <= maxDepth; d += 1) {
    const col = columns.get(d) ?? [];
    if (col.length > maxRows) maxRows = col.length;
  }

  let maxArea = 1;
  for (const z of zones) if (z.areaSqFt > maxArea) maxArea = z.areaSqFt;

  const placed: Placed[] = [];
  for (let d = 0; d <= maxDepth; d += 1) {
    const col = columns.get(d) ?? [];
    for (let i = 0; i < col.length; i += 1) {
      const zone = col[i];
      const segment = byId.get(zone.id);
      if (segment === undefined) continue;
      const ratio = zone.areaSqFt > 0 ? Math.sqrt(zone.areaSqFt / maxArea) : MIN_SCALE;
      const scale = Math.max(MIN_SCALE, Math.min(1, ratio));
      const w = MAX_BOX_W * scale;
      const h = MAX_BOX_H * scale;
      const slotX = d * COL_WIDTH;
      const slotY = i * ROW_HEIGHT;
      placed.push({
        zone,
        segment,
        state: plannedState(segment),
        x: slotX + (COL_WIDTH - 34 - w) / 2 + 8,
        y: slotY + (ROW_HEIGHT - h) / 2 + 10,
        w,
        h,
      });
    }
  }

  const width = (maxDepth + 1) * COL_WIDTH;
  const height = maxRows * ROW_HEIGHT + 20;
  const position = new Map<string, Placed>();
  for (const p of placed) position.set(p.zone.id, p);

  return (
    <div className="pl-tablewrap" style={{ padding: "8px" }}>
      <svg
        viewBox={"0 0 " + width + " " + height}
        width="100%"
        role="img"
        aria-label="Schematic of the zone graph: boxes sized by usable area, arrows showing downstream links."
        style={{ display: "block", minWidth: Math.min(width, 900) + "px" }}
      >
        <defs>
          <marker
            id="pl-arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--s-border-strong)" />
          </marker>
        </defs>

        {placed.map((p) =>
          p.zone.downstream.map((targetId) => {
            const target = position.get(targetId);
            if (target === undefined) return null;
            const x1 = p.x + p.w;
            const y1 = p.y + p.h / 2;
            const x2 = target.x;
            const y2 = target.y + target.h / 2;
            const midX = x1 + (x2 - x1) / 2;
            return (
              <path
                key={p.zone.id + "->" + targetId}
                d={"M " + x1 + " " + y1 + " C " + midX + " " + y1 + ", " + midX + " " + y2 + ", " + x2 + " " + y2}
                fill="none"
                stroke="var(--s-border-strong)"
                strokeWidth="1.5"
                markerEnd="url(#pl-arrow)"
              />
            );
          }),
        )}

        {placed.map((p) => {
          const stroke = p.state === null ? "var(--s-border-strong)" : STATE_STROKE[p.state];
          const capacity = p.segment.capacity;
          return (
            <g key={p.zone.id}>
              <rect
                x={p.x}
                y={p.y}
                width={p.w}
                height={p.h}
                rx="6"
                fill="var(--s-surface-2)"
                stroke={stroke}
                strokeWidth="1.5"
              />
              <text
                x={p.x + 10}
                y={p.y + 19}
                fill="var(--s-text)"
                fontSize="11"
                fontFamily="var(--s-sans)"
                fontWeight="600"
              >
                {truncate(p.zone.label, Math.max(10, Math.floor(p.w / 6.2)))}
              </text>
              <text
                x={p.x + 10}
                y={p.y + 34}
                fill="var(--s-text-faint)"
                fontSize="9"
                fontFamily="var(--s-mono)"
                letterSpacing="0.08em"
              >
                {ZONE_TYPE_LABEL[p.zone.type].toUpperCase()}
                {p.zone.requiresAttendant ? " · ATTENDED" : ""}
              </text>
              <text
                x={p.x + 10}
                y={p.y + p.h - 20}
                fill="var(--s-text)"
                fontSize="14"
                fontFamily="var(--s-mono)"
                fontWeight="600"
              >
                {isMeasured(capacity) ? fmtInt(capacity.value) : "—"}
              </text>
              <text
                x={p.x + 10}
                y={p.y + p.h - 7}
                fill="var(--s-text-dim)"
                fontSize="9"
                fontFamily="var(--s-mono)"
              >
                {isMeasured(capacity)
                  ? UNIT.people + " · " + fmtInt(p.zone.areaSqFt) + " " + UNIT.sqFt
                  : "capacity unavailable"}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function SchematicLegend() {
  return (
    <p className="pl-inline-note">
      Box area tracks usable floor area. Border colour is the zone state implied by the band the segment is
      planned at — <span className="pl-dot state-open" />
      open, <span className="pl-dot state-constrained" />
      constrained, <span className="pl-dot state-hold" />
      hold, <span className="pl-dot state-evacuate" />
      evacuate — and a grey border means the selected method publishes no state band. A planned state is a
      design intent, not a live measurement: Stanchion does not measure density.
    </p>
  );
}
