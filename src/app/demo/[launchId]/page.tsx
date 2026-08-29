// Route stub. The launch index lives in the platform workstream.
import { LaunchOverview } from "@/features/platform/launch-overview";

export default async function Page({ params }: { params: Promise<{ launchId: string }> }) {
  const { launchId } = await params;
  return <LaunchOverview launchId={launchId} />;
}
