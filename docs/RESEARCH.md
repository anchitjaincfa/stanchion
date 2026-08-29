# RESEARCH DIGEST — verified facts to encode in the product

## Market
- Experiential marketing spend **$138.94B in 2025**, +8.3% YoY; 2026 projected +10.3%. B2C $97.24B / B2B $41.74B. US = $64.43B (46.4%). Source: PQ Media, "Global B2C & B2B Experiential Marketing Forecast 2026–2030", pub. 2026-06-09.
- CAVEAT: PQ Media's definition = sponsorships + trade shows + live events. It does NOT isolate product-launch/pop-up/drop. Use as directional market health, NOT a bottoms-up TAM. Never present it as "the market for this product."
- Activation budgets (blog-sourced, moderate confidence): branded environment $60K–$300K; live audience + brand integration $125K–$850K; flagship custom build $350K–$2.5M+. Staffing is usually the largest single line item at $15K–$40K.
- Brand ambassador rates: $25–$60/hr standard, $50–$100+/hr specialized, team leads +20–30%.
- Staffing marketplaces: Instawork ~$18–25/hr bill + ~35% markup. Payment terms Net-30 standard, Net-45/60 enterprise. Crew paid weekly/biweekly vs client Net-60 = a real cash-flow gap.

## The incidents (our proof the problem is real and current)
- **Swatch × Audemars Piguet "Royal Pop", 2026-05-16.** 8 bioceramic pocket watches, $400–420, ~200 stores worldwide.
  - King of Prussia PA: ~100+ police responded ~4am, ENTIRE MALL closed until noon, store shut all weekend.
  - Oak Brook IL: police called 2:47am, store closed Sat AND Sun.
  - Swatch did not open 15 US stores that Saturday; 30+ stores closed globally (count varies by source).
  - Tear gas in Paris. Fistfight in Milan. Police in The Hague. Crowds spilling over pavements in London Covent Garden.
  - "Queueing since Wednesday" for a Saturday drop — single source (Forbes), directionally true, not triple-sourced.
- **Vans "Satoshi Nakamoto" drop, NYC, 2026-04-30.** Crowd pushing at Midtown store, ~10 officers, 2 arrests, store shut down.
- **Pop Mart / Labubu, 2025.** UK suspended ALL in-store Labubu sales nationwide after crowd surges/fights. SF Stonestown permanently stopped selling Labubu (fights, one with pepper spray). LA store required police.
- **Foundational:** 2008 Walmart Black Friday trampling death (Jdimytai Damour) → OSHA "Crowd Management Safety Guidelines for Retailers" (2014 memo), still the operative US federal guidance.

## Competitors — and the hole
| Category | Players | Gap for a branded drop |
|---|---|---|
| Staffing marketplaces | Instawork, Wonolo, Shiftsmart, Bacon, GigPro/Qwick, Adia | Pure labor supply. No queue design, no limit enforcement, no incident tooling, no report. |
| Queue mgmt SW | Qminder ($869–1,149/mo), Waitwhile, Qudini/Verint | Built for calm, appointment-driven flow (banks, DMV). Not a 10x viral surge. No street/safety layer. |
| Virtual waiting rooms | Queue-it, Queue-Fair | Online only. Solves "server falls over", zero physical relevance. |
| Event ops/registration | Eventbrite, Cvent, Splash, Bizzabo, Tripleseat | Assume a known RSVP'd list. A walk-up drop has no guest list. |
| Crowd security firms | Allied Universal, CSC | Stadium/convention scale, quote-only, no software layer, overbuilt for one boutique door. |
| Field-marketing ops | MainEvent, AnyRoad, Spindustry | Scheduled, distributed, LOW-density sampling tours — not one high-density unscheduled crowd. |
| Sneaker drop tools | Nike SNKRS, Kith/END./SNS raffles, Sole Retriever | All demand-side allocation fairness. None manage the line outside the door. |

**Whitespace:** nobody sits at [single physical location] × [unscheduled/viral demand] × [software + crew + protocol]. The BEFORE layer has no software category at all. The AFTER layer doesn't exist as a product.
**Negative result flag:** found NO purpose-built software marketed for in-person retail drop crowd/queue ops. Supports whitespace but is absence of evidence.

## Crowd science — encode these numbers
Keith Still density thresholds (persons/m²):
- 2.0 — UK guidance "safe" limit for static/standing crowds
- 2–3 — CRITICAL DENSITY: past this, flow rate DROPS as density rises (the counterintuitive core fact)
- 4.0 — upper guidance for a MOVING queueing system
- 4.7 — UK Green Guide max for fully-equipped standing terrace
- 5.0 — practical upper limit for standing/viewing
- 5–5.5+ — HIGH RISK, crowd-crush region

Fruin pedestrian queuing (ft²/person) — drives the queue-space calculator:
- 20 free movement | 10 "excuse-me" movement | 7 restricted shuffle | 5 standing, no touching, little movement | 3 involuntary contact begins | <2 potentially dangerous forces | ~1.5 individual control of movement impossible
- FLAGGED: Fruin's formal A–F Level-of-Service band table not retrieved. Do not fabricate letter grades.

NFPA 101 occupant load (Table 7.3.1.2):
- Assembly, concentrated / standing / queuing: **7 net ft²/person**
- Assembly, less concentrated (tables+chairs): **15 net ft²/person**
- Business: 150 gross ft²/person
- FLAGGED: mercantile ~30 gross ft²/person commonly cited, NOT re-verified against primary text.

**DIM-ICE** (Still): 3×3 matrix. Phases = Ingress / Circulation / Egress. Influences = Design / Information / Management. Two modes: Normal, Emergency. → risk rows must be tagged phase × influence.
**RAMP** (Still): Routes, Areas, Movement over time, Profile. Color-coded severity, run as a time matrix (risk changes hour by hour).

## Queue math — encode these
- **Little's Law: L = λW.** Steady-state approximation; breaks during a doors-open pulse unless bucketed into short intervals. Model in 5-min buckets.
- Throughput per lane by check-in method (people/min) — LOWER CONFIDENCE, vendor/industry sourced:
  - Manual visual ticket check: 5–6/min realistic planning number (6–10 best case)
  - QR/barcode handheld scan: 10–20/min (3–6 sec/scan)
  - Turnstile + barcode: 20–25/min
  - RFID wristband tap: 15–25/min per lane
  - Automated speed gate: 45–50/min per lane
  - TSA-style bag check + magnetometer: 2.75–3.3/min (GAO-07-299, 165–200 pax/hr/lane) — use as the FLOOR whenever a bag check exists
- Standing queue space: 8 ft²/person common planning figure. Single-file linear: ~1.5 linear ft/person. Moving queue metric bound: 4 persons/m².
- Serpentine = self-managing at high steady traffic, compresses apparent wait. Switchback = flexible lane count but needs an attendant at merge points. → model queue as ordered SEGMENTS each with area, capacity, and requires_attendant.

## Permits (seed data, with lead times)
- **NYC** — SAPO (Mayor's Office of Citywide Event Coordination & Mgmt), E-Apply. $25 non-refundable application fee. Lead times: Block Party 60d; Press Conference / Production Event / Rally 10d; Single Block Festival 90d. Practical guidance 4–6 weeks simple, 3–6 months complex. Insurance: $1M per-occurrence GL, City of New York as additional insured (except block parties & press/rally). NYPD **Paid Detail Unit** off-duty rates: Officer/Detective $49/hr +$4.90 admin; Sergeant $61 +$6.10; Lieutenant $68 +$6.80; Captain+ $87 +$8.70 (10% admin fee).
  - FLAGGED: no fixed attendee threshold mandating off-duty NYPD; it is case-by-case on NYPD security-plan review. The "over 74 people" figure is a single blog and is NOT a real NYC rule.
- **LA** — One-Stop Special Events Permit Office / Bureau of Street Services. File ≥45 days; 6+ months recommended for closures. $312 non-refundable LATE fee if filed ≤21 days out. Sidewalk-only via BSS Street Use Division, fee proportional to right-of-way area (no flat number published). LAPD permit needed if dancing, carnival, live music, or alcohol.
- **Chicago** — DCASE. Triggers: street closure, food service open to public, tents >400 ft² (20×20), stages >2 ft tall. Window: up to 180 days ahead, MINIMUM 21 days (rejected if later). Sliding fee, submit-earlier-pay-less: $100 (180–60d) → $200 (59–45) → $500 (44–37) → $1,000 (36–29) → $2,000 (28–21). Insurance $1M CGL, City of Chicago–DCASE additional insured. Requires a Commander Review Letter (police district sign-off) via DCASE.
- **Miami** — City of Miami Special Events + Miami-Dade Parks. Event Proposal Overview reviewed in 5 business days. Non-refundable fee scales with length/size (formula not public). Damage deposit upfront, refunded post-evaluation. Coconut Grove & Little Havana Special Events District requires ≥120 days.
- **Security guard licensing:** NY — DOS Security Guard Registration Card: 8-hr pre-assignment + 16-hr OJT within 90 days + 8-hr annual in-service; renews every 2 years. CA — BSIS Guard Card: 18+, DOJ/FBI background, Power to Arrest training, then 32 hrs within 6 months (16 in first 30 days). FLAGGED: IL and FL hour requirements not verified.

## Incident management
- **ICS-214 Activity Log** field set: Incident Name; Operational Period (from/to); Reporter Name; ICS Position; Home Agency/Unit; Resources Assigned (name/position/agency); chronological Activity Log (Date/Time + Notable Activity); Prepared By (name, title, signature, timestamp). Timestamp-ordered, one row per notable event, tagged to person+role, exportable as the AAR evidentiary backbone.
- Severity ladder (no event-industry standard exists; adapt IT SEV model — say so honestly):
  - S1 Critical — life safety at risk, full emergency, immediate all-hands
  - S2 Major — crowd surge, medical emergency, evacuation-adjacent; response within the hour
  - S3 Minor — barrier breach, minor injury, queue overflow; normal ops flow
  - S4 Low — lost-child inquiry resolved, minor complaint
- Escalation chain (mirrors NIMS ICS): line staff → line captain / crowd manager → event lead / incident commander → external (police / EMS / fire).
- Insurers/clients require post-event: chronological incident log, photos/video, witness statements, timestamps correlated to staff assignments, final signed report.
- **AAR standard sections:** 1) Event Overview 2) What Actually Happened (timeline, actions, deviations from plan) 3) Strengths 4) Areas for Improvement (process, not blame) 5) Action Plan (SMART items) 6) Supporting Documentation. Auto-populate 2 and 6; leave 1/3/4/5 as structured input.

## Accessibility / legal
- ADA Title III applies to any activation open to the public. 2010 ADA Standards for new construction/alterations; ongoing "readily achievable" barrier removal.
- FLAGGED: the "36-inch minimum clear queue pathway" is compliance-VENDOR guidance, not verified ADA Standards text. Ship it as a configurable default labelled industry practice, never as statute.
- Minors: municipal curfews (commonly ~10pm–5am) can make it a MISDEMEANOR for a business to knowingly admit an unaccompanied minor during curfew — real exposure for a late-evening pop-up (e.g. LAMC 45.03/45.04). Waivers signed only by minors are generally unenforceable without guardian counter-signature.
- Heat: Federal OSHA heat rule is still a PROPOSED rule (Fed. Reg. 2024-08-30), NOT binding. Cal/OSHA IS binding: ≥1 quart water/hour/employee; shade required above 80°F; cool-down rests on request; **≥95°F triggers high-heat procedures**; written Heat Illness Prevention Plan mandatory. Use 80°F / 95°F as the two trigger tiers — the only enforceable numbers we have.
- Waivers: courts in many jurisdictions will NOT enforce a waiver against gross negligence or intentional misconduct. The incident log/AAR trail is what actually protects the operator.

## Staffing roles & ratios
Role enum: Line Captain / Event Captain · Brand Ambassador · Greeter/Host · Check-in/Registration · **Crowd Manager** (NFPA safety role, distinct) · Security (state-licensed guard, or off-duty police) · Runner · Medic · Media.
- **NFPA 101 §12.7.6/§13.7.6: 1 trained crowd manager per 250 occupants**, required once occupant load exceeds 250; min 1 crowd manager for indoor assembly with ≥50 people present.
- Security guard-to-attendee ratios (INDUSTRY PRACTICE, not law — always caveat):
  - Low risk (calm, seated, daytime, no alcohol) ~1:100
  - Standard/moderate 1:50–1:100
  - Higher risk (standing, late night, bar) ~1:50
  - High risk (concerts, festivals, rallies) 1:25–1:50
  - Very high profile 1:10–1:20
  Ratio must be a CALCULATED OUTPUT off the risk assessment, not a fixed input.

## Honesty rules for the build (derived from the flags above)
Every number the product shows must carry a provenance tag: STATUTE / STANDARD / INDUSTRY-PRACTICE / ESTIMATE / OBSERVED / DERIVED. Anything flagged above ships as INDUSTRY-PRACTICE or ESTIMATE with the caveat visible. We never render an unverified figure as law.
