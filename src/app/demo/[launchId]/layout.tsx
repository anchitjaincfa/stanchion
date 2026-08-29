/**
 * The shell every demo view sits inside.
 *
 * The role comes from the same signed `stanchion_session` cookie every
 * operational API reads (`currentSession()` in `@/server/session`), which
 * makes this layout dynamic. That is the correct trade: a cached shell would
 * show the wrong audience to the visitor who just switched. There is
 * deliberately no second, unsigned role cookie here — the chrome and the APIs
 * must always agree on who is looking, or the nav offers routes the server
 * then refuses.
 */
import type { ReactNode } from "react";
import { DemoShell } from "@/features/platform/demo-shell";
import { currentSession } from "@/server/session";

export default async function DemoLaunchLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ launchId: string }>;
}) {
  const { launchId } = await params;
  const session = await currentSession();

  return (
    <DemoShell launchId={launchId} role={session.role}>
      {children}
    </DemoShell>
  );
}
