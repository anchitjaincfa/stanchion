import type { Metadata } from "next";
import { buildWorkforceView } from "@/features/workforce/fixture";
import { ReadinessSurface } from "@/features/workforce/readiness-gates";

export const metadata: Metadata = {
  title: "Readiness - Stanchion",
  description:
    "Readiness gates with their owners and evidence, consuming the DIM-ICE risk register and the staffing coverage grid.",
};

export default async function ReadinessPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <ReadinessSurface view={buildWorkforceView()} launchId={launchId} />;
}
