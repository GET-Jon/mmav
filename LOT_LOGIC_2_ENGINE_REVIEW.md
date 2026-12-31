# Lot Logic 2.0 — shadow engine review

This branch is for education and comparison only. Existing UX, calculations, server APIs, billing, pipeline and persistence remain authoritative. The shadow evaluator consumes the same snapshot, does not call providers, and produces no writes. Do not merge the comparison panel or its build flag into production.

## Use
On the review branch, the comparison is enabled by default above the existing Verdict cards, including PR #46 Deploy Preview builds where branch environment variables may be absent. An explicit Netlify production context always disables the panel. Do not merge the review panel or this branch-specific configuration into main. New and reopened evaluations use the same panel. No separate customer-facing workflow is introduced.

## Rules (experimental)
- Expected opportunity and confidence are separate. Incomplete condition does not automatically erase upside; material unresolved risks block endorsement.
- No comparable evidence and no explicit resale override means unpriced; explicit manual overrides stay provisional.
- Scenario bounds are deterministic stress assumptions, NOT calibrated probabilities or forecasts. Use the existing normalized comp price range and minimum resale stress (5/10/15% by evidence grade), and condition ranges or labeled adverse cost allowances. Real-world losses can exceed the adverse scenario. No new provider calls.
- Reuse the original 20% pre-recon acquisition-basis profit policy mathematically, but honor the configured minimum and dealer target; round required profit up and maximum bid down. These are intentional experimental policy differences, not approved changes to 1.0.
- Distinguish nonviable expected economics, speculative upside, material risk, weak evidence, and resilience. Do not confuse missing data with zero exposure.
- Decision is deterministic; no AI calls or probability claims. No changes to historical records or training data.
- Existing risk grade is an input, not a new risk model. Dealer fit is a directional caution; future calibration is outstanding.

## Regression
`npx tsx scripts/run-decision-engine-v2-regressions.ts` exercises incomplete data, weak market evidence, high risk, no viable bid, configurations, fee/cost stress and rounding invariants. The existing regression suite remains unchanged.


### Phase 2 — experimental market estimation
The original selected-comp cohort and fallback median remain unchanged. The shadow estimator independently weights direct/near candidates by year, mileage, identity quality, incomplete configuration and capped corrections. It honors explicit exclusions, rejects supporting/rejected identities and reported material configuration conflicts, deduplicates by valid VIN or listing URL/id, and caps aggregate broader influence when at least two close peers exist. Additional eligible candidates already retrieved may participate; no new provider requests, no invented trim/year premium, no production or save changes. Manual retail overrides remain authoritative. The estimate uses adjusted asking prices plus the existing fast-sale discount; its range is a policy stress band (not sold-price validation or a statistical confidence interval). See scripts/run-market-v2-regressions.ts for synthetic and partial Lexus screenshot replay cases. Actual complete 52-candidate dataset and eventual sold outcomes are still needed to establish accuracy.


### Phase 3 — observed trim/model-year adjustments
Shadow estimator now honors existing generation boundaries and requires a known exact subject trim for learned adjustments. It uses at least three disjoint matched pairs (excluding the listing being adjusted), holding reported drivetrain, fuel, configuration signature, metro and mileage proximity constant. Year differences are observed within the same trim and generation; trim differences are observed within the same year. Both edges must be supported to combine them. Reject unstable, excessive or missing differences; no extrapolation, dealer overrides unchanged. Asking-price evidence, unobserved condition/options and data quality remain limitations. No provider requests or production changes. Synthetic Lexus cohorts test a -$3,000 year adjustment and +$2,000 trim adjustment; not claims about actual resale values. Retrieval and sold-outcome calibration remain next steps.
