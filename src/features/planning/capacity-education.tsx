/**
 * The education panel that sits next to the method selection.
 *
 * The whole band table is on screen, not hidden behind a tooltip, because the
 * operator is choosing between three standards that measure different things.
 * The flow-inversion fact is at the top, because it is the one that is
 * counter-intuitive and the one that gets people hurt.
 */
import { Fragment } from "react";
import { ALL_METHOD_PRESENTATIONS, FLOW_INVERSION_FACT, NO_BLEND_RULE, methodPresentation } from "./capacity";
import type { CapacityMethodId } from "./capacity";
import { ProvenanceChip } from "./provenance-ui";
import { CROWD_DENSITY } from "./reference";
import { UNIT, fmtDecimal } from "./units";
import "./planning.css";

export function FlowInversionCallout() {
  return (
    <div className="banner banner--warn">
      <h3>Denser is not faster</h3>
      <p>
        {FLOW_INVERSION_FACT.headline}{" "}
        {FLOW_INVERSION_FACT.band !== null ? FLOW_INVERSION_FACT.band.note : null}
      </p>
      <p style={{ marginTop: "8px" }}>
        <ProvenanceChip tag={FLOW_INVERSION_FACT.provenance} /> {FLOW_INVERSION_FACT.source}
      </p>
    </div>
  );
}

export function MethodBandTable({
  methodId,
  selectedParam,
}: {
  methodId: CapacityMethodId;
  selectedParam: number;
}) {
  const method = methodPresentation(methodId);

  if (method.factors.length > 0) {
    return (
      <div className="pl-tablewrap">
        <table className="pl-table" style={{ minWidth: "0" }}>
          <caption>
            {method.label} — {method.source ?? "source not recorded"}. Occupant load factors, {UNIT.perSqFt}.
          </caption>
          <thead>
            <tr>
              <th scope="col">Use</th>
              <th scope="col">Factor</th>
              <th scope="col">Basis</th>
              <th scope="col">Provenance</th>
            </tr>
          </thead>
          <tbody>
            {method.factors.map((f) => (
              <tr key={f.use} style={f.value === selectedParam ? { background: "var(--s-surface-3)" } : undefined}>
                <td>
                  {f.value === selectedParam ? <strong>{f.use.replace(/_/g, " ")}</strong> : f.use.replace(/_/g, " ")}
                </td>
                <td className="num">{fmtDecimal(f.value, 0)}</td>
                <td>{f.basis}</td>
                <td>
                  <ProvenanceChip tag={f.provenance} />
                  {f.caveat !== undefined ? <div className="metric__detail">{f.caveat}</div> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="pl-tablewrap">
      <table className="pl-table" style={{ minWidth: "0" }}>
        <caption>
          {method.label} — {method.source ?? "source not recorded"}. The selected band is highlighted.
          {method.note !== null ? " " + method.note : null}
        </caption>
        <thead>
          <tr>
            <th scope="col">{method.paramNoun}</th>
            <th scope="col">Means</th>
            <th scope="col">Implied state</th>
          </tr>
        </thead>
        <tbody>
          {method.bands.map((b) => (
            <tr key={b.value} style={b.value === selectedParam ? { background: "var(--s-surface-3)" } : undefined}>
              <td className="num">
                {fmtDecimal(b.value, b.value % 1 === 0 ? 0 : 1)} {method.unitLabel}
              </td>
              <td>
                {b.value === selectedParam ? <strong>{b.label}</strong> : b.label}
                {b.note !== undefined ? <div className="metric__detail">{b.note}</div> : null}
              </td>
              <td>
                {b.state === undefined ? (
                  "—"
                ) : (
                  <>
                    <span className={"pl-dot state-" + b.state} />
                    {b.state}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MethodComparison({ selected }: { selected: CapacityMethodId }) {
  return (
    <div className="pl-card">
      <h3 style={{ margin: "0 0 6px", fontSize: "14px" }}>Why one method and not an average</h3>
      <p className="pl-inline-note" style={{ marginTop: 0 }}>
        {NO_BLEND_RULE}
      </p>
      <dl className="pl-kv" style={{ marginTop: "12px" }}>
        {ALL_METHOD_PRESENTATIONS.map((m) => (
          <Fragment key={m.id}>
            <dt>{m.id === selected ? "▸ " + m.label : m.label}</dt>
            <dd>
              {m.question} <ProvenanceChip tag={m.provenance} />
            </dd>
          </Fragment>
        ))}
      </dl>
      <p className="pl-inline-note">{CROWD_DENSITY.zoneStateNote}</p>
    </div>
  );
}
