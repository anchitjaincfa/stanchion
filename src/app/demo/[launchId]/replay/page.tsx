/**
 * /demo/[launchId]/replay — the recorded-sequence scrubber.
 */
import type { Metadata } from "next";
import { ReplayView } from "@/features/after-action/replay-view";

export const metadata: Metadata = {
  title: "Replay — Stanchion",
  description:
    "Stand anywhere in the recorded stream and see what was true, and what had been promised, at that position. The axis is recorded sequence, never a clock.",
};

export default async function ReplayPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <ReplayView launchId={launchId} />;
}
