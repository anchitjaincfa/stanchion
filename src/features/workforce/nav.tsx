import Link from "next/link";

const LINKS: readonly { readonly key: string; readonly href: string; readonly label: string }[] = [
  { key: "staffing", href: "staffing", label: "Staffing plan" },
  { key: "readiness", href: "readiness", label: "Readiness" },
  { key: "runofshow", href: "runofshow", label: "Run of show" },
];

export function WorkforceNav({ launchId, active }: { launchId: string; active: string }) {
  return (
    <nav className="wf-nav">
      {LINKS.map((link) => (
        <Link
          key={link.key}
          href={"/demo/" + launchId + "/" + link.href}
          aria-current={link.key === active ? "page" : undefined}
          style={link.key === active ? { color: "var(--s-text)", borderColor: "var(--s-accent)" } : undefined}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
