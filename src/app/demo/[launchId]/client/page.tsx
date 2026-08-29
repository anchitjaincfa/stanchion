import type { Metadata } from "next";
import { ClientLiveView } from "@/features/comms-evidence/client-live";

export const metadata: Metadata = {
  title: "Client view — Stanchion",
  description:
    "The brand's read-only window on a live launch: approved operational facts and who approved them.",
};

export default async function ClientPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <ClientLiveView launchId={launchId} />;
}
