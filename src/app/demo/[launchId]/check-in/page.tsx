import type { Metadata } from "next";
import { CheckInPage } from "@/features/live-ops/check-in/check-in";

export const metadata: Metadata = {
  title: "Check-in — Stanchion",
  description:
    "Anonymous credentials bound to a queue entry. No identity document is stored; a policy-required ID check leaves only an attestation.",
};

export default async function CheckIn({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <CheckInPage launchId={launchId} />;
}
