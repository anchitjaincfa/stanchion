/**
 * The pass a person reads on a pavement. A range or nothing, an answer first,
 * and always something they can do next.
 */
import { describe, expect, it } from "vitest";
import type { GuestPassState } from "../../src/contracts/events";
import type { GuestPassProjection } from "../../src/contracts/projections";
import { measured, unavailable } from "../../src/kernel/ports/provenance";
import {
  NO_WAIT_RANGE_TEXT,
  PASS_STATE_COPY,
  buildPassView,
  positionBandLabel,
} from "../../src/features/comms-evidence/pass-view";
import { displaySpan } from "../../src/features/comms-evidence/metric";
import { parseGuestPassProjection } from "../../src/features/comms-evidence/read-model";

const ALL_STATES: readonly GuestPassState[] = [
  "waiting_forecast_only",
  "waiting_firm_promise",
  "waiting_no_promise",
  "at_risk",
  "cutoff_ineligible",
  "admitted",
  "redeemed",
];

function pass(overrides: Partial<GuestPassProjection> = {}): GuestPassProjection {
  return {
    credentialCode: "CR-0327",
    state: "waiting_forecast_only",
    positionBand: "positions 301–350",
    policyVersion: 3,
    headline: "You are in the last band we expect to reach today.",
    detail: "Nothing has been reserved for you yet.",
    waitRangeMin: measured({ low: 25, high: 40 }, "ESTIMATE"),
    ...overrides,
  };
}

describe("the state vocabulary", () => {
  it("covers every state in the frozen contract", () => {
    for (const state of ALL_STATES) {
      expect(PASS_STATE_COPY[state].state).toBe(state);
    }
  });

  it("always says what the person can do next", () => {
    for (const state of ALL_STATES) {
      const copy = PASS_STATE_COPY[state];
      expect(copy.nextSteps.length).toBeGreaterThan(0);
      expect(copy.meaning.length).toBeGreaterThan(40);
      expect(copy.statusLabel.length).toBeGreaterThan(0);
    }
  });

  it("marks only a backed reservation as a commitment", () => {
    expect(PASS_STATE_COPY.waiting_firm_promise.promiseKind).toBe("commitment");
    expect(PASS_STATE_COPY.waiting_forecast_only.promiseKind).toBe("forecast");
    expect(PASS_STATE_COPY.waiting_no_promise.promiseKind).toBe("none");
    expect(PASS_STATE_COPY.cutoff_ineligible.promiseKind).toBe("closed");
  });
});

describe("a cutoff", () => {
  const view = buildPassView(
    pass({
      state: "cutoff_ineligible",
      headline: "We will not be able to serve you today.",
      detail: "The cutoff was approved at position 310.",
      waitRangeMin: measured({ low: 25, high: 40 }, "ESTIMATE"),
    }),
  );

  it("leads with the answer", () => {
    expect(view.copy.statusLabel).toBe("We will not be able to serve you today");
    expect(view.promiseSentence).toBe("This is settled and will not change today.");
  });

  it("suppresses the wait range entirely", () => {
    expect(view.copy.showWaitRange).toBe(false);
    expect(view.waitRange).toBeNull();
    expect(JSON.stringify(view)).not.toContain("minutes");
  });

  it("offers no false hope and still says what to do", () => {
    const joined = view.copy.nextSteps.join(" ");
    expect(joined).toMatch(/You do not need to keep waiting/);
    expect(joined).toMatch(/complaint/);
    expect(view.copy.meaning).toMatch(/will not reverse later in the day/);
  });
});

describe("the wait figure", () => {
  it("is a range, never an appointment", () => {
    const view = buildPassView(pass());
    expect(view.waitRange?.text).toBe("25–40 minutes");
    expect(view.waitCaveat).toMatch(/not an appointment/);
  });

  it("refuses to render a point value as a range", () => {
    expect(displaySpan(measured({ low: 30, high: 30 }, "ESTIMATE"), "minutes").text).toBe(
      "at least 30 minutes",
    );
    expect(displaySpan(measured({ low: 30, high: 20 }, "ESTIMATE"), "minutes").text).toBe(
      "at least 30 minutes",
    );
  });

  it("says it cannot say rather than inventing one", () => {
    const view = buildPassView(
      pass({ waitRangeMin: unavailable("insufficient_data", "fewer than three valid buckets") }),
    );
    expect(view.waitRange?.available).toBe(false);
    expect(view.waitRange?.text).toBe("unavailable");
    expect(view.waitCaveat).toBeNull();
    expect(NO_WAIT_RANGE_TEXT).toMatch(/rather say that than invent one/);
  });

  it("treats a missing range as missing, not as zero", () => {
    const view = buildPassView(pass({ waitRangeMin: null }));
    expect(view.waitRange?.available).toBe(false);
    expect(view.waitRange?.text).not.toBe("0");
  });
});

describe("the position", () => {
  it("is a band and is labelled as one", () => {
    expect(positionBandLabel("positions 301–350")).toBe("positions 301–350");
    expect(positionBandLabel("  ")).toBe("not published for this pass");
  });
});

describe("parsing a pass", () => {
  it("rejects a payload with no recognisable state", () => {
    expect(parseGuestPassProjection({ credentialCode: "CR-1", state: "vibes" })).toBeNull();
    expect(parseGuestPassProjection(null)).toBeNull();
  });

  it("keeps a null wait range null", () => {
    const parsed = parseGuestPassProjection({
      credentialCode: "CR-0327",
      state: "admitted",
      positionBand: "positions 301–350",
      policyVersion: 3,
      headline: "h",
      detail: "d",
      waitRangeMin: null,
    });
    expect(parsed?.waitRangeMin).toBeNull();
  });
});
