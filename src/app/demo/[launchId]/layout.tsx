/**
 * The shell every demo view sits inside.
 *
 * The role comes from a cookie the session endpoint sets, which makes this
 * layout dynamic. That is the correct trade: a cached shell would show the
 * wrong audience to the visitor who just switched.
 */
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { DemoShell } from "@/features/platform/demo-shell";
import { DEMO_ROLE_COOKIE, parseDemoRole } from "@/features/platform/session";

export default async function DemoLaunchLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  const store = await cookies();
  const role = parseDemoRole(store.get(DEMO_ROLE_COOKIE)?.value);

  return (
    <DemoShell launchId={launchId} role={role}>
      {children}
    </DemoShell>
  );
}
