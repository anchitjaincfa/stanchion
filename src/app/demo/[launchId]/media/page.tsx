import type { Metadata } from "next";
import { MediaRegister } from "@/features/comms-evidence/media-register";

export const metadata: Metadata = {
  title: "Media links and consent — Stanchion",
  description:
    "A register of externally hosted media links and the consent recorded against them. Not an asset manager.",
};

export default async function MediaPage({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <MediaRegister launchId={launchId} />;
}
