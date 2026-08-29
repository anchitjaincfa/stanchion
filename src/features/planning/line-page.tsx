/**
 * The line surface: server shell around the interactive designer.
 */
import { LineDesigner } from "./line-designer";
import { getPlanningSnapshot } from "./seed";
import { PlanningFooter, PlanningShell } from "./shell";
import { REFERENCE_VERIFIED_AS_OF } from "./reference";
import "./planning.css";

export function LinePage({ launchId }: { launchId: string }) {
  const snapshot = getPlanningSnapshot(launchId);

  return (
    <PlanningShell
      launchId={launchId}
      active="line"
      title="Line designer"
      lede={
        "A typed segment graph, not a drawing. Each segment names one capacity method and one parameter, " +
        "and the method that produced a number is printed beside it. Nothing here certifies that the line " +
        "is safe; it makes the arithmetic and its sources visible to the person who has to decide."
      }
    >
      <LineDesigner
        launchId={launchId}
        initialZones={snapshot.zones}
        expectedPeakArrivals={snapshot.brief.expectedPeakArrivals}
        throughputStages={snapshot.throughputStages}
        peopleAhead={snapshot.peopleAhead}
      />

      <PlanningFooter>
        <p>
          Density bands, occupant load factors and throughput rates are read from{" "}
          <code>contracts/reference/crowd-density.json</code> and{" "}
          <code>contracts/reference/throughput.json</code>, verified as of {REFERENCE_VERIFIED_AS_OF}. Fruin&apos;s
          A–F level-of-service letter grades were not verified in research and are deliberately absent — this
          surface will not invent them.
        </p>
        <p>
          Stanchion does not measure density and does not ask crew to eyeball persons/m² as if it were
          instrumentation. A zone state is an operator judgement recorded with an actor, an authority and a
          reason.
        </p>
      </PlanningFooter>
    </PlanningShell>
  );
}
