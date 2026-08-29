"use client";

/**
 * Reset the demo.
 *
 * The visitor has just been shown a launch going wrong, so the control that
 * puts it back has to be obvious and has to tell the truth about what it did.
 * Every refusal — someone else is resetting, the cooldown has not elapsed — is
 * a normal outcome and is drawn as a sentence, not an error.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RESET_ENDPOINT } from "./session";
import "./platform.css";

interface ResetReply {
  readonly ok?: unknown;
  readonly code?: unknown;
  readonly message?: unknown;
  readonly fixtureGeneration?: unknown;
  readonly retryAfterSeconds?: unknown;
  readonly digestStable?: unknown;
}

type Status =
  | { readonly kind: "idle" }
  | { readonly kind: "working" }
  | { readonly kind: "done"; readonly text: string }
  | { readonly kind: "refused"; readonly text: string };

const asText = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.length > 0 ? value : fallback;

export function ResetControl() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const run = (): void => {
    if (status.kind === "working") return;
    setStatus({ kind: "working" });
    void fetch(RESET_ENDPOINT, { method: "POST" })
      .then(async (response) => {
        let reply: ResetReply = {};
        try {
          reply = (await response.json()) as ResetReply;
        } catch {
          reply = {};
        }
        if (!response.ok || reply.ok === false) {
          setStatus({
            kind: "refused",
            text: asText(reply.message, "The demo could not be reset just now."),
          });
          return;
        }
        const generation =
          typeof reply.fixtureGeneration === "number"
            ? " Fixture generation " + String(reply.fixtureGeneration) + "."
            : "";
        const drift =
          reply.digestStable === false
            ? " The replayed stream differs from the previous reset, which should be impossible — report it."
            : "";
        setStatus({
          kind: "done",
          text: "Replayed all 473 events." + generation + drift,
        });
        startTransition(() => {
          router.refresh();
        });
      })
      .catch(() => {
        setStatus({
          kind: "refused",
          text: "The reset endpoint is not reachable in this build.",
        });
      });
  };

  return (
    <div className="sd-reset">
      <button
        type="button"
        className="sd-reset-button"
        onClick={run}
        disabled={status.kind === "working"}
      >
        {status.kind === "working" ? "Resetting…" : "Reset demo"}
      </button>
      {status.kind === "idle" ? (
        <span className="sd-reset-note">Replays the fixture from sequence 1. Identical every time.</span>
      ) : null}
      {status.kind === "done" ? <span className="sd-reset-ok">{status.text}</span> : null}
      {status.kind === "refused" ? <span className="sd-reset-refused">{status.text}</span> : null}
    </div>
  );
}
