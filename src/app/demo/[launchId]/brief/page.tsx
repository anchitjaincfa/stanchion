// Route stub. The surface lives in the planning workstream.
import { LaunchBriefPage } from "@/features/planning/launch-brief";

export default async function Page({ params }: { params: Promise<{ launchId: string }> }) {
  const { launchId } = await params;
  return <LaunchBriefPage launchId={launchId} />;
}
