import type { Metadata } from "next";
import { PassLookup } from "@/features/comms-evidence/pass-lookup";

export const metadata: Metadata = {
  title: "Find your pass — Stanchion",
  description: "Enter the code printed on your pass to see where you stand in line.",
  robots: { index: false, follow: false },
};

export default function PassLookupPage() {
  return <PassLookup />;
}
