"use client";
/**
 * The launch brief edit form.
 *
 * It dispatches exactly the fields the frozen `PublishLaunchBrief` payload
 * carries — brand, product, summary and expected units — and reports the
 * server's answer verbatim. It never shows a success state the server did not
 * return.
 */
import { useState } from "react";
import type { FormEvent } from "react";
import { describeResult, dispatchCommand, idempotencyKey } from "./command-client";
import type { DispatchState } from "./command-client";
import "./planning.css";

export interface LaunchBriefFormProps {
  readonly launchId: string;
  readonly brand: string;
  readonly product: string;
  readonly summary: string;
  readonly expectedUnits: number;
}

export function LaunchBriefForm(props: LaunchBriefFormProps) {
  const [brand, setBrand] = useState(props.brand);
  const [product, setProduct] = useState(props.product);
  const [summary, setSummary] = useState(props.summary);
  const [expectedUnits, setExpectedUnits] = useState(String(props.expectedUnits));
  const [state, setState] = useState<DispatchState>({ phase: "idle" });

  const unitsNumber = Number(expectedUnits);
  const unitsValid = expectedUnits.trim() !== "" && Number.isFinite(unitsNumber) && unitsNumber >= 0;
  const payload = {
    brand: brand.trim(),
    product: product.trim(),
    summary: summary.trim(),
    expectedUnits: unitsValid ? Math.floor(unitsNumber) : 0,
  };
  const complete =
    payload.brand !== "" && payload.product !== "" && payload.summary !== "" && unitsValid;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!complete) return;
    setState({ phase: "sending" });
    const result = await dispatchCommand(props.launchId, "PublishLaunchBrief", payload);
    setState(describeResult(result));
  }

  return (
    <form className="pl-form pl-card" onSubmit={onSubmit}>
      <label className="pl-field">
        <span>Brand</span>
        <input value={brand} onChange={(e) => setBrand(e.target.value)} name="brand" />
      </label>
      <label className="pl-field">
        <span>Product</span>
        <input value={product} onChange={(e) => setProduct(e.target.value)} name="product" />
      </label>
      <label className="pl-field">
        <span>Summary</span>
        <textarea value={summary} onChange={(e) => setSummary(e.target.value)} name="summary" />
      </label>
      <label className="pl-field">
        <span>Expected units</span>
        <input
          value={expectedUnits}
          onChange={(e) => setExpectedUnits(e.target.value)}
          name="expectedUnits"
          inputMode="numeric"
        />
      </label>

      {!unitsValid ? (
        <p className="pl-inline-note">
          Expected units must be a number. It is left blank rather than defaulted to zero — “no figure
          recorded” and “zero units” are different claims.
        </p>
      ) : null}

      <div className="pl-btnrow">
        <button className="pl-btn" type="submit" disabled={!complete || state.phase === "sending"}>
          {state.phase === "sending" ? "Publishing…" : "Publish launch brief"}
        </button>
        <span className="pl-tag">PublishLaunchBrief</span>
        <span className="pl-tag">key {idempotencyKey(props.launchId, "PublishLaunchBrief", payload)}</span>
      </div>

      {state.phase === "committed" ? (
        <div className="banner banner--ok">
          <h3>Committed through sequence {state.throughSeq}</h3>
          <p>
            {state.replayed
              ? "The command bus recognised this idempotency key and replayed the existing result. Nothing was written twice."
              : "The command was accepted and appended. The brief now reads from the projection, not from this form."}
          </p>
        </div>
      ) : null}

      {state.phase === "rejected" ? (
        <div className="banner banner--block" role="alert">
          <h3>Not published</h3>
          <p>{state.message}</p>
        </div>
      ) : null}
    </form>
  );
}
