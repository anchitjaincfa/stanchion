"use client";

/**
 * The guest pass. Public, no login, one credential.
 *
 * When a cutoff lands, this page is where a person standing on a pavement finds
 * out they will not be served today. That is the whole reason the product
 * exists, so the copy leads with the answer, never invents a time, and always
 * says what they can do next.
 *
 * The server owns the headline and the detail — they are policy-versioned text
 * and they render first, unchanged. Everything else on this page is the fixed
 * meaning of the state and the fixed next steps.
 */
import { buildPassView, NO_WAIT_RANGE_TEXT, positionBandLabel } from "./pass-view";
import type { GuestPassProjection } from "../../contracts/projections";
import { guestPassEndpoint } from "./endpoints";
import { parseGuestPassProjection } from "./read-model";
import { usePolledPublic } from "./use-projection";
import "./pass.css";

export function GuestPass({ code }: { code: string }) {
  const url = guestPassEndpoint(code);
  const { state } = usePolledPublic<GuestPassProjection>(url, parseGuestPassProjection);

  if (state.kind === "loading") {
    return (
      <main className="gp">
        <div className="gp-inner">
          <p className="gp-brand">Stanchion</p>
          <p className="gp-detail">Checking your pass…</p>
        </div>
      </main>
    );
  }

  if (state.kind === "unavailable") {
    // A real "no such pass" answer from the server is not a failure on our end,
    // and it deserves its own honest, non-alarming copy rather than the
    // degraded-transport message below. Everything else here — an unreachable
    // endpoint, a bad status, a body we cannot parse — is a genuine failure of
    // this page to load, and is reported as one.
    const notFound = state.reason === "not_found";
    return (
      <main className="gp">
        <div className="gp-inner">
          <p className="gp-brand">Stanchion</p>
          <div className="gp-banner gp-tone-done">
            <h1>
              {notFound ? "We do not recognize this pass code" : "We cannot show your pass right now"}
            </h1>
            <p className="gp-promise">
              {notFound
                ? "This code does not match a pass on this launch."
                : "This is a problem at our end, not with your place in line."}
            </p>
          </div>
          <p className="gp-detail">
            {notFound
              ? "Double-check the code, or show this screen and the code to any crew member in a marked vest and they can look up your position directly."
              : "Your position is not affected by this page failing to load. Please show this screen, or your pass code, to any crew member in a marked vest and they can tell you where you stand."}
          </p>
          <div className="gp-block">
            <p className="gp-label">Your pass code</p>
            <p className="gp-value">{code}</p>
          </div>
          <div className="gp-foot">
            <p>{state.detail}</p>
          </div>
        </div>
      </main>
    );
  }

  const view = buildPassView(state.data);

  return (
    <main className="gp">
      <div className="gp-inner">
        <p className="gp-brand">Stanchion</p>

        <div className={"gp-banner gp-tone-" + view.copy.tone}>
          <h1>{view.copy.statusLabel}</h1>
          <p className="gp-promise">{view.promiseSentence}</p>
        </div>

        {view.headline === "" ? null : <p className="gp-headline">{view.headline}</p>}
        {view.detail === "" ? null : <p className="gp-detail">{view.detail}</p>}

        <p className="gp-meaning">{view.copy.meaning}</p>

        <div className="gp-block">
          <p className="gp-label">Where you are in line</p>
          <p className="gp-value">{positionBandLabel(view.positionBand)}</p>
          <p className="gp-caveat">
            A band, not an exact number. Exact positions invite arithmetic we cannot stand behind.
          </p>
        </div>

        {view.waitRange === null ? null : (
          <div className="gp-block">
            <p className="gp-label">Likely wait</p>
            {view.waitRange.available ? (
              <>
                <p className="gp-value">{view.waitRange.text}</p>
                <p className="gp-caveat">{view.waitCaveat}</p>
              </>
            ) : (
              <p className="gp-value gp-unavailable">{NO_WAIT_RANGE_TEXT}</p>
            )}
          </div>
        )}

        <div className="gp-block">
          <p className="gp-label">What you can do now</p>
          <ul className="gp-steps">
            {view.copy.nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>

        <div className="gp-foot">
          <p>
            Pass <span className="gp-code">{view.credentialCode}</span>
          </p>
          <p>
            Governed by policy version {view.policyVersion}. That is the published set of rules
            every decision about your place in this line was made under, and it is the record of
            what you were told.
          </p>
          <p>This page updates on its own. You do not need to refresh it.</p>
        </div>
      </div>
    </main>
  );
}
