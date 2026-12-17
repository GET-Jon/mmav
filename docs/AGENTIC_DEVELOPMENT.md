# Lot Logic engineering assessment and operating guide

Audited December 17, 2026. Baseline: [GET-Jon/mmav at d8d3545](https://github.com/GET-Jon/mmav/tree/d8d354578cb8b179b4b4880d48d53cd339ecd5d6). Netlify's current ready production deploy reported the same SHA and branch `main` for `yourlotlogic.com`. This is the baseline for the foundation branch. [PR 46](https://github.com/GET-Jon/mmav/pull/46) remains a review-only 2.0 comparison. [PR 47](https://github.com/GET-Jon/mmav/pull/47) remains a separate sign-in change. Confirm the intended launch candidate with the product owner before running release validation.

## Architecture and ownership

| Surface | Verified source | Review implications |
| --- | --- | --- |
| Entry and session | [Home](../app/page.tsx) selects marketing, partner redirect, or guarded evaluator. [Middleware](../middleware.ts) handles the public-route allowlist and Supabase session. [New evaluation](../app/evaluate/new/page.tsx) clears the signed-in user's local draft. | Exercise anonymous, dealer and partner access and fresh-versus-restored draft behavior. Keep route authorization explicit around privileged operations. |
| Evaluator and pipeline | [Evaluation workspace](../components/evaluation/evaluation-workspace.tsx) joins identity, comps, condition, economics and user actions. [Deals](../app/deals/page.tsx) and [deal detail](../app/deals/%5Bid%5D/page.tsx) expose saved decisions. | Check the full user flow when a shared calculation, draft, status or save changes. Keep changes to deterministic rules in shared domain modules where practical. |
| Automotive evidence | [VIN decode](../app/api/vin/decode/route.ts), [identity profile](../lib/evaluation/vehicle-identity-profile.ts), [MarketCheck search](../app/api/marketcheck/search/route.ts), [Auto.dev discovery](../app/api/autodev/discovery/route.ts), [comps](../lib/comps.ts) and [valuation](../lib/valuation.ts). | Test identity and eligibility separately from pricing. Keep missing facts explicit. Check that national discovery and supporting evidence do not silently strengthen a local pricing conclusion. |
| Condition, AI and usage | [Condition analysis](../app/api/evaluations/condition-analysis/route.ts) and [summary](../app/api/evaluations/summary/route.ts) resolve user/company context and use [usage rules](../lib/billing/usage.ts). AI adapters live below [lib/ai](../lib/ai). | Separate provider responses from decision logic in tests. Validate duplicate requests, retries, temporary unavailability and usage accounting using isolated fixtures. |
| Billing and persistence | Supabase clients and company resolution under [lib/supabase](../lib/supabase), SQL under [supabase/migrations](../supabase/migrations), Stripe and billing rules under [lib/billing](../lib/billing). | Check company scoping, compatible migrations, webhook ordering and deduplication, and credit effects. [Preview billing isolation](../lib/billing/preview-isolation.ts) is a billing check, scoped to recognized Deploy Previews. |
| Inventory, partner and Motor Match | [Inventory](../app/mindful/inventory/page.tsx), [Car Plan](../lib/mindful-inventory/car-plan.ts), [partner access](../lib/partner-portal/access.ts), and [Motor Match API](../app/api/motor_match/route.ts) share the repository. [Intelligence specification](../LOT_LOGIC_INTELLIGENCE_SPEC.md) describes shared company learning and independent partner estimation. | Confirm entitlement and partner visibility when changing shared paths. The August 19 Inventory Operations Product Specification in the project provides workflow intent for intake, Car Plan, next-action ownership, execution and QC. |
| Operations | [Observability guide](SYSTEM_OBSERVABILITY.md), [API usage recording](../lib/observability/api-usage.ts), [health endpoint](../app/api/system/status/route.ts), and [MarketCheck controls](../lib/marketcheck/api-controls.ts). | Reuse existing signals for evaluation saves, search, provider calls and health. Usage telemetry is best-effort, so reconcile with provider billing when judging actual spend. |

## Technical and operational findings

1. **Build inputs can change during verification.** `package.json` chains many `ensure-*` scripts in both lifecycle hooks. [ensure-expand-search-source.mjs](../scripts/ensure-expand-search-source.mjs) reads and potentially rewrites tracked files. [Historical inventory QA](testing/fresh-vehicle-workflow.md) also documents source transformations. Record the tracked diff before and after prebuild. Later, move intended changes into checked-in source and retire transformations incrementally after comparing behavior.
2. **The existing CI is a viable starting point.** [Branch build check](../.github/workflows/branch-build-check.yml) runs on PRs targeting main or by dispatch. Its Node 24 job runs npm ci, prebuild, comp and four billing runners through pinned tsx, TypeScript and Next build. ESLint exists as a package script outside this workflow. The audited head returned no commit-associated workflow runs or combined statuses through the queried endpoints. Required-check enforcement and historical check results remain unverified.
3. **Domain coverage already exists.** [Comp runner](../scripts/run-comp-regressions.ts) exercises identity/equivalence, pricing cohorts, valuation, national sourcing and search orchestration. The [internal comp route](../app/api/internal/comp-regression/route.ts) runs a smaller subset. Billing has focused cases for period boundaries, initial checkout, post-cancel credit and event ordering, plus a [trial rollover runner](../scripts/run-trial-rollover-regressions.mjs). The launch workflow still needs repeatable browser and persisted-state evidence. PR 36 describes an offline identity pilot and PR 46 describes a deterministic shadow comparison, both branch-specific. Review those assets before creating a second harness.
4. **The local database tooling exists but bootstrap needs verification.** The inventory seed script targets local Docker/Supabase and the env sync script writes local keys to `.env.local`. No `supabase/config.toml` was available at the audited ref. Validate fresh initialization, migration order and repeatability before depending on these scripts in shared automation. [Stripe preview setup](stripe-test-preview-setup.md) provides a starting point for an isolated rehearsal.
5. **Deployment is configured beyond the repository.** Root `netlify.toml` was absent at the audited ref. Netlify confirmed the ready production deploy, domain and SHA. Build settings, branch-deploy selection, preview environment bindings, branch protection and rollback permissions were not verified. Past preview PR descriptions document deployment and isolation expectations, but do not establish current environment settings.

## Initial testing strategy

| Layer | Reuse and first coverage | Pass evidence |
| --- | --- | --- |
| Offline regression on changed code | Existing comp and billing scripts. Add targeted cases to existing runners as work touches those behaviors. Cover trial rollover, duplicate usage, old saved records, sparse and conflicting comps, subject/duplicate removal and missing condition or price inputs. | Named cases pass on the exact candidate; any previously failing case is reproduced separately on the base. No live calls. |
| Browser and functional smoke | Start with a checklist on a local or isolated environment. After sign-in, run VIN/manual entry → condition → comps → verdict → all-in cost → save/reopen → pipeline → New Evaluation. Cover mobile/desktop, editing or zeroing costs, changed assumptions, retry behavior, pending feedback and no duplicate usage on retry. | Expected view and persisted state match, including a reopened legacy record. Document screenshots or fixture IDs privately and record any skipped steps. |
| Roles and data integration | Local seeded companies A and B, dealer-only user, inventory owner and partner. Check role eligibility, cross-company isolation, intake/purchase handoff where enabled, Car Plan work approvals and independent partner submission. Exercise Stripe test checkout and replay with isolated accounts when billing changes. | Allowed operations succeed, inappropriate operations are denied, and retries preserve state and credits. Test against a fresh local migration stack. |
| Automotive intelligence | Build on the comp runner and inspect PRs 36/46. Freeze sanitized inputs and use the same snapshot for each engine. Label identity, direct/near/supporting eligibility and grounds for abstention independently. Include Velar P300 vs trim, M3 vs 340i, drivetrain/fuel conflicts, sparse markets, duplicates and auction vs retail. Use ranges and invariants for pricing. | Track direct-comp precision, hard-exclusion failures, usable cohort coverage, false high-confidence calls and variance against approved ranges. Separate asking prices from verified sale prices and preserve a holdout beyond tuning examples. |
| Provider contracts | Use synthetic request/response fixtures for NHTSA, MarketCheck, Auto.dev and AI. Cover empty, partial, conflicting, duplicate, stale, timeout, 429 and failed payload cases. Use a small approved live sample only for contract drift or launch questions fixtures cannot answer. | Fixture runs use zero live calls. Record provider requests, limits, stop reasons and spend for approved live runs. |

### Running the existing checks

From a clean disposable checkout with Node 24, use the commands in the branch build workflow. `npm ci` and the initial pinned tsx download may need registry access. The local build may need framework asset downloads. Keep provider and production credentials out of this run.

```sh
npm ci
npm run prebuild
git status --short
git diff --exit-code
npx --yes tsx@4.20.6 scripts/run-comp-regressions.ts
npx --yes tsx@4.20.6 scripts/run-billing-period-regressions.ts
npx --yes tsx@4.20.6 scripts/run-initial-checkout-regressions.ts
npx --yes tsx@4.20.6 scripts/run-post-cancel-regressions.ts
npx --yes tsx@4.20.6 scripts/run-subscription-event-regressions.ts
node --experimental-strip-types scripts/run-trial-rollover-regressions.mjs
npx tsc --noEmit
npx next build
```

Review and explain any prebuild drift before using the resulting build as release evidence. Run lint on touched code where appropriate and record existing repo-wide failures separately.

## Independent implementation and release

1. **Product owner or maintainer** identifies the base SHA, scope, expected outcomes and risk areas. Include fixture, preview, migration and rollback needs when applicable.
2. **Implementer** works on a disposable checkout or isolated branch and posts the diff, exact SHA, check output, baseline failures and open questions. Favor small changes with acceptance criteria and use existing fixtures.
3. **Independent reviewer** examines the actual diff and requirements without relying on the implementer's conclusions. Check compatibility with saved records, usage/billing, company/partner boundaries, data migrations, cost and failure recovery. The reviewer records findings and rechecks changes that address them.
4. **Validator** runs or confirms CI on the candidate and exercises the smallest set of impacted user flows against synthetic/local or verified isolated data. Use one Netlify preview when browser or deployment evidence is required. Batch related fixes before rebuilding and record any preview approval, provider budget and external service usage.
5. **Product owner** approves the exact reviewed SHA for release. The release operator records the published SHA, verifies the agreed read-only production smoke and health signals, and identifies the previous known-good deploy. For schema or data changes, review compatibility and recovery steps before release because rolling back a site deploy leaves persisted data as-is.

## Prioritized backlog

| Priority | Work | Done when |
| --- | --- | --- |
| P0 · alongside launch | Pin the production/preview candidate, confirm authoritative engine, and run the existing CI checks and one isolated launch smoke. | Candidate SHA and environment verified, evaluator and pipeline smoke captured, any release-blocking failure escalated, owner approval recorded. |
| P0 · alongside launch | Verify preview separation and release controls with read-only metadata and authorized settings review. | Production and preview branches, environment bindings, required checks, responsible approver and known-good deploy documented. |
| P1 · next iteration | Establish prebuild reproducibility and local fixture bootstrap on a fresh checkout. | Documented local bootstrap works with synthetic data. CI reports tracked drift, and existing failures have an owner and a baseline. |
| P1 · next iteration | Add a small repeatable browser smoke and usage-idempotency test to the current CI setup once the local fixture stack is repeatable. | Core dealer journey and retry behavior pass against isolated data with no hosted deploy or paid provider calls required. |
| P1 · next iteration | Reuse the identity pilot and 2.0 comparison to create a labeled fixture and holdout set. | Exact candidate and baseline run against identical inputs, and reviewer-approved regression thresholds are recorded before engine promotion. |
| P2 · after launch | Retire source-writing hooks in small, independently reviewed changes. Add deeper contract, role and inventory workflows where recurring defects warrant them. | Outcomes match fixtures after each hook removal. Local development and CI compile the same tracked sources. |

## Change record and limitations

This branch adds durable repository guidance through `AGENTS.md`, replaces the scaffold README with project-specific navigation, and adds this assessment. It changes documentation only. Source and environment findings are grounded in GitHub file reads, the listed PR metadata, and Netlify deploy metadata. The local execution environment disconnected before checkout validation. A fresh clone, build, full test execution, exhaustive file inventory, complete migration/RLS review and browser smoke remain pending. No production data access, paid automotive/AI requests, preview request, or deployment configuration change was needed for this audit.
