/**
 * /demo/[launchId]/report — the frozen launch report.
 *
 * A server component that does nothing but resolve the route parameter. The
 * report itself is built in the client component, which reads the projection
 * through an interface that cannot return current state; that constraint is the
 * reason a report frozen at sequence N survives event N+1 unchanged.
 */
import type { Metadata } from "next";
import { LaunchReportView } from "@/features/after-action/report-view";

export const metadata: Metadata = {
  title: "Launch report — Stanchion",
  description:
    "The frozen launch report. Every figure states how it was obtained; a figure that was never measured says so rather than reading as zero.",
};

export default async function LaunchReportPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <LaunchReportView launchId={launchId} />;
}
