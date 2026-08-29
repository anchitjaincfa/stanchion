/**
 * /demo/[launchId]/claims — the claims register.
 *
 * Not insurance claims processing. The surface says so above the fold.
 */
import type { Metadata } from "next";
import { ClaimsRegisterView } from "@/features/after-action/claims-view";

export const metadata: Metadata = {
  title: "Claims register — Stanchion",
  description:
    "Links a complaint, injury, denied purchase, lost position or refund request to the credential, the governing policy version, the incident, the staff action and the evidence. Not insurance claims processing.",
};

export default async function ClaimsPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <ClaimsRegisterView launchId={launchId} />;
}
