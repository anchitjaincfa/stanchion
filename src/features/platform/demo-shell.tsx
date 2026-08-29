/**
 * The chrome around every view of the demo launch.
 *
 * A persistent banner, a persistent role switcher, a persistent reset, and
 * navigation that reflects the audience. The sub-routes belong to other
 * workstreams; this is the frame they hang in.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { DEMO_LAUNCH_NAME, DEMO_TIMEZONE, FIXTURE_THROUGH_SEQ } from "@/demo";
import { DemoGuard } from "./demo-guard";
import { DemoNav } from "./demo-nav";
import { ResetControl } from "./reset-control";
import { RoleSwitcher } from "./role-switcher";
import { demoHref, type DemoRole } from "./session";
import "./platform.css";

export function DemoShell({
  launchId,
  role,
  children,
}: {
  launchId: string;
  role: DemoRole;
  children: ReactNode;
}) {
  return (
    <div className="sd-shell">
      <p className="sd-banner" role="note">
        <span className="sd-banner-dot" aria-hidden="true" />
        <strong>Demo data.</strong> No real guests, no real stock, no real permits, no real
        approvals. One fixed {FIXTURE_THROUGH_SEQ}-event fixture, replayed identically on every
        reset. Nothing here is generated at random.
      </p>

      <header className="sd-head">
        <div className="sd-head-id">
          <Link className="sd-wordmark" href="/">
            STANCHION
          </Link>
          <div>
            <h1 className="sd-launch">
              <Link href={demoHref(launchId, "")}>{DEMO_LAUNCH_NAME}</Link>
            </h1>
            <p className="sd-launch-meta">
              <span className="sd-mono">{launchId}</span>
              <span className="sd-dot" aria-hidden="true">
                ·
              </span>
              {DEMO_TIMEZONE}
            </p>
          </div>
        </div>
        <div className="sd-head-controls">
          <RoleSwitcher role={role} />
          <ResetControl />
        </div>
      </header>

      <div className="sd-body">
        <aside className="sd-side">
          <DemoNav launchId={launchId} role={role} />
        </aside>
        <main className="sd-main">
          <DemoGuard role={role}>{children}</DemoGuard>
        </main>
      </div>
    </div>
  );
}
