/**
 * Where things stand: the launch index.
 *
 * The four marker states side by side, drawn from the fixture rather than from
 * a live projection, and labelled as such. Its job is orientation — a visitor
 * who arrives here should know within one screen what changed and where to look
 * at it.
 */
import Link from "next/link";
import {
  CUTOFF_CODE,
  FORECAST_BASIS_455,
  GOLDEN_MARKERS,
  GOLDEN_MARKER_ORDER,
  IMPAIRMENT_REASONING,
  MARKER_LABELS,
  generateFixture,
  markerState,
} from "@/demo";
import { measured } from "@/kernel/ports/provenance";
import { MetricValue } from "./states";
import { demoHref } from "./session";
import "./platform.css";

const events = generateFixture();

export function LaunchOverview({ launchId }: { launchId: string }) {
  return (
    <div className="sd-overview">
      <section className="sd-overview-intro">
        <h2>Where things stand</h2>
        <p>
          The launch ran, the brand withdrew stock mid-drop, a named person drew a cutoff, and the
          report was frozen. These are the four states the fixture reaches, computed from the event
          stream rather than stored anywhere.
        </p>
      </section>

      <ol className="sd-markers">
        {GOLDEN_MARKER_ORDER.map((name) => {
          const golden = GOLDEN_MARKERS[name];
          const state = markerState(events, golden.seq);
          return (
            <li key={name} className={"sd-marker sd-marker-" + name}>
              <header>
                <span className="sd-marker-seq">seq {golden.seq}</span>
                <h3>{MARKER_LABELS[name]}</h3>
              </header>
              <dl className="sd-marker-figures">
                <div>
                  <dt>Zone</dt>
                  <dd className={"sd-zone sd-zone-" + state.zoneState}>{state.zoneState}</dd>
                </div>
                <div>
                  <dt>Firm through</dt>
                  <dd className="sd-mono">
                    <MetricValue
                      metric={measured(state.contiguousFirmThrough ?? "none", "DERIVED", {
                        formula:
                          "greatest position where every preceding active party holds a physically backed reservation",
                        inputSeqs: [golden.seq],
                      })}
                      render={(value) => value}
                    />
                  </dd>
                </div>
                <div>
                  <dt>At risk</dt>
                  <dd className="sd-mono">{state.atRiskCount}</dd>
                </div>
                <div>
                  <dt>Saleable / reserved</dt>
                  <dd className="sd-mono">
                    {state.inventory.saleable} / {state.inventory.reserved}
                  </dd>
                </div>
                <div>
                  <dt>Withdrawn</dt>
                  <dd className="sd-mono">{state.inventory.withdrawn}</dd>
                </div>
                <div>
                  <dt>Open actions</dt>
                  <dd className="sd-mono">
                    {state.openRequiredActions.length === 0
                      ? "none"
                      : state.openRequiredActions.join(", ")}
                  </dd>
                </div>
              </dl>
              <p className="sd-marker-narrative">{golden.narrative}</p>
              <Link className="sd-marker-link" href={demoHref(launchId, "replay") + "?seq=" + String(golden.seq)}>
                Replay to this sequence
              </Link>
            </li>
          );
        })}
      </ol>

      <section className="sd-why">
        <h3>Why 92 promises are at risk when only 60 units went missing</h3>
        <p>
          The brand withdrew {IMPAIRMENT_REASONING.withdrawnUnits} units from lot_q. Free stock goes
          before reserved stock, so {IMPAIRMENT_REASONING.withdrawnFromFree} unpromised units went
          first and exactly {IMPAIRMENT_REASONING.arithmeticShortfall} promised units lost their
          backing. Sixty. Not ninety-two.
        </p>
        <p>
          All {IMPAIRMENT_REASONING.promisesMarkedAtRisk} promises against that lot are marked at
          risk anyway. The {IMPAIRMENT_REASONING.withdrawnUnits} units came out of a{" "}
          {IMPAIRMENT_REASONING.poolUnits}-unit pool backing{" "}
          {IMPAIRMENT_REASONING.poolPromises} promises, and units were never serial-bound to guests.
          Thirty-two pairs are still on the floor and nothing in the record says whose they are.
        </p>
        <p>
          Marking only the last sixty at risk would assert an allocation order between guest and
          unit that no event ever recorded, and it would tell thirty-two people their pair is
          reserved when the honest answer is that some thirty-two of ninety-two pairs exist and
          nobody knows which. So the whole pool goes at risk and a named approver draws the line at{" "}
          <span className="sd-mono">{CUTOFF_CODE}</span>.
        </p>
      </section>

      <section className="sd-forecast">
        <h3>The forecast is not the frontier</h3>
        <p>
          At sequence {FORECAST_BASIS_455.basisSeq} the forecast band runs{" "}
          <span className="sd-mono">{FORECAST_BASIS_455.lowThrough}</span> to{" "}
          <span className="sd-mono">{FORECAST_BASIS_455.highThrough}</span>, central{" "}
          <span className="sd-mono">{FORECAST_BASIS_455.centralThrough}</span>. The firm frontier is{" "}
          <span className="sd-mono">{CUTOFF_CODE}</span>. They are different numbers because they
          answer different questions, and collapsing them into one is the failure this product
          exists to prevent.
        </p>
        <ul className="sd-forecast-rows">
          <li>
            <span className="sd-mono">{FORECAST_BASIS_455.lowThrough}</span> low — lot_a in full plus
            only the {FORECAST_BASIS_455.lotQReverified} lot_q units the floor team physically
            re-counted.
          </li>
          <li>
            <span className="sd-mono">{FORECAST_BASIS_455.centralThrough}</span> central — every unit
            believed to be on the floor, {FORECAST_BASIS_455.unitsOnFloorCentral} of them.
          </li>
          <li>
            <span className="sd-mono">{FORECAST_BASIS_455.highThrough}</span> high — assumes a
            quarter of the {FORECAST_BASIS_455.expectedUnreceived} expected-but-unreceived units
            turn up. A forecast may model stock that has not arrived. A promise may not.
          </li>
        </ul>
        <p className="sd-forecast-caveat">{FORECAST_BASIS_455.caveat}</p>
      </section>
    </div>
  );
}
