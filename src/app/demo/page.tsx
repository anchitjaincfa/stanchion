// Route stub. The entrance lives in the platform workstream.
import type { Metadata } from "next";
import { DemoEntry } from "@/features/platform/demo-entry";

export const metadata: Metadata = {
  title: "Stanchion demo — Cinder x Rook, LA flagship drop",
  description:
    "A fixed 473-event launch: 684 in the line, 340 promised, 76 units withdrawn mid-drop, and a cutoff a named person had to approve.",
};

export default function Page() {
  return <DemoEntry />;
}
