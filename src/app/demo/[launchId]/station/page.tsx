import type { Metadata } from "next";
import { StationPage, StationPicker } from "@/features/live-ops/station/station-view";

export const metadata: Metadata = {
  title: "Station — Stanchion",
  description:
    "The restricted station view: zone state, the verbatim script at its current version, the cutoff position and open actions. No commercial data.",
};

export default async function Station({
  params,
  searchParams,
}: {
  params: Promise<{ launchId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { launchId } = await params;
  const query = await searchParams;
  const raw = query.station;
  const station = Array.isArray(raw) ? raw[0] : raw;

  if (station === undefined || station === "") {
    return <StationPicker launchId={launchId} />;
  }
  return <StationPage launchId={launchId} station={station} />;
}
