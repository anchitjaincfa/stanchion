"use client";

/**
 * The role switcher. Conspicuous on purpose: the fastest way to understand what
 * this product is for is to watch the same launch change shape depending on who
 * is looking at it.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DEMO_ROLES, ROLE_ENDPOINT, roleDescriptor, type DemoRole } from "./session";
import "./platform.css";

export function RoleSwitcher({ role }: { role: DemoRole }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useState<DemoRole>(role);
  const [problem, setProblem] = useState<string | null>(null);

  const choose = (next: DemoRole): void => {
    if (next === current || pending) return;
    setProblem(null);
    setCurrent(next);
    void fetch(ROLE_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: next }),
    })
      .then((response) => {
        if (!response.ok) {
          setProblem("The session service returned " + String(response.status) + ".");
          return;
        }
        startTransition(() => {
          router.refresh();
        });
      })
      .catch(() => {
        setProblem("The session service is not reachable in this build.");
      });
  };

  const descriptor = roleDescriptor(current);

  return (
    <div className="sd-roles">
      <div className="sd-roles-head">
        <span className="sd-roles-label">Viewing as</span>
        <div className="sd-roles-buttons" role="group" aria-label="Demo role">
          {DEMO_ROLES.map((entry) => (
            <button
              key={entry}
              type="button"
              className={"sd-role" + (entry === current ? " sd-role-on" : "")}
              aria-pressed={entry === current}
              onClick={() => choose(entry)}
              disabled={pending}
            >
              {entry}
            </button>
          ))}
        </div>
      </div>
      <p className="sd-roles-note">
        <strong>{descriptor.who}</strong> {descriptor.withheld}
      </p>
      {problem === null ? null : (
        <p className="sd-roles-problem">
          {problem} The role shown here changed locally; the server has not been told.
        </p>
      )}
    </div>
  );
}
