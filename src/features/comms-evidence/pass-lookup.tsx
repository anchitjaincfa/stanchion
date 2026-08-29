"use client";

/**
 * Somebody typed the pass address without a code, or their link broke. Give
 * them a way in rather than a 404, and do not pretend to validate a code this
 * page cannot check.
 */
import { useCallback, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useRouter } from "next/navigation";
import "./pass.css";

export function PassLookup() {
  const router = useRouter();
  const [code, setCode] = useState("");

  const submit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = code.trim();
      if (trimmed === "") return;
      router.push("/pass/" + encodeURIComponent(trimmed));
    },
    [code, router],
  );

  return (
    <main className="gp">
      <div className="gp-inner">
        <p className="gp-brand">Stanchion</p>
        <h1 className="gp-headline">Find your pass</h1>
        <p className="gp-detail">
          Enter the code printed on your pass. It is the code, not your name or your phone number —
          we do not hold either of those.
        </p>
        <form className="gp-form" onSubmit={submit}>
          <label className="gp-label" htmlFor="pass-code">
            Pass code
          </label>
          <input
            id="pass-code"
            className="gp-input"
            value={code}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="CR-0000"
            onChange={(e: ChangeEvent<HTMLInputElement>) => setCode(e.target.value)}
          />
          <button className="gp-btn" type="submit" disabled={code.trim() === ""}>
            Show my pass
          </button>
        </form>
        <div className="gp-foot">
          <p>
            If the code does not work, show your pass to any crew member in a marked vest. They can
            look it up and tell you exactly where you stand.
          </p>
        </div>
      </div>
    </main>
  );
}
