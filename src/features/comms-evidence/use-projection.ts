"use client";

/**
 * Polling, never SSE. The projection-reader port says why: long-lived streams
 * pin serverless executions and Postgres is not a broadcast bus.
 *
 * There is no wall-clock read here and no jitter, because rule 4 forbids both
 * the clock and the random source in feature code, and because a fixed cadence
 * replays identically.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AudienceClass } from "../../kernel/ports/command-bus";
import { DEFAULT_RETRY_AFTER_MS } from "../../kernel/ports/projection-reader";
import type { Fetched } from "./data";
import { readAudienceView, readPublicProjection } from "./data";

export type ViewState<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly data: T; readonly throughSeq: number | null }
  | { readonly kind: "unavailable"; readonly reason: string; readonly detail: string };

function toViewState<T>(result: Fetched<T>): ViewState<T> {
  if (result.ok) return { kind: "ready", data: result.data, throughSeq: result.throughSeq };
  return { kind: "unavailable", reason: result.reason, detail: result.detail };
}

export interface Polled<T> {
  readonly state: ViewState<T>;
  readonly refresh: () => void;
}

function usePolled<T>(
  key: string,
  read: (signal: AbortSignal) => Promise<Fetched<T>>,
  intervalMs: number,
): Polled<T> {
  const readRef = useRef(read);
  readRef.current = read;

  const [tick, setTick] = useState(0);
  const [state, setState] = useState<ViewState<T>>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const controller = new AbortController();

    const run = async (): Promise<void> => {
      const result = await readRef.current(controller.signal);
      if (cancelled) return;
      setState(toViewState(result));
      timer = window.setTimeout(() => {
        void run();
      }, intervalMs);
    };

    void run();

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [key, intervalMs, tick]);

  const refresh = useCallback(() => {
    setTick((previous) => previous + 1);
  }, []);

  return { state, refresh };
}

/**
 * One audience-narrowed payload, polled. The raw payload is handed back rather
 * than a parsed one, so a surface can inspect what actually arrived — the client
 * view needs to notice a redaction failure rather than quietly narrow past it.
 */
export function usePolledAudience(
  launchId: string,
  audience: AudienceClass,
  intervalMs: number = DEFAULT_RETRY_AFTER_MS,
): Polled<unknown> {
  return usePolled<unknown>(
    launchId + ":" + audience,
    (signal) => readAudienceView(launchId, audience, signal),
    intervalMs,
  );
}

/** The public guest pass. No session, so no audience class. */
export function usePolledPublic<T>(
  url: string,
  parse: (raw: unknown) => T | null,
  intervalMs: number = DEFAULT_RETRY_AFTER_MS,
): Polled<T> {
  const parseRef = useRef(parse);
  parseRef.current = parse;
  return usePolled<T>(
    url,
    (signal) => readPublicProjection<T>(url, parseRef.current, signal),
    intervalMs,
  );
}
