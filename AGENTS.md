# Working agreement for Stanchion

Read this before writing a line. It is short on purpose.

## What this product is

The operations platform for capacity-constrained IRL product launches — sneaker
drops, pop-ups, store openings. It is the software behind a white-label city crew
that an experiential agency puts in front of its brand client.

Three questions it answers better than a WhatsApp group and a spreadsheet:

1. Who can still be served?
2. What has every party been told, and can we prove it?
3. What evidence shows the agency handled the launch correctly?

## The one idea that matters

**Forecast, eligibility and commitment are three different things, and only a
commitment is a promise.**

- `forecast_through` — an ESTIMATE that this part of the queue is likely to be served.
- `contiguous_firm_through` — the last position where *every* preceding active party
  holds a physically backed reservation and throughput coverage.
- `firm_exceptions` — later parties promised by approved override. These never
  extend the contiguous frontier.

Collapsing these into one number is the failure this product exists to prevent.
Read `docs/PROMISE-LEDGER.md` in full before touching anything ledger-adjacent.

## Non-negotiable rules

1. **Provenance on every number.** Anything the UI renders as a figure carries a
   `Metric<T>` from `@/kernel/ports/provenance` with a tag: STATUTE, STANDARD,
   INDUSTRY-PRACTICE, PROPOSED, UNVERIFIED, ESTIMATE, OBSERVED or DERIVED. DERIVED
   values also carry their formula and the event sequences they came from.
   Research produced nine figures we could not verify against a primary source;
   an untagged number is how one of those silently becomes "the law".

2. **Never substitute zero for missing.** Use `unavailable(...)`. "0 minutes
   average wait" and "we did not measure the wait" are different claims.

3. **Order by recorded `seq`, never by `occurredAt`.** An offline device submits
   events whose wall-clock time precedes events already recorded. Sorting on
   device clocks makes the report explain decisions in an order that never happened.

4. **No `Date.now()`, no `Math.random()`** in `src/features/**` or `src/server/**`.
   Use the `Clock` and `IdFactory` ports. The golden fixture must replay identically.

5. **Every write goes through a command.** No direct database access outside
   `src/server/**`. No feature-specific API routes. No optimistic UI mutation that
   is not backed by a committed command result.

6. **Redaction is server-side.** Raw events never reach a browser. Hiding a field
   in React is not redaction.

7. **Never claim delivery.** A mock adapter accepting a message yields
   `accepted_delivery_unverified`, never `delivered`. A failed attempt stays
   visible forever, even after a later manual announcement succeeds.

8. **Corrections are append-only.** A counter correction retains the prior value,
   the actor and the reason. A frozen report is never silently regenerated.

9. **Never conclude safety or compliance.** The line map, density calculator,
   permit checklist and risk register inform a human decision. They do not certify
   anything, and the UI must not imply they do.

## What you may not touch

Anything in `shared_frozen` in `OWNERSHIP.yml`: contracts, kernel ports, design
tokens, root layout, package.json, config. If you believe a contract is wrong,
say so in your final report — do not edit it. A candidate branch that touches two
workstreams or any frozen path is rejected.

## The stack, and why

Next.js 16 App Router, React 19, TypeScript strict, Tailwind v4 available but the
product chrome is driven by the CSS variables in `src/styles/tokens.css` (state
colours carry operational meaning and must not be restyled per surface).
Postgres via the `postgres` package. Recharts for charts.

**Polling, never SSE.** `GET /api/launches/{id}/console?since=N`, `since` exclusive,
at most 200 sequences per response. Long-lived streams pin serverless executions
and Postgres is not a broadcast bus.

## How this repository is built

There is **no local checkout and no GitHub Actions** — Actions is unavailable on
this account. Vercel is the build machine, and verification runs *inside* the
build: `typecheck -> tests -> contract checks -> next build`. A type error or a
failing test fails the deployment. See `docs/BUILD.md`.

Consequences for you:

- Dependencies are pinned exactly. **Do not add or change a dependency**, and never
  add a `^` or `~`. There is no lockfile by design.
- Write code that compiles. You cannot run it; neither can anyone else until Vercel
  does. Prefer boring, obviously-correct constructs over clever ones.
- Keep imports to what already exists in `package.json`.

## The demo

One deterministic, resettable fixture: **Cinder x Rook, LA flagship drop**. 684
checked in, 420 units expected, 386 received, tokens CR-0001..CR-0340 promised.
The brand then withdraws 76 units for a quality hold and the ledger has to cope.
Named scrubber markers: 358 open baseline, 455 inventory crisis, 471 response
executed, 473 frozen proof.

No random data anywhere. Random charts look fake because they are fake.
