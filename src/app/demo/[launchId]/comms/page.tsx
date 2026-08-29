import type { Metadata } from "next";
import { BroadcastConsole } from "@/features/comms-evidence/broadcast-console";

export const metadata: Metadata = {
  title: "Broadcasts and dispatch evidence — Stanchion",
  description:
    "Compose a broadcast for a snapshotted audience, approve it, attempt dispatch, and keep every attempt as permanent evidence.",
};

export default async function CommsPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <BroadcastConsole launchId={launchId} />;
}
