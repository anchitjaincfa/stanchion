"use client";
/**
 * A publish control for a surface whose payload is already assembled server
 * side. It dispatches one command and reports exactly what came back — there is
 * no local success state and no optimistic mutation.
 */
import { useState } from "react";
import { describeResult, dispatchCommand, idempotencyKey } from "./command-client";
import type { DispatchState } from "./command-client";
import "./planning.css";

export function PublishButton({
  launchId,
  type,
  payload,
  label,
  blockedReason,
}: {
  launchId: string;
  type: string;
  payload: unknown;
  label: string;
  /** When present the control is disabled and this is shown as the reason. */
  blockedReason?: string;
}) {
  const [state, setState] = useState<DispatchState>({ phase: "idle" });
  const blocked = blockedReason !== undefined;

  async function onClick() {
    if (blocked) return;
    setState({ phase: "sending" });
    const result = await dispatchCommand(launchId, type, payload);
    setState(describeResult(result));
  }

  return (
    <div>
      <div className="pl-btnrow">
        <button
          type="button"
          className="pl-btn"
          onClick={onClick}
          disabled={blocked || state.phase === "sending"}
        >
          {state.phase === "sending" ? "Publishing…" : label}
        </button>
        <span className="pl-tag">{type}</span>
        <span className="pl-tag">key {idempotencyKey(launchId, type, payload)}</span>
      </div>

      {blocked ? (
        <div className="banner banner--block" style={{ marginTop: "12px" }}>
          <h3>Publication blocked</h3>
          <p>{blockedReason}</p>
        </div>
      ) : null}

      {state.phase === "committed" ? (
        <div className="banner banner--ok" style={{ marginTop: "12px" }}>
          <h3>Committed through sequence {state.throughSeq}</h3>
          <p>
            {state.replayed
              ? "The idempotency key was already recorded; the previous result was replayed."
              : "Appended as an event. Nothing on this page is treated as published until the server said so."}
          </p>
        </div>
      ) : null}

      {state.phase === "rejected" ? (
        <div className="banner banner--block" style={{ marginTop: "12px" }} role="alert">
          <h3>Not published</h3>
          <p>{state.message}</p>
        </div>
      ) : null}
    </div>
  );
}
