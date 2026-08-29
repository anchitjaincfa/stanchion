// Route stub. The guest-facing rules page lives in the planning workstream.
import type { Metadata } from "next";
import { PublicRulesPage } from "@/features/planning/public-rules";

export const metadata: Metadata = {
  title: "Rules for the line",
  description:
    "The rules in force for this launch, in the version currently published. A place in the line is a forecast, not a guarantee.",
};

export default async function Page({ params }: { params: Promise<{ launchId: string }> }) {
  const { launchId } = await params;
  return <PublicRulesPage launchId={launchId} />;
}
