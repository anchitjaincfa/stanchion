"use client";

/**
 * Presentational primitives shared by the comms, client and media surfaces.
 *
 * These components decide nothing. Every string they render was decided by a
 * pure function in a view module, which is what makes the honesty rules
 * testable without a DOM.
 */
import type { ReactNode } from "react";
import type { MetricDisplay } from "./metric";
import "./shell.css";

export type Tone = "neutral" | "pending" | "unverified" | "bad" | "observed";

export function toneClass(tone: Tone): string {
  return "ce-chip ce-tone-" + tone;
}

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={toneClass(tone)}>{children}</span>;
}

export function SurfaceHeader({
  kicker,
  title,
  lede,
  throughSeq,
}: {
  kicker: string;
  title: string;
  lede: string;
  throughSeq?: number | null;
}) {
  return (
    <header className="ce-head">
      <p className="ce-kicker">{kicker}</p>
      <h1>{title}</h1>
      <p className="ce-lede">{lede}</p>
      {throughSeq === undefined ? null : (
        <p className="ce-seq">
          {throughSeq === null
            ? "recorded sequence not reported by the projection"
            : "through recorded sequence " + throughSeq}
        </p>
      )}
    </header>
  );
}

export function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="ce-panel">
      <h2>{title}</h2>
      {note === undefined ? null : <p className="ce-panel-note">{note}</p>}
      {children}
    </section>
  );
}

/**
 * The only way a figure reaches a screen on these surfaces. An unavailable
 * metric renders the word, in a different style, and never a digit.
 */
export function MetricValue({ display }: { display: MetricDisplay }) {
  return (
    <>
      <span className={display.available ? "ce-metric" : "ce-metric ce-unavailable"}>
        {display.text}
      </span>
      <span className="ce-metric-note">{display.note}</span>
    </>
  );
}

export function Notice({
  level,
  children,
}: {
  level: "info" | "warn" | "bad" | "good";
  children: ReactNode;
}) {
  return <div className={"ce-notice ce-notice-" + level}>{children}</div>;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="ce-field">
      <span>{label}</span>
      {children}
      {hint === undefined ? null : <small>{hint}</small>}
    </label>
  );
}

export function LoadingOrError({
  kind,
  detail,
  what,
}: {
  kind: "loading" | "unavailable";
  detail?: string;
  what: string;
}) {
  if (kind === "loading") {
    return <p className="ce-empty">Reading {what}…</p>;
  }
  return (
    <Notice level="warn">
      <strong>{what} unavailable.</strong> {detail ?? ""} Nothing is shown here rather than a
      stale or invented figure.
    </Notice>
  );
}

export function DemoNav({ launchId }: { launchId: string }) {
  const base = "/demo/" + launchId;
  return (
    <nav className="ce-nav">
      <a href={base + "/comms"}>Broadcasts</a>
      <a href={base + "/client"}>Client view</a>
      <a href={base + "/media"}>Media register</a>
    </nav>
  );
}
