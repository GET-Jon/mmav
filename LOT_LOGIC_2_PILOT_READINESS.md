# Lot Logic 2.0 — controlled pilot readiness (branch #46)
This supersedes earlier shadow-review documentation where it says the preview cannot save a shadow result. The existing production engine remains authoritative. Do not merge to main or enable the comparison in production without approval.

## What is supported
- Qualification, weighted asking-price retail, matched trim/year adjustment, conservative range and explicit missing information. These are directional asking-price estimates, not validated sale prices.
- Expected and adverse acquisition limits, dealer target, scenario economics, consistent verdicts and actionable reasons; "Worth investigating" denotes promising but uncertain opportunities.
- Timing is a separate marketability signal. Median age of unique qualified close listings (minimum three reported positive ages) is preferred, otherwise qualified related listings. The broader search average is context only. Historical provider timing requires a source and at least eight reported observations; it is not exact-configuration sell-through or a forecast. The 75-day aged-inventory review prompt is an explicit policy threshold, not a calibrated holding-cost prediction. Timing never changes retail, bid ceilings or profit calculations.
- The same deterministic acquisition-review function supplies the development evaluator, downloaded replay and a versioned snapshot stored inside the existing evaluation JSON only when a user saves from the preview. Pipeline shows that snapshot separately, not a recomputed verdict. Older records are marked unavailable. The 1.0 decision field, costs, billing, and operational status are unchanged. No migrations, additional provider requests, or backfills.

## Acceptance and gates
| Gate | Test | Status |
| --- | --- | --- |
| Mathematical and logical consistency | 122 comp assertions, 20 decision scenarios + 1,217 stress iterations, 207 benchmark variations, market and qualification tests; typecheck | Local pass |
| Repeatability | All eight frozen snapshots replay; 8 versioned result serialization/pipeline projection round trips; stale/unknown snapshot version rejected | Local pass |
| Timing quality | Active-only listing ages never imply days to sale, historical source/sample gate, excluded listings not counted; all eight frozen cases show no supported historical timing | Local pass |
| Integrated workflow | Deploy preview, evaluate a test vehicle, save to pipeline, verify same 2.0 verdict / retail / expected profit / both ceilings, reopen and refresh, ensure old rows and production flag-off remain unaffected | Pending live preview verification |
| Accuracy | Manually review a diverse sample of real dealer decisions, including clean/branded title, condition issues, ambiguous trim, and sparse evidence; compare against actual acquisition and realized proceeds where available | Pending pilot |
| Production switch | Explicit user authorization, server-authoritative validation and persistence, verify all consumers use same version and retain rollback to 1.0; remove the comparison UI from production | Not authorized |

## Pilot observations to collect
For each evaluation, capture original inputs, timestamp, engine version, what the dealer would do and why, any discovered material defect, accepted bid and actual all-in cost, realized net sale price and sale date if sold. Keep unknowns explicitly unknown. Retain unsuccessful/skipped cases to avoid survivorship bias. Realized outcomes are not currently available in the frozen benchmark, so no numeric predictive performance claim is justified. Treat the pilot as supervised decision support, not automated buying.

## Reproduce
Run from repo root with the frozen snapshot paths:
`JITI_ALIAS="{\"@\":\"$PWD\"}" node_modules/.bin/jiti scripts/run-launch-readiness-regressions.ts /path/to/frozen/*.json`
`JITI_ALIAS="{\"@\":\"$PWD\"}" node_modules/.bin/jiti scripts/run-recommendation-v2-regressions.ts /path/to/frozen/*.json`
