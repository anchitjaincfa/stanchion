"use client";

/**
 * Who is at the keyboard, and what they are authorised to do.
 *
 * An honest caveat, stated in the UI as well as here: the recorded actor is
 * derived server-side from the signed session and is never accepted from a
 * request body. What this component captures is the local confirmation that a
 * named person holding a named authority made the decision — the prompt that
 * stops somebody clicking through a cutoff on a shared laptop. It is a gate,
 * not the audit record.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { Authority } from "../../../contracts/commands";
import type { Role } from "../../../kernel/ports/command-bus";

export interface ActorIdentity {
  readonly name: string;
  readonly role: Role;
  readonly icsPosition: string;
  readonly authorities: readonly Authority[];
}

export interface ActorContextValue {
  readonly actor: ActorIdentity;
  readonly setActor: (next: ActorIdentity) => void;
  readonly holds: (authority: Authority) => boolean;
}

const EMPTY: ActorIdentity = {
  name: "",
  role: "operator",
  icsPosition: "",
  authorities: [],
};

const ActorContext = createContext<ActorContextValue | null>(null);

export const ALL_AUTHORITIES: readonly Authority[] = [
  "CUTOFF_APPROVER",
  "INVENTORY_CONTROLLER",
  "SAFETY_OFFICER",
  "POLICY_PUBLISHER",
  "REPORT_SIGNATORY",
];

export function ActorProvider({ children }: { children: ReactNode }) {
  const [actor, setActor] = useState<ActorIdentity>(EMPTY);
  const value = useMemo<ActorContextValue>(
    () => ({
      actor,
      setActor,
      holds: (authority: Authority) => actor.authorities.includes(authority),
    }),
    [actor],
  );
  return <ActorContext.Provider value={value}>{children}</ActorContext.Provider>;
}

export function useActor(): ActorContextValue {
  const value = useContext(ActorContext);
  if (value === null) {
    throw new Error("useActor must be used inside an ActorProvider.");
  }
  return value;
}

export function ActorBar() {
  const { actor, setActor } = useActor();
  const [open, setOpen] = useState(false);

  const toggle = (authority: Authority): void => {
    const next = actor.authorities.includes(authority)
      ? actor.authorities.filter((held) => held !== authority)
      : [...actor.authorities, authority];
    setActor({ ...actor, authorities: next });
  };

  return (
    <div className="lo-conn lo-noprint">
      <button
        type="button"
        className="lo-btn is-ghost"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {actor.name === "" ? "Sign in to this station" : actor.name + " · " + actor.role}
      </button>
      {open ? (
        <div className="lo-panel" style={{ position: "absolute", top: 52, right: 20, width: 340, zIndex: 40 }}>
          <header>
            <h2>Operator at this terminal</h2>
          </header>
          <div className="lo-panel-body">
            <div className="lo-field">
              <label htmlFor="lo-actor-name">Name</label>
              <input
                id="lo-actor-name"
                value={actor.name}
                onChange={(event) => setActor({ ...actor, name: event.target.value })}
                placeholder="e.g. R. Okafor"
              />
            </div>
            <div className="lo-row">
              <div className="lo-field">
                <label htmlFor="lo-actor-role">Role</label>
                <select
                  id="lo-actor-role"
                  value={actor.role}
                  onChange={(event) => setActor({ ...actor, role: event.target.value as Role })}
                >
                  <option value="operator">operator</option>
                  <option value="supervisor">supervisor</option>
                  <option value="auditor">auditor</option>
                </select>
              </div>
              <div className="lo-field">
                <label htmlFor="lo-actor-ics">ICS position</label>
                <input
                  id="lo-actor-ics"
                  value={actor.icsPosition}
                  onChange={(event) => setActor({ ...actor, icsPosition: event.target.value })}
                  placeholder="Line captain"
                />
              </div>
            </div>
            <div className="lo-field">
              <label>Authorities held</label>
              {ALL_AUTHORITIES.map((authority) => (
                <label className="lo-check" key={authority}>
                  <input
                    type="checkbox"
                    checked={actor.authorities.includes(authority)}
                    onChange={() => toggle(authority)}
                  />
                  <span>{authority}</span>
                </label>
              ))}
            </div>
            <p className="lo-note">
              The recorded actor comes from the signed session on the server; it is never taken
              from a request body. What you enter here is the local confirmation prompt that gates
              a decision at this terminal.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
