import type { Metadata } from "next";
import { buildWorkforceView } from "@/features/workforce/fixture";
import { StaffingPlanner } from "@/features/workforce/staffing-planner";

export const metadata: Metadata = {
  title: "Staffing plan - Stanchion",
  description:
    "Required against assigned crew by role and hour, with the NFPA crowd-manager requirement and the security guidance range kept apart.",
};

export default async function StaffingPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <StaffingPlanner view={buildWorkforceView()} launchId={launchId} />;
}
