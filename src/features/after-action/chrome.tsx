/**
 * Shared chrome for the three after-action surfaces.
 *
 * The origin banner is the important part. These surfaces read a projection
 * service when one is reachable and a local golden fixture when one is not, and
 * a reader must never have to guess which. A document that looks live when it
 * is a fixture would undermine the only thing this workstream is for.
 */
import type { ReactElement } from "react";
import type { SnapshotOrigin } from "./projection-source";

export type AfterActionSurface = "report" | "replay" | "claims";

export function AfterActionNav({
  launchId,
  current,
}: {
  launchId: string;
  current: AfterActionSurface;
}): ReactElement {
  const base = "/demo/" + encodeURIComponent(launchId);
  const items: readonly { href: string; label: string; id: AfterActionSurface }[] = [
    { href: base + "/report", label: "Launch report", id: "report" },
    { href: base + "/replay", label: "Replay", id: "replay" },
    { href: base + "/claims", label: "Claims register", id: "claims" },
  ];
  return (
    <nav className="aa-nav aa-noprint" aria-label="After-action surfaces">
      {items.map((item) => (
        <a key={item.id} href={item.href} aria-current={item.id === current ? "page" : undefined}>
          {item.label}
        </a>
      ))}
    </nav>
  );
}

export function OriginBanner({ origin }: { origin: SnapshotOrigin }): ReactElement | null {
  if (origin === "api") return null;
  return (
    <div className="aa-banner warn">
      <strong>Reading the local golden fixture, not a live projection.</strong> The projection
      endpoint for this launch is not reachable from this deployment, so the surface is showing the
      deterministic Cinder x Rook fixture. Every figure below is real in the sense that it was folded
      from a recorded sequence, and none of it came from a live launch.
    </div>
  );
}

export function LoadError({ message }: { message: string }): ReactElement {
  return (
    <div className="aa-banner stop">
      <strong>Could not read the projection.</strong> {message} Nothing is shown rather than
      something approximate: a partial answer here would be read as a complete one.
    </div>
  );
}
