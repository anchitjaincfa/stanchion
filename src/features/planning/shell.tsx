/**
 * Shared chrome for the five planning surfaces.
 *
 * The BEFORE act of the product: the launch brief, the line, the wait, the
 * risk register, the rules and the permits. Everything here informs a human
 * decision; nothing here certifies anything.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import "./planning.css";

export type PlanningSurface = "brief" | "line" | "risk" | "policy" | "permits";

const SURFACES: readonly { readonly id: PlanningSurface; readonly label: string }[] = [
  { id: "brief", label: "Launch brief" },
  { id: "line", label: "Line designer" },
  { id: "risk", label: "Risk register" },
  { id: "policy", label: "Policy" },
  { id: "permits", label: "Permits" },
];

export function PlanningShell({
  launchId,
  active,
  title,
  lede,
  children,
}: {
  launchId: string;
  active: PlanningSurface;
  title: string;
  lede: string;
  children: ReactNode;
}) {
  return (
    <main className="pl">
      <header className="pl-head">
        <p className="pl-eyebrow">
          <Link href="/demo">Stanchion demo</Link> · Planning · {launchId}
        </p>
        <h1>{title}</h1>
        <p className="pl-lede">{lede}</p>
        <nav className="pl-nav" aria-label="Planning surfaces">
          <Link href={"/demo/" + launchId}>Console</Link>
          {SURFACES.map((s) => (
            <Link
              key={s.id}
              href={"/demo/" + launchId + "/" + s.id}
              aria-current={s.id === active ? "page" : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>
      </header>
      {children}
    </main>
  );
}

export function PlanningFooter({ children }: { children: ReactNode }) {
  return <footer className="pl-foot">{children}</footer>;
}

export function Banner({
  tone,
  title,
  children,
}: {
  tone: "ok" | "warn" | "block" | "info" | "evac";
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={"banner banner--" + tone} role={tone === "block" ? "alert" : undefined}>
      <h3>{title}</h3>
      {children}
    </div>
  );
}
