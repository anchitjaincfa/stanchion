/**
 * The demo entrance.
 *
 * Not a menu. A visitor who lands here is two clicks from understanding what
 * the product is for, and a grid of feature cards would spend both of them.
 * Two sentences, then the console.
 */
import Link from "next/link";
import {
  CHECKED_IN,
  DEMO_LAUNCH_ID,
  DEMO_LAUNCH_NAME,
  EXPECTED_UNITS,
  FIXTURE_THROUGH_SEQ,
  GOLDEN_MARKERS,
  PROMISE_COUNT,
  RECEIVED_UNITS,
  WITHDRAWN_UNITS,
} from "@/demo";
import { demoHref } from "./session";
import "./platform.css";

export function DemoEntry() {
  return (
    <main className="sd-entry">
      <p className="sd-entry-kicker">Live demo</p>
      <h1 className="sd-entry-title">{DEMO_LAUNCH_NAME}</h1>

      <p className="sd-entry-lede">
        It is 10:17 on a Saturday morning, {CHECKED_IN} people are in the line outside a Melrose
        Avenue flagship, and {PROMISE_COUNT} of them have been told a pair is reserved for them.
        The brand has just withdrawn {WITHDRAWN_UNITS} pairs on a quality hold, and you are about
        to watch what a system does when the thing it promised stops being true.
      </p>

      <div className="sd-entry-cta">
        <Link className="sd-entry-primary" href={demoHref(DEMO_LAUNCH_ID, "live")}>
          Open the live console
        </Link>
        <Link className="sd-entry-secondary" href={demoHref(DEMO_LAUNCH_ID, "")}>
          Where things stand
        </Link>
      </div>

      <ol className="sd-entry-beats">
        <li>
          <span className="sd-entry-seq">seq {GOLDEN_MARKERS.baseline.seq}</span>
          <h2>{GOLDEN_MARKERS.baseline.headline}</h2>
          <p>{GOLDEN_MARKERS.baseline.narrative}</p>
        </li>
        <li>
          <span className="sd-entry-seq">seq {GOLDEN_MARKERS.crisis.seq}</span>
          <h2>{GOLDEN_MARKERS.crisis.headline}</h2>
          <p>{GOLDEN_MARKERS.crisis.narrative}</p>
        </li>
        <li>
          <span className="sd-entry-seq">seq {GOLDEN_MARKERS.response.seq}</span>
          <h2>{GOLDEN_MARKERS.response.headline}</h2>
          <p>{GOLDEN_MARKERS.response.narrative}</p>
        </li>
        <li>
          <span className="sd-entry-seq">seq {GOLDEN_MARKERS.frozen.seq}</span>
          <h2>{GOLDEN_MARKERS.frozen.headline}</h2>
          <p>{GOLDEN_MARKERS.frozen.narrative}</p>
        </li>
      </ol>

      <p className="sd-entry-foot">
        Everything you are about to read comes from one fixed sequence of {FIXTURE_THROUGH_SEQ}{" "}
        events. {RECEIVED_UNITS} of {EXPECTED_UNITS} expected units arrived; the other 34 stayed
        &ldquo;expected&rdquo; and back nothing. There is no random data anywhere in it, and
        resetting the demo replays exactly the same launch.
      </p>
    </main>
  );
}
