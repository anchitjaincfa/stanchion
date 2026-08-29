/**
 * A small block for the "what this does and does not claim" note that sits at
 * the foot of every after-action surface.
 *
 * It has its own component because the note is not decoration. Each of these
 * surfaces can be mistaken for something it is not - a certification, an
 * adjudication, a live view - and the correction belongs on the page rather
 * than in a hand-over conversation nobody records.
 */
import type { ReactElement } from "react";

export function AfterActionSurfaceNote({
  heading,
  points,
}: {
  heading: string;
  points: readonly string[];
}): ReactElement {
  return (
    <section className="aa-section" id="surface-note">
      <h2>{heading}</h2>
      <ul className="aa-notes">
        {points.map((point, i) => (
          <li key={String(i)}>{point}</li>
        ))}
      </ul>
    </section>
  );
}
