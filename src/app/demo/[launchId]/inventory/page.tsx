import type { Metadata } from "next";
import { InventoryBoardPage } from "@/features/live-ops/inventory/inventory-board";

export const metadata: Metadata = {
  title: "Inventory — Stanchion",
  description:
    "Units by state: expected, received, inspected, saleable, reserved, redeemed, held, damaged, staff-allocated and withdrawn. Never one number.",
};

export default async function Inventory({
  params,
}: {
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  return <InventoryBoardPage launchId={launchId} />;
}
