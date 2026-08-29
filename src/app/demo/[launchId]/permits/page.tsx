// Route stub. The surface lives in the planning workstream.
import { PermitsChecklistPage } from "@/features/planning/permits-checklist";

type SearchParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0];
  return undefined;
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ launchId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { launchId } = await params;
  const query = await searchParams;
  return <PermitsChecklistPage launchId={launchId} cityId={firstValue(query.city)} />;
}
