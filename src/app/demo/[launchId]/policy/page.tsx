// Route stub. The surface lives in the planning workstream.
import { PolicyBuilderPage } from "@/features/planning/policy-builder";

export default async function Page({ params }: { params: Promise<{ launchId: string }> }) {
  const { launchId } = await params;
  return <PolicyBuilderPage launchId={launchId} />;
}
