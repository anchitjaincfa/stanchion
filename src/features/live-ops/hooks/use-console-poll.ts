"use client";

/**
 * The polling loop.
 *
 * Polling, never SSE: a long-lived stream pins a serverless execution and
 * Postgres is not a broadcast bus. `since` is exclusive, 304 means unchanged,
 * 400 means our cursor ran ahead of the stream, and `reset: true` or a change
 * of `projectorVersion` / `fixtureGeneration` means every byte of local state
 * is thrown away before the snapshot is taken.
 *
 * The decision rules live in `lib/polling.ts` and are tested there. This file
 * only owns the transport and the timer.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyPollResponse,
  initialPollState,
  normalizeConsoleResponse,
  type PollResponse,
  type PollState,
} from "../lib/polling";

/**
 * The read endpoint's audience classes, as declared in
 * `src/kernel/ports/command-bus.ts` (`AudienceClass`). This hook only ever
 * requests the two audiences a live-ops screen can be: the operator console
 * or one station.
 */
type ConsoleView = "console" | "station";

/** The wire value the endpoint actually reads: `?audience=...`, never `?view=...`. */
export function audienceFor(view: ConsoleView): "operator" | "station" {
  return view === "station" ? "station" : "operator";
}

/**
 * Builds the query suffix sent to the read endpoint. Pulled out of the hook
 * so the exact wire contract — `audience=`, not the old `view=` — is testable
 * without rendering a component: CONFIRMED #6 was this function sending the
 * wrong key while the station screen sat on "Waiting for station projection".
 */
export function buildConsoleQuery(view: ConsoleView, station?: string): string {
  const params: string[] = ["audience=" + encodeURIComponent(audienceFor(view))];
  if (station !== undefined && station !== "") params.push("station=" + encodeURIComponent(station));
  return params.join("&");
}

export interface ConsolePollOptions<S> {
  readonly launchId: string;
  /** Audience view requested from the read endpoint. */
  readonly view: ConsoleView;
  /** Must be a stable reference; a module-level function is the intent. */
  readonly readSnapshot: (candidate: unknown) => S | null;
  readonly station?: string;
  readonly enabled?: boolean;
}

export interface ConsolePollHandle<S> {
  readonly state: PollState<S>;
  /** Poll again immediately, keeping the cursor. */
  readonly refresh: () => void;
  /** Throw local state away and start the cursor from zero. */
  readonly resync: () => void;
}

async function readBodyText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 240);
  } catch {
    return "";
  }
}

export function useConsolePoll<S>(options: ConsolePollOptions<S>): ConsolePollHandle<S> {
  const { launchId, view, readSnapshot, station, enabled = true } = options;

  const stateRef = useRef<PollState<S>>(initialPollState<S>());
  const [mirror, setMirror] = useState<PollState<S>>(stateRef.current);
  const [nonce, setNonce] = useState(0);

  const url = useMemo(() => {
    const base = "/api/launches/" + encodeURIComponent(launchId) + "/console";
    // The endpoint reads `audience`, not `view` — that mismatch is exactly the
    // station data leak this hook exists to not repeat. `view` stays as this
    // hook's own vocabulary; only `buildConsoleQuery` decides the wire value.
    return { base, suffix: buildConsoleQuery(view, station) };
  }, [launchId, view, station]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();

    const pollOnce = async (): Promise<number> => {
      const since = stateRef.current.since;
      let outcome: PollResponse;

      try {
        const response = await fetch(
          url.base + "?since=" + String(since) + "&" + url.suffix,
          {
            method: "GET",
            headers: { accept: "application/json" },
            cache: "no-store",
            signal: controller.signal,
          },
        );

        if (response.status === 304) {
          outcome = { kind: "not_modified" };
        } else if (response.status === 400) {
          outcome = { kind: "cursor_ahead", message: await readBodyText(response) };
        } else if (!response.ok) {
          outcome = {
            kind: "error",
            message:
              response.status === 404
                ? "The console read endpoint is not available for this launch."
                : "Read endpoint answered " + String(response.status) + ".",
          };
        } else {
          const body: unknown = await response.json();
          const normalized = normalizeConsoleResponse(body, since);
          outcome =
            normalized === null
              ? { kind: "error", message: "The console response did not match the delta contract." }
              : { kind: "delta", delta: normalized.delta };
        }
      } catch (error) {
        if (controller.signal.aborted) return -1;
        outcome = {
          kind: "error",
          message: error instanceof Error ? error.message : "Network error while polling.",
        };
      }

      if (cancelled) return -1;
      const next = applyPollResponse(stateRef.current, outcome, readSnapshot);
      stateRef.current = next;
      setMirror(next);
      return next.retryAfterMs;
    };

    const loop = (): void => {
      void pollOnce().then((wait) => {
        if (cancelled || wait < 0) return;
        timer = setTimeout(loop, wait);
      });
    };

    loop();

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== null) clearTimeout(timer);
    };
  }, [url, readSnapshot, enabled, nonce]);

  const refresh = useCallback(() => {
    setNonce((n) => n + 1);
  }, []);

  const resync = useCallback(() => {
    stateRef.current = initialPollState<S>();
    setMirror(stateRef.current);
    setNonce((n) => n + 1);
  }, []);

  return { state: mirror, refresh, resync };
}
