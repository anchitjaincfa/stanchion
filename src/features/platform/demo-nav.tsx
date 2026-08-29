"use client";

/**
 * Navigation across every view of the demo launch.
 *
 * Views outside the current role are not rendered as disabled rows. A greyed
 * row reads as "pay us and this lights up"; the truth is that this audience
 * does not receive that projection at all, so the nav says so in a sentence and
 * names them.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ROUTE_GROUPS,
  demoHref,
  routesForRole,
  routesWithheldFrom,
  segmentFromPath,
  type DemoRole,
} from "./session";
import "./platform.css";

export function DemoNav({ launchId, role }: { launchId: string; role: DemoRole }) {
  const pathname = usePathname();
  const active = segmentFromPath(pathname);
  const visible = routesForRole(role);
  const withheld = routesWithheldFrom(role);

  return (
    <nav className="sd-nav" aria-label="Launch views">
      {ROUTE_GROUPS.map((group) => {
        const rows = visible.filter((route) => route.group === group);
        if (rows.length === 0) return null;
        return (
          <div key={group} className="sd-nav-group">
            <p className="sd-nav-group-label">{group}</p>
            <ul className="sd-nav-list">
              {rows.map((route) => (
                <li key={route.segment}>
                  <Link
                    className={
                      "sd-nav-link" + (active === route.segment ? " sd-nav-link-active" : "")
                    }
                    href={demoHref(launchId, route.segment)}
                    title={route.blurb}
                    aria-current={active === route.segment ? "page" : undefined}
                  >
                    {route.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {withheld.length > 0 ? (
        <p className="sd-nav-withheld">
          {withheld.length} view{withheld.length === 1 ? " is" : "s are"} outside the {role}{" "}
          audience:{" "}
          {withheld.map((route, index) => (
            <span key={route.segment}>
              {index > 0 ? ", " : ""}
              {route.label}
            </span>
          ))}
          . The server builds this audience without them.
        </p>
      ) : null}
    </nav>
  );
}
