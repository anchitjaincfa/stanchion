import type { Metadata } from "next";
import { LiveOpsConsolePage } from "@/features/live-ops/console/console";

export const metadata: Metadata = {
  title: "Live operations — Stanchion",
  description:
    "The operator console: the promise ledger's three frontiers kept separate, zone states, required actions, inventory by state and open incidents.",
};

export default async function LivePage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <LiveOpsConsolePage launchId={launchId} />;
}
