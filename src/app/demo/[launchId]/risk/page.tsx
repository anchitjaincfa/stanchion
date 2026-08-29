// Route stub. The surface lives in the planning workstream.
import { RiskRegisterPage } from "@/features/planning/risk-register";

export default async function Page({ params }: { params: Promise<{ launchId: string }> }) {
  const { launchId } = await params;
  return <RiskRegisterPage launchId={launchId} />;
}
