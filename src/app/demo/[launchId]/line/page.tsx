// Route stub. The surface lives in the planning workstream.
import { LinePage } from "@/features/planning/line-page";

export default async function Page({ params }: { params: Promise<{ launchId: string }> }) {
  const { launchId } = await params;
  return <LinePage launchId={launchId} />;
}
