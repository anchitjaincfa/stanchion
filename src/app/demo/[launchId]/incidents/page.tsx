import type { Metadata } from "next";
import { IncidentLogPage } from "@/features/live-ops/incidents/incident-log";

export const metadata: Metadata = {
  title: "Incidents — Stanchion",
  description:
    "An ICS-214 activity log ordered by recorded sequence, with an S1–S4 ladder adapted from the IT SEV model and labelled as such.",
};

export default async function Incidents({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <IncidentLogPage launchId={launchId} />;
}
