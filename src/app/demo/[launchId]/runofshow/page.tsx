import type { Metadata } from "next";
import { buildWorkforceView } from "@/features/workforce/fixture";
import { RunOfShowSurface } from "@/features/workforce/run-of-show";

export const metadata: Metadata = {
  title: "Run of show - Stanchion",
  description:
    "Minute-by-minute schedule with owners, dependencies and recorded actual times. Printable.",
};

export default async function RunOfShowPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <RunOfShowSurface view={buildWorkforceView()} launchId={launchId} />;
}
