/**
 * Staffing cost roll-up.
 *
 * An ESTIMATE, from published day-rate bands, against a role mapping that is
 * ours rather than the source's. It is rendered as a range because that is what
 * the source supports, and a single figure here would be an invented precision
 * on the largest line item of the activation.
 */
import type { CostRollUp } from "./staffing";
import { MetricDisclosure, MetricValue } from "./metric";
import { hoursLabel, money, moneyRange } from "./format";
import { DAY_RATES } from "./reference";

export function CostRollUpTable({ cost }: { cost: CostRollUp }) {
  if (cost.lines.length === 0) {
    return <p className="wf-empty">No covering shifts on the roster, so there is nothing to price.</p>;
  }
  return (
    <>
      <div className="wf-scroll">
        <table className="wf-table">
          <thead>
            <tr>
              <th>Role</th>
              <th>Cover</th>
              <th>Shifts</th>
              <th>Hours</th>
              <th className="wf-money">Low</th>
              <th className="wf-money">High</th>
            </tr>
          </thead>
          <tbody>
            {cost.lines.map((line) => (
              <tr key={line.role + String(line.standby)}>
                <td>{line.label}</td>
                <td>{line.standby ? "Standby" : "Primary"}</td>
                <td>{String(line.shiftCount)}</td>
                <td>{hoursLabel(line.hours)}</td>
                <td className="wf-money">{money(line.low)}</td>
                <td className="wf-money">{money(line.high)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={4}>
                <strong>Primary crew</strong>
              </td>
              <td className="wf-money" colSpan={2}>
                <MetricValue
                  metric={cost.primary}
                  render={(value) => moneyRange(value.low, value.high)}
                  showTag={false}
                />
              </td>
            </tr>
            <tr>
              <td colSpan={4}>
                <strong>Standby crew</strong>
              </td>
              <td className="wf-money" colSpan={2}>
                <MetricValue
                  metric={cost.standby}
                  render={(value) => moneyRange(value.low, value.high)}
                  showTag={false}
                />
              </td>
            </tr>
            <tr>
              <td colSpan={4}>
                <strong>Total staffing</strong>
              </td>
              <td className="wf-money" colSpan={2}>
                <MetricValue
                  metric={cost.total}
                  render={(value) => moneyRange(value.low, value.high)}
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="wf-caveat">
        Rate bands: {cost.hourlyBandNote} {DAY_RATES.source}.{" "}
        {cost.excludedShiftCount > 0
          ? String(cost.excludedShiftCount) +
            " shift(s) in a no-show or cancelled state are excluded from the roll-up, which may understate what is actually payable."
          : ""}
      </p>
      <MetricDisclosure metric={cost.total} />
    </>
  );
}
