"use client";

/**
 * Dispatching commands from a surface.
 *
 * The hook owns exactly two things: a monotonic per-session attempt counter
 * (so idempotency keys stay deterministic without a random source) and the
 * record of the last outcome. It never mutates a projection: the console
 * redraws when the next poll brings the committed result back.
 */
import { useCallback, useRef, useState } from "react";
import type { CommandType } from "../../../contracts/commands";
import { dispatchCommand, type DispatchOutcome } from "../lib/command-client";

export interface CommandLogEntry {
  readonly attempt: number;
  readonly type: CommandType;
  readonly outcome: DispatchOutcome;
}

export interface CommandHandle {
  readonly inFlight: boolean;
  readonly last: CommandLogEntry | null;
  readonly log: readonly CommandLogEntry[];
  readonly send: <P>(type: CommandType, payload: P, basisSeq: number) => Promise<DispatchOutcome>;
  readonly clear: () => void;
}

export function useCommand(launchId: string): CommandHandle {
  const attemptRef = useRef(0);
  const [inFlight, setInFlight] = useState(false);
  const [log, setLog] = useState<readonly CommandLogEntry[]>([]);

  const send = useCallback(
    async <P,>(type: CommandType, payload: P, basisSeq: number): Promise<DispatchOutcome> => {
      attemptRef.current += 1;
      const attempt = attemptRef.current;
      setInFlight(true);
      try {
        const outcome = await dispatchCommand<P>({ launchId, type, payload, basisSeq, attempt });
        setLog((previous) => [{ attempt, type, outcome }, ...previous].slice(0, 40));
        return outcome;
      } finally {
        setInFlight(false);
      }
    },
    [launchId],
  );

  const clear = useCallback(() => setLog([]), []);

  return { inFlight, last: log.length > 0 ? log[0] : null, log, send, clear };
}
