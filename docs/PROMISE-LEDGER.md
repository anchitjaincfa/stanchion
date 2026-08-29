# The Promise Ledger

The spine of Stanchion. Everything else is an organ hanging off it.

## Why it exists

The most dangerous failure at a capacity-constrained launch is not an inaccurate
headcount. It is **continuing to imply service to people who cannot be served**.

"Product limits change. Nobody tells the back of the line." — the source brief.

## The central distinction

Three things are routinely conflated. Only the third is a promise.

| | Meaning | Is it a promise? |
|---|---|---|
| **Forecast** | This part of the queue is *likely* to be served | No |
| **Eligibility** | This party *may* purchase under policy version X | No |
| **Commitment** | Inventory and throughput have been *reserved* for this party | **Yes** |

## Outputs

A single "serviceable through position N" frontier is actively misleading. The ledger
publishes six values instead:

- `forecast_through` — an ESTIMATE. Carries range, basis sequence, confidence,
  inventory assumptions, throughput method, buffer policy, and observation age.
- `contiguous_firm_through` — the greatest queue anchor for which **every** preceding
  active party holds a currently firm, physically-backed reservation *and* throughput
  coverage.
- `firm_exceptions` — parties promised later via an approved override. These do **not**
  extend the contiguous frontier.
- `at_risk_promises` — issued commitments whose backing has been impaired. The
  projection changes; the original `PromiseIssued` event is never rewritten.
- `inventory_uncertain` — a freeze state. No new firm promises may be issued.
- `unresolved_order` — offline or merge conflicts prevent a defensible queue frontier.

## The algorithm

Computed at recorded event sequence `q`.

### 1. Build the active queue
Order deterministically by `(queue_anchor, sibling_order, queue_entry_id)`.

Include: `issued`, `present`, `unlocated`, `admitted`.
Exclude only explicit terminal states: `redeemed`, `confirmed_left`, `void`, `expired`.

**Inactivity alone is not departure.**

### 2. Resolve entitlement
Per active party: entitlement pool, governing policy version, maximum quantity,
allowed variants, whether product choice is already selected, whether the promise may
guarantee a *specific* variant or merely one item from an allowed set, and any existing
reservation.

A split party continues to share the same entitlement pool. **Splitting cannot create
entitlement.**

### 3. Remaining throughput
```
observed_rate = p20 of the last six valid 5-minute observed buckets
rate          = min(configured_lower_bound_rate, observed_rate)
```
Fewer than three valid buckets → use the configured lower bound.

If a bag-check or other slower mandatory station sits in the path, compute its remaining
capacity separately and **use the bottleneck**.

```
service_minutes          = max(0, close_time - now - close_cushion)
remaining_people_capacity = floor(bottleneck_people_per_minute * service_minutes)
```

`close_cushion` defaults to 15 minutes, is configurable, and is tagged ESTIMATE.

**Never multiply inventory by throughput.** They are separate constraints and a party
must satisfy both.

### 4. Inventory available for new promises
Start **only** with physically received, inspected, currently saleable inventory.

Excluded: expected, unreceived, received-but-uninspected, held, withdrawn, damaged,
staff-allocated, already-reserved, and anything touched by unresolved offline
reconciliation.

Safety buffer against free saleable stock, per variant `j`:

```
count age <= 15 min, devices synced, no conflict:
  B[j] = max(2, ceil(0.03 * saleable[j]), unresolved_negative_delta[j])

count age 15-60 min:
  B[j] = max(5, ceil(0.07 * saleable[j]), unresolved_negative_delta[j])
```

Freeze — `inventory_uncertain = true`, no new firm promises — if any of:
- count older than 60 minutes
- an inventory device has an unresolved offline outbox
- two devices report conflicting state transitions
- an unresolved physical count discrepancy
- reserved inventory can no longer be matched to physical stock

The percentages and age thresholds are launch-policy defaults with ESTIMATE provenance,
**not universal safety facts**.

**Do not cap the buffer.** If uncertainty consumes all free inventory, withholding new
promises is the correct behaviour.

The buffer applies only to free inventory backing *new* commitments. It **never silently
revokes an existing promise.**

### 5. Protect existing commitments first
Process existing hard reservations before any new allocation. For each, confirm the
reserved quantity still exists, the SKU or an allowed substitute remains valid, policy
has not invalidated the entitlement, throughput still covers the party, and the promise
has not expired under its published conditions.

Impaired backing → set the projection to `at_risk`. **Never rewrite or delete the
original `PromiseIssued` event.**

### 6. Allocate new commitments FIFO
A party receives a firm promise only when cumulative headcount fits remaining throughput,
policy and eligibility are resolved, required approval exists, a permitted SKU can be
reserved after the buffer, and no relevant ordering or inventory uncertainty applies.

Selected product → reserve that specific SKU.
Unspecified-item promise → reserve a specific eligible SKU internally, and make the guest
language explicit that a particular variant is not guaranteed.

If customers retain unrestricted choice among multiple scarce variants, **do not** issue
a SKU guarantee based on an assumed product mix. Either require selection first, or
promise only an unspecified eligible item.

### 7. Persist atomically
`PromiseIssued` carries: promise id, queue entry, entitlement pool, policy version, basis
event sequence, reserved SKU and quantity, conditions, expiry, approving actor, the exact
guest-facing message, the exact staff-facing script, and the provenance of every derived
input.

Move the inventory `saleable → reserved` **in the same transaction**. If either operation
fails, neither occurs.

### 8. Derive the frontiers
`contiguous_firm_through` is the greatest queue anchor where every preceding active party
holds a firm promise with throughput coverage. An override-promised later party appears in
`firm_exceptions` and does not extend it.

## Edge cases

**Party splits.** Children inherit `queue_anchor`, `entitlement_pool_id`, and the
governing policy version, with deterministic `sibling_order`. Invariants:
`sum(child sizes) = original size`, `sum(child entitlements) <= original`,
`sum(child reservations) <= original`. Splitting cannot improve priority.

**Walk-offs.** Never infer departure from a missing scan. `PartyUnlocated` (staff cannot
find them) is distinct from `PartyDepartureConfirmed` (observed or declared).
`PromiseExpired` only after a grace period that was published in the governing policy. A
returning guest follows the published re-entry policy — the system must not silently
restore the old position or reservation.

**Staff override.** Append-only, carrying actor, role and authority, reason, affected
party or inventory, prior state, new state, required approval, and expected effect on
other promises. Recompute after. Never renumber historical entries or hide disadvantaged
parties. High-impact overrides require a second approval.

**Two offline devices, overlapping tokens.** Credentials are identified internally as
`(launch_id, block_id, counter)`. Display codes carry a block prefix, counter and check
digit. Blocks are allocated centrally and must not overlap; a device with no allocated
block cannot issue offline. Sync is idempotent on `(device_id, device_sequence)`. If two
devices submit the same display token, **quarantine both** — never silently pick the
first to arrive. Unique ids do not establish fair queue order: offline-issued positions
stay provisional and receive no firm position-based promise until reconciled.

**Withdrawn inventory returns.** Never reverse or delete the withdrawal. Transition
`withdrawn → inspected → saleable`; re-inspection is required before it can back new
promises. On return, restore `at_risk` commitments first, then allocate new promises FIFO.

**The brand reverses its own decision.** A superseding decision version, never an edit.
Requires authorised actor, reason, reference to the superseded decision, effective time,
inventory and policy implications, affected promises, new messaging, and approval under
the decision-rights matrix. Previously delivered messages remain historical fact — the
system may issue a correction but cannot pretend the original was never sent.

## Does the buffer make the frontier useless?

It would, if one buffer were applied indiscriminately to both forecasting and commitment.
The separation prevents that: `forecast_through` shows a range under explicit assumptions;
`contiguous_firm_through` is physically backed after the buffer; existing promises sit
ahead of the buffer; and when uncertainty grows too large the system **freezes new
promises rather than publishing false precision**. The result is a smaller but meaningful
firm frontier alongside a wider, honestly-labelled forecast.

## What the ledger must never promise

- An exact wait or service time
- A selected product without a hard reservation
- Availability based on expected, unreceived or uninspected inventory
- A stable queue order across unresolved offline issuers or lane merges
- That an unlocated guest has departed
- That an expired promise can be restored without re-evaluation
- That a party split creates more entitlement
- Continued operation through an emergency, authority closure, evacuation or safety hold
- That a brand cannot supersede its own decision
- That a staff override is fair merely because it was recorded
- That a message was received because a mock or delivery adapter accepted it
- Legal entitlement beyond the explicit policy conditions
- A particular variant when the guest has not selected one and variant stock is scarce
- Safety or legal compliance, on the basis of the line design, density calculation,
  staffing suggestion or risk register
- That `forecast_through` is a commitment
- That the buffer prevents every stock discrepancy or operational failure
