"use client";

/**
 * Renders the permission-denied state when the visitor navigates to a view
 * outside their role.
 *
 * This is a NAVIGATION affordance, not redaction. Redaction happens on the
 * server, which materialises one pre-redacted projection per audience class;
 * declining to render a child here would be worthless on its own, and the two
 * mechanisms are deliberately not confused with each other.
 */
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { routeForSegment, segmentFromPath, type DemoRole } from "./session";
import { PermissionDenied } from "./states";

export function DemoGuard({ role, children }: { role: DemoRole; children: ReactNode }) {
  const pathname = usePathname();
  const segment = segmentFromPath(pathname);
  if (segment === null) return <>{children}</>;

  const route = routeForSegment(segment);
  if (route === null) return <>{children}</>;
  if (route.audience.includes(role)) return <>{children}</>;

  return (
    <PermissionDenied viewLabel={route.label} role={role} allowed={route.audience} />
  );
}
