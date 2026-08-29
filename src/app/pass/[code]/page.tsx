import type { Metadata } from "next";
import { GuestPass } from "@/features/comms-evidence/guest-pass";

/**
 * Public, no login, one credential. Not indexed: a pass is a person's place in
 * a queue and has no business in a search result.
 */
export const metadata: Metadata = {
  title: "Your pass — Stanchion",
  description: "Where you stand in line, what has been promised, and what happens next.",
  robots: { index: false, follow: false },
};

export default async function GuestPassPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <GuestPass code={code} />;
}
