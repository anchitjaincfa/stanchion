"use client";

/** Live-ops surface navigation and the polling status strip. */
import Link from "next/link";
import type { ReactNode } from "react";
import type { PollState } from "../lib/polling";
import { ActorBar } from "./actor";

const SURFACES: readonly { readonly slug: string; readonly label: string }[] = [
  { slug: "live", label: "Console" },
  { slug: "check-in", label: "Check-in" },
  { slug: "inventory", label: "Inventory" },
  { slug: "incidents", label: "Incidents" },
  { slug: "station", label: "Station" },
];

export function LiveOpsTopBar(props: {
  launchId: string;
  title: string;
  current: string;
  children?: ReactNode;
}) {
  return (
    <div className="lo-top lo-noprint">
      <span className="lo-mark">STANCHION</span>
      <h1>{props.title}</h1>
      <nav className="lo-nav" aria-label="Live operations">
        {SURFACES.map((surface) => (
          <Link
            key={surface.slug}
            href={"/demo/" + props.launchId + "/" + surface.slug}
            aria-current={surface.slug === props.current ? "page" : undefined}
          >
            {surface.label}
          </Link>
        ))}
      </nav>
      <span className="lo-spacer" />
      {props.children}
      <ActorBar />
    </div>
  );
}

export function ConnectionStrip<S>({
  state,
  onRefresh,
  onResync,
}: {
  state: PollState<S>;
  onRefresh: () => void;
  onResync: () => void;
}) {
  const dot =
    state.outcome === "error"
      ? "is-error"
      : state.outcome === "reset" || state.outcome === "resync"
        ? "is-reset"
        : state.snapshot === null
          ? "is-stale"
          : "is-live";

  return (
    <div className="lo-conn">
      <span className={"lo-dot " + dot} aria-hidden="true" />
      <span>
        seq {state.throughSeq}/{state.highWatermark} · poll {state.polls} · {state.retryAfterMs}ms
      </span>
      <button type="button" className="lo-btn is-ghost" onClick={onRefresh}>
        Poll now
      </button>
      <button type="button" className="lo-btn is-ghost" onClick={onResync}>
        Resync
      </button>
    </div>
  );
}

export function PollDiagnostics<S>({ state }: { state: PollState<S> }) {
  const rows: string[] = [];
  if (state.error !== null) rows.push(state.error);
  if (state.discardReason !== null) {
    rows.push(
      "Local state discarded " + String(state.discardCount) + " time(s). " + state.discardReason,
    );
  }
  for (const warning of state.warnings) rows.push(warning);
  if (rows.length === 0) return null;
  return (
    <div className="lo-warn lo-noprint" role="status">
      {rows.map((row) => (
        <div key={row}>{row}</div>
      ))}
    </div>
  );
}
