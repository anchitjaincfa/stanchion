/**
 * The two safety-adjacent numbers on the staffing page, deliberately rendered as
 * two different kinds of thing.
 *
 * LEFT   NFPA 101 crowd managers. A recognised standard with a fixed ratio. It
 *        produces a number, and the number is a requirement.
 *
 * RIGHT  Security guard guidance. Vendor practice, not law. It produces a RANGE
 *        and a prompt. The actual headcount comes from a named human who signed
 *        for it, and this product never computes one.
 *
 * The visual separation is load-bearing. An operator who reads the guard range
 * with the authority of the NFPA figure will believe a number that no regulator
 * ever wrote down.
 */
import type { Metric } from "../../kernel/ports/provenance";
import type { SecuritySignOff, StaffingRequirement } from "./model";
import type { GuardRange } from "./staffing";
import { MetricDisclosure, MetricValue, ProvenanceChip } from "./metric";
import { countRange, ratioLabel, titleCase } from "./format";
import {
  CROWD_MANAGER_REQUIREMENT,
  GUARD_LICENSING,
  NORMALISED_SECURITY_BANDS,
  SECURITY_GUIDANCE,
  securityGuidanceSpanLabel,
} from "./reference";
import { SignOffControl } from "./sign-off-control";

export function SafetyRequirements({
  launchId,
  occupantLoad,
  crowdManagers,
  securityRange,
  signOff,
  requirements,
  offsetSuffix,
}: {
  launchId: string;
  occupantLoad: Metric<number>;
  crowdManagers: Metric<number>;
  securityRange: Metric<GuardRange>;
  signOff: SecuritySignOff;
  requirements: readonly StaffingRequirement[];
  offsetSuffix: string;
}) {
  return (
    <div className="wf-safety-pair">
      <section className="wf-card wf-standard">
        <h3>
          Crowd managers <ProvenanceChip tag={CROWD_MANAGER_REQUIREMENT.provenance} />
        </h3>
        <span className="wf-role-kind">Fire and life safety requirement</span>
        <p className="wf-big">
          <MetricValue metric={crowdManagers} render={(value) => String(value)} showTag={false} />
          <small>trained crowd managers required</small>
        </p>
        <p className="wf-caveat">
          {CROWD_MANAGER_REQUIREMENT.source}:{" "}
          {ratioLabel(CROWD_MANAGER_REQUIREMENT.ratio.perOccupants)} occupants.
        </p>
        <MetricDisclosure metric={crowdManagers} />
        <p className="wf-caveat">
          Occupant load basis:{" "}
          <MetricValue metric={occupantLoad} render={(value) => String(value) + " present at once"} />
        </p>
        <MetricDisclosure metric={occupantLoad} />
      </section>

      <section className="wf-card wf-practice">
        <h3>
          Security guards <ProvenanceChip tag={SECURITY_GUIDANCE.provenance} />
        </h3>
        <span className="wf-role-kind">Guidance range, not a requirement</span>
        <p className="wf-big">
          <MetricValue
            metric={securityRange}
            render={(value) => countRange(value.low, value.high)}
            showTag={false}
          />
          <small>
            guards suggested for the {titleCase(signOff.riskBand)} band at {String(signOff.basisAttendees)}{" "}
            peak
          </small>
        </p>
        <p className="wf-caveat">{signOff.basisNote}</p>
        <MetricDisclosure metric={securityRange} />
        <SignOffControl
          launchId={launchId}
          requirements={requirements}
          signOff={signOff}
          offsetSuffix={offsetSuffix}
        />
      </section>

      <p className="wf-divider-note">
        <strong>These are not the same kind of number.</strong> The crowd-manager figure comes from{" "}
        {CROWD_MANAGER_REQUIREMENT.source}, a recognised life-safety standard, and applies whether or
        not anyone agrees with it. {CROWD_MANAGER_REQUIREMENT.note} The guard figure comes from
        security-industry guidance published across a range of{" "}
        {securityGuidanceSpanLabel()}; it is a starting point for a conversation and Stanchion will
        not turn a risk band into a headcount. A crowd manager is also not a brand ambassador with a
        different lanyard: the role carries evacuation, capacity-monitoring and escalation duties
        that are legally distinct.
      </p>
    </div>
  );
}

export function SecurityBandTable() {
  return (
    <>
      <div className="wf-scroll">
        <table className="wf-table">
          <thead>
            <tr>
              <th>Risk band</th>
              <th className="wf-wrap">Description</th>
              <th>Lighter end</th>
              <th>Heavier end</th>
            </tr>
          </thead>
          <tbody>
            {NORMALISED_SECURITY_BANDS.map((band) => (
              <tr key={band.risk}>
                <td>{titleCase(band.risk)}</td>
                <td className="wf-wrap">{band.description}</td>
                <td>{ratioLabel(band.attendeesPerGuardLight)}</td>
                <td>{ratioLabel(band.attendeesPerGuardHeavy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wf-caveat">
        <ProvenanceChip tag={SECURITY_GUIDANCE.provenance} /> {SECURITY_GUIDANCE.caveat}
      </p>
    </>
  );
}

export function GuardLicensingTable() {
  return (
    <>
      <div className="wf-scroll">
        <table className="wf-table">
          <thead>
            <tr>
              <th>State</th>
              <th>Credential</th>
              <th>Provenance</th>
              <th className="wf-wrap">Requirements</th>
            </tr>
          </thead>
          <tbody>
            {GUARD_LICENSING.map((entry) => (
              <tr key={entry.state}>
                <td>{entry.state}</td>
                <td>{entry.credential}</td>
                <td>
                  <ProvenanceChip tag={entry.provenance} />
                </td>
                <td className="wf-wrap">{entry.requirements}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wf-caveat">
        Two of these rows could not be verified against a primary source during research and are
        tagged accordingly. Confirm with the issuing authority before relying on them. Stanchion does
        not check anyone against a licensing register.
      </p>
    </>
  );
}
