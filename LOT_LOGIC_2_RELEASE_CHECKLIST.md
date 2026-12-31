# Lot Logic 2.0 — release validation

**Scope:** Commercial Lot Logic evaluator, acquisition pipeline, account/billing and shared release infrastructure only. No Garage Logic or Motor Match feature work.

**Baseline:** PR #46 / `dbe0d27b3c6668a7686fae12daa334cc4ac01e77` (Dec 17, 2026). Work is isolated; no production merge or rollout without owner's explicit approval. Feature freeze: fix demonstrated defects only. Do not commit dealer exports, credentials, provider payloads or customer data to the public repository.

## December 30 validation

The configuration search status was misleading: MarketCheck can already have searched the confirmed trim/configuration, while the stored completion scope tracks the separate targeted national Auto.dev search. Pending national discovery now has an explicit status and action label; completed and unsupported outcomes remain distinct. No change to search calls, pricing, scope keys, evaluation persistence, or billing rules. Browser acceptance of the exact December 17 case is pending: the recovered private exports date through December 16, and the exact later browser state was not captured.

Replayed 21 historical exports locally, covering the BMW, Toyota, Tesla and other existing benchmarks. Results use historical asking-price inputs, not observed sale prices; repeated exports are not independent validation vehicles.

| Gate | Evidence | Status |
| --- | --- | --- |
| Configuration status | Five new scope/presentation assertions; 147 comp assertions total | Offline passed; browser pending |
| Decision rules | 20 scenarios + 1,217 resale stress iterations | Offline passed |
| Benchmark recommendation | 508 scenario variations | Offline passed |
| Market/identity/adjacent-year/outlier rules | Existing market, identity and directional-anomaly suites | Offline passed |
| Dealer Fit | 7 profile checks and 21 frozen profiles/round trips | Offline passed; browser pending |
| Saved review projection | 21 frozen evaluator-to-snapshot/pipeline round trips, timing checks | Offline passed; real DB save/reopen pending |
| Regional coverage | 338 regional slices, maximum three close peers per region. Existing geographic sensitivity test requires at least four, so no eligible case. | Insufficient evidence — not passed |
| Billing | Period, checkout, post-cancel, event-ordering regressions | Offline passed; isolated E2E pending |
| Typecheck | Direct typecheck: 10 pre-existing shared-module field errors. Documented prebuild followed by typecheck passed. | Passed with prebuild; reproducibility risk |
| Production compilation | Fresh installed checkout, documented prebuild, `next build` completed successfully | Local pass; no deploy |
| Build reproducibility | Prebuild changes 36 tracked files outside this patch; none included in the staged fix. | Outstanding release-infrastructure risk |

No paid listing, VIN or AI provider calls are needed for these offline checks. No production database was accessed. Changes in replayed output versus previously captured output must be reviewed against policy and evidence, not automatically accepted as improvement.

## December 30 — persistence and tenant-scope follow-up

- A routine evaluator re-save no longer resets the pipeline status to Watching. Status changes continue through the existing status endpoint; new records start at Watching.
- The authenticated user-scoped draft now persists the saved evaluation ID, scoped clarification responses and manual-cost guard. A normal refresh no longer turns a previously saved evaluation into a new unsaved evaluation. Older drafts without these optional fields still load; this is not a concurrent-save idempotency guarantee.
- Saved evaluations now retain the resolved vehicle identity, search coverage and market timing/liquidity summary. Reopening a saved evaluation does not start the automatic improvement pass; deliberate search actions remain available. Historical payloads lacking these fields do not acquire fabricated evidence. This does not freeze dealer assumptions or make the legacy persisted columns V2-authoritative.
- VIN-based cost-edit recovery now requires matching confirmed cab, bed, trim, drivetrain, cylinders and secondary fuel/electrification as well as the previous identity and mileage scope. Old transient checkpoints are intentionally not eligible. Manual/non-VIN checkpoint recovery remains unsupported.
- New deterministic tests exercise the actual save, status and saved-page handlers (external auth, telemetry and PostgREST boundaries replaced with synthetic fixtures) plus actual billing allowance/usage functions. They cover cross-company read/update denial, anonymous requests, re-save after draft restoration preserving the pipeline row/status, saved timing/clarification payload, exhausted trial re-open, tenant-scoped idempotency and final gifted-credit re-open. Synthetic redemption simulates the result of the SQL RPC; it does not validate RLS, database concurrency, gifted redemption atomicity, actual Stripe, or browser state transitions.
- Rerun: 16 of 17 offline suites passed with the same 21 historical exports; the geographic sensitivity gate remains insufficient for the existing four-close-peer minimum. Local postprebuild TypeScript check and production compilation both passed. Prebuild again changed 36 tracked shared files; all generated worktree changes were discarded. No listing/VIN/AI calls or production writes. No deployment.

**Remaining before approval:** real browser refresh and edit-state acceptance, older records, save/reopen against isolated authenticated DB including RLS, checkout/credit concurrency and gift/usage partial-failure recovery, and agreement on authoritative V2 persisted fields. Do not promote this branch directly to production.

## Acceptance checklist

- [x] Recover existing private evaluator export inputs and pin the review branch baseline.
- [x] Diagnose the specific misleading configuration-search status and add deterministic cases.
- [x] Replay recommendation, market qualification, Dealer Fit and snapshot-projection checks.
- [ ] Independently review exact candidate diff and evidence; browser-check the BMW configuration path (initial regional search, optional additional national search, no redundant action on completed scope, refresh).
- [ ] Review pricing-cohort deltas and representative real dealer decisions; obtain missing geography sensitivity evidence without relaxing close-peer thresholds.
- [ ] Validate edit vehicle/cost, refresh, save/reopen, pipeline, no duplicate usage and old evaluations in an isolated authenticated environment.
- [ ] Validate account, subscription/checkout redirects, credit accounting, tenant isolation and mobile/desktop UX in that environment.
- [ ] Reconcile #46 with current main and review relevant pending fixes; no unrelated changes.
- [ ] Design the release candidate so 2.0 is server-authoritative and all persistence/consumers agree on the version; rollback to 1.0; retire preview-only comparison interface.
- [ ] Verify preview environment separation, build drift and known-good rollback. Record exact reviewed candidate SHA, checks, limitations and owner approval before publication.

## Reproduce offline

From an installed checkout (Node 24, `npm ci`), pass the existing private export JSON paths, not live API keys:

```sh
npm install --prefix /absolute/path/to/ll-validation-tools --no-save --ignore-scripts @electric-sql/pglite@0.3.14
LOT_LOGIC_PGLITE_PATH=/absolute/path/to/ll-validation-tools/node_modules/@electric-sql/pglite/dist/index.js \
  bash scripts/run-lot-logic-release-validation.sh /absolute/private/path/*.json
```

This wraps 18 regression runners (17 TypeScript checks and an embedded PostgreSQL migration check), continues through failures and exits nonzero if any check is not passed. It does not replace browser, hosted or database tests. It uses pinned tsx 4.20.6; in constrained execution environments the official installed tsx loader can be passed via `LOT_LOGIC_TSX_LOADER`. Keep raw replay logs and data private.

For full build verification use the repository's CI commands in a disposable checkout, record tracked diffs before/after `npm run prebuild`, and do not stage generated changes. Do not run a hosted deploy to test offline assertions.

## Ownership

Implementer records exact commit and checks; independent reviewer examines changes and the evidence; validator confirms isolated functional/role workflows; product owner decides disputed automotive behavior and authorizes the exact release. This is a working checklist, not a sign-off.

## December 30 — 2.0 decision authority integration candidate

**Activation (isolated validation only):** build with `NEXT_PUBLIC_LL_ENGINE_AUTHORITY=1`. This enables the existing 2.0 evaluator path independently of `NEXT_PUBLIC_LL_ENGINE_REVIEW`, hides the development comparison/export UI, and requires a matching input contract on the authenticated save endpoint. Leave both flags off for 1.0 rollback (a new build is required for public Next.js flags). No environment variables, deployed settings, database schema or production records were changed.

**Storage and consumers**
- `payload.authoritativeDecision` is the versioned, server-computed acquisition snapshot. The authenticated save endpoint recalculates 2.0 from submitted comps, normalized valuation input, dealer assumption snapshot, condition/identity, clarification answers and timing. It rejects stale/mismatched browser outputs before any write; it does not verify raw listing or condition evidence against external providers. It also recomputes the 1.0 compatibility economics rather than trusting submitted derived numbers.
- `payload.authorityEvidence` stores the replay context; raw comps, costs and assumptions remain in their existing payload fields. No second provider request is needed. The actual saved result is returned to the evaluator. Prediction telemetry uses the canonical expected/conservative limits, retail, profit and verdict with a schema label; there is no 2.0 stretch-buy figure.
- Pipeline and Insights project canonical economics from the same stored snapshot in authority mode; physical legacy columns are deliberately unchanged in meaning for rollback and unrelated consumers. Historical 1.0 and shadow-only records remain 1.0 records in authority mode until the dealer explicitly re-saves. Unknown/corrupt canonical versions show unavailable decision metrics instead of silently falling back. Insights aggregates retain historical engine versions and existing aggregation rules.
- Reopening a saved 2.0 evaluation uses its stored assumptions, and shows a warning with the actual saved decision and financials if recalculation differs. Updating Pipeline explicitly replaces the saved result. Drafts retain the saved-result reference and comparison snapshot. The development comparison remains available in review-only mode.
- Verdict transition and automatic advancement in authority mode use qualified 2.0 pricing evidence rather than legacy included-listing count; unsupported or manual-only price estimates without market evidence do not count as completed. Billing endpoint/SQL and existing quotas are unchanged: server-side completion authority, charging after a formerly unpriced Verdict is refined, concurrency, retry and gifted-credit atomicity **still require acceptance and any needed fixes before commercial enablement**.

**Evidence and limits**
- Actual save/status/reopen handler fixtures validate mismatch rejection without persistence, stale-client rejection, canonical response and stored snapshot, legacy recomputation, preserved pipeline status, company isolation, old-version fallback, malformed-version fail-closed behavior and flag-off rollback reads. Test PostgREST is in-memory, not real RLS or Stripe.
- All 21 private historical captures reproduced client/server snapshot parity under the current request/purchasing-profile contract, and projected the exact stored 2.0 retail/profit/verdict. These are historical inputs, not new market validation or browser tests.
- Full offline gate remained 16/17; regional sensitivity still lacks a qualifying four-close-peer regional cohort. Final postprebuild TypeScript check and production compilation with authority flag enabled passed. All 36 unrelated prebuild worktree mutations were discarded. No provider calls or deployment required.
- The physical schema is unchanged. Other shared products and SQL consumers (including Inventory handoff) continue reading compatibility columns by design and are out of scope. Real PostgREST JSON projection, browser acceptance of reopen and edits, evidence integrity, billing transitions, and flag-enabled preview isolation are mandatory before release. A rollback to 1.0 is a flag-off rebuild; existing canonical payloads are retained until an evaluation is explicitly re-saved under 1.0.

## December 30 — Commercial readiness candidate

**Scope:** Lot Logic evaluator only; no changes to Garage Logic, inventory or Motor Match. No deployment, production database access, migration application, Stripe transaction or listing/VIN/AI provider request.

- The 2.0 completion endpoint recomputes the server decision and uses the same qualifying market evidence as persistence. Refining an unpriced result requires a successful completion confirmation before exposing the updated Verdict. Direct save cannot bypass the allowance. Manual-only and unpriced results do not consume a credit. Already priced historical 1.0 records and previously completed subjects can reopen without another charge; formerly unpriced records cannot use the historical exemption.
- Candidate migration `20261230000100_lot_logic_completion_transaction.sql` adds a service-role-only completion RPC. It checks active membership, serializes the authority completion path per company, verifies a fresh usage/billing/gift snapshot, records the credit debit and usage event atomically, and recovers prior orphan gifted redemptions without a second debit. The existing allowance policy remains in trusted server code.
- The checkout handler rejects invalid plan input and refuses to create a second subscription when an existing Stripe subscription is unpaid or paused. The existing billing portal remains the management route.
- Actual handler fixtures exercise unpriced-to-priced transition, forged decision rejection, exhausted trial/direct save, retry, historical priced reopening, gifted-credit idempotency, foreign company denial, checkout/portal/status and scheduled downgrade. Stripe and PostgREST are stubbed; there are no actual external purchases.
- An embedded PostgreSQL test runs the actual billing, usage, gift and candidate migration SQL, checking permissions, stale snapshot rejection, idempotency, cross-company membership, orphan recovery and transactional rollback on a deliberately failed usage insert. This is not independent concurrent sessions, deployed RLS or a hosted database.

**Activation prerequisite:** apply and verify the candidate migration only in a genuinely isolated validation database before enabling the authority flag in a matching build. Do not mix legacy metering writers and authority-mode writers sharing the same company database during validation/activation; the old writer does not take the new lock. The migration has not been applied remotely. The 1.0 path is still the default.

**Offline result:** 17 of 18 suites passed against 21 private historical exports. The existing search-coverage gate remains incomplete because the regional four-close-peer minimum was not met. The postprebuild TypeScript check and authority-enabled production build passed; unrelated generated changes were discarded.

**Remaining release blockers**
- Independent review and isolated authenticated desktop/mobile smoke tests: registration, onboarding/dealer profile, payment selection, Stripe test-mode checkout/webhook/portal and subscription changes, saved-record refresh, edits and pipeline.
- Real PostgreSQL RLS and multi-connection quota/credit concurrency (including webhook changes), checkout session races before a webhook, low-balance and failure/retry testing; inspect existing provider-evidence trust boundary (server recomputation does not authenticate upstream raw data or independently verify a newly supplied session ID).
- Missing qualified geographic replay cohort; reconcile #46 with main, confirm rollback and preview isolation, and resolve existing shared prebuild drift without staging out-of-scope mutations. Exact reviewed candidate SHA and explicit release-owner approval are required.

## December 31 — Account lifecycle, RLS and authority trust boundary

- The dedicated hosted Supabase project `lot-logic-stripe-test` was found inactive. No hosted database, real Auth user, Stripe payment, listing request or deployment was created or modified in this cycle. Do not substitute the production project. Resume the existing test project only with the owner's agreement, then inspect its schema/config and confirm separation before applying a migration.
- Fixed public onboarding retries so they insert missing defaults without resetting a paid plan, gifted balance, custom API budget, saved dealership ZIP or market settings. An already-linked ordinary member can resume without changing company settings; an unrelated public signup is rejected. The seed route is still not a single transaction; duplicate simultaneous brand-new provisioning remains a concurrency acceptance case.
- Actual handler fixtures traverse signup provisioning, five-credit trial, invalid/failed checkout, signed test-mode subscription and invoice webhooks (including invalid signature, wrong mode and duplicate event rejection), first-paid rollover, plan upgrade, payment-failure/recovery, stale period and cancellation. No Stripe network requests: checkout/portal calls and PostgREST remain test doubles. The Auth identity is synthetic.
- Hardened local redirect validation for login, email confirmation and callback (including backslash, encoded network-path separators, and non-local schemes). This protects the shared login surface; no Garage Logic functionality was changed.
- Actual embedded PostgreSQL tenant policies now exercise member/admin/anonymous read boundaries for billing, usage, gift ledger and evaluator rows. The existing authenticated evaluation INSERT/UPDATE grant allowed direct mutation of own-tenant authority receipts. The still-unapplied candidate migration closes this: authenticated users can SELECT tenant rows and update only Pipeline status/updated_by under existing RLS. The authenticated, tenant-filtered server save route is the trusted writer; the service-role client is not used in the browser. A one-time, service-read-only exemption table freezes pre-migration priced legacy records; arbitrary client receipts no longer grandfather a new result. Reopened priced Verdicts re-confirm server-side before showing the decision (recorded subjects do not consume another credit). Actual embedded SQL verifies own-tenant status remains writable, cross-tenant access is denied, payload/exemption tampering is denied, and legacy backfill excludes unpriced rows. Embedded Auth UID is a fixture, not hosted Auth/JWT validation.
- This migration must be applied exactly once; its guard aborts if any pre-existing canonical-looking payload exists. Review such rows rather than deleting them. The legacy backfill reflects existing saved data and cannot retrospectively authenticate historic client-entered evidence. Neither provider-sourced evidence authenticity, binding newly supplied evaluation subjects to actual vehicle identity, nor same-period stale webhook ordering, concurrent first checkout/provisioning and completion-vs-webhook races have been proven.

**Revised migration/deploy order (requires owner signoff):** deploy the matching server writer with authority off *in isolated validation first*, apply the candidate migration and verify grants/legacy backfill, then build with authority on. An old writer uses direct authenticated INSERT/UPDATE and will fail with the tightened grants. Rollback to 1.0 is a matching flag-off build that still uses the trusted server writer; a rollback to older code would need an explicitly reviewed grants rollback. Do not mix 1.0 legacy metering and 2.0 authority builds on the same company DB. Existing purchase RPC is untouched; validate compatibility before any shared production grant change.

**Built-app smoke:** local signup HTML, protected evaluator redirect and email confirmation failure handling can run against synthetic HTTP Auth, without hosted services. Run this only in a disposable checkout after the usual prebuild (discard unrelated generated changes):

```sh
NEXT_PUBLIC_LL_ENGINE_AUTHORITY=1 \
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54391 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=fixture_anon_only \
SUPABASE_SERVICE_ROLE_KEY=fixture_service_only NEXT_TELEMETRY_DISABLED=1 \
  node_modules/.bin/next build
python scripts/run-commercial-http-smoke.py
```

Final postprebuild TypeScript and authority-enabled production compilation passed. The repeatable HTTP smoke passed for actual signup SSR, protected-route redirects, expired and valid synthetic confirmation, session-cookie propagation to authenticated onboarding, and unsafe destination rejection. All unrelated generated worktree changes were discarded. The offline suite remains 17/18 (geographic coverage outstanding). A browser binary was unavailable in the executor, so no desktop/mobile hydration, clickable workflow, real confirmation email or hosted Stripe test is claimed. Continue with the already identified geographic four-close-peer coverage gap after the isolated commercial smoke. Browser acceptance and actual authenticated service connectivity are still release blockers.

## 2.0 product audit — following December 31 commercial validation

Stripe test project remains paused per release owner direction. The earlier commercial acceptance proposal is replaced by focused Lot Logic account/credit acceptance; no full Stripe checkout retest unless a targeted regression is found. Preserve the current subscriptions and Stripe configuration. Lot Logic evaluator only; no Garage Logic/Motor Match expansion.

| Original product request | Current code evidence | Remaining acceptance |
| --- | --- | --- |
| Weighted comparable pricing, year/trim corrections, range, confidence, material-risk and Worth Investigating verdict | `market-v2.ts`, `market-adjustments.ts`, `v2.ts`, authority snapshot | Geography below; verify representative decisions and exact valuation labels; no realized-sale accuracy claim |
| Configuration resolution, explicit don't-know answers, safe reclassification, directional outlier guard | Confirm configuration dialog, clarification and identity modules, frozen regression | Check BMW, Tacoma and Camry configuration/edit path visually; no automatic search on reopen |
| Improve search, status/update counters, bounded auto search, high-confidence auto Verdict | Market card and refinement events | Corrected navigation below; test actual browser with initial, completed automatic, interrupted and manual search paths |
| Clean Verdict, Suggested/Conservative Max Buy, valuation evidence pills, profit goals, all-in zero/edit and Decision Details | Existing Verdict cards, conditional details and cost editor | Desktop/mobile visual review, cost edit/refresh/save and consistent Pipeline value |
| Dealer Fit editable profile and make emphasis, meaningful unknown state | Purchasing profile controls and review model | Check one profile edit and verify score/profile persists; review ambiguous preferences |
| Marketability display | Current-age gauge and historical observation qualification; no promised time-to-sale with insufficient sold evidence | Visual review; compare current age and historical timing labels |
| Pipeline simplified decision and new evaluation reset | Saved evaluation projection, fresh workspace navigation, status endpoint | Confirm new evaluation reset and saved record reopening; inspect compact decision column |
| Authoritative 2.0 vs shadow comparison | Versioned authoritative writer and matching consumer path, comparison hidden when flag enabled | Migration and matching build ordering, isolated authenticated account/credit smoke, release-owner approval |

### Geographic evidence and market navigation fixes
- The provider contracts overload `region/regionZip`: MarketCheck uses search center, Auto.dev uses seller location. Never treat these mixed fields as evidence of distinct physical markets. Pricing now groups matched year/trim pairs by **reported seller city and state** only; unknown locations cannot generate a learned price adjustment. The market evidence disclosure describes seller cities and unknown locations separately from actual recorded search centers. This is a conservative same-city proxy, not a calibrated regional price model. No change to close-peer thresholds, weighting, provider budgets or 1.0.
- Matched-pair tests preserve the supported synthetic year/trim corrections, reject false same-search-center pairs in different seller cities, refuse adjustments from unknown seller locations, and retain same-city evidence across different search centers. All 21 historical exports: before/after market retail, range, confidence and peer counts identical; zero learned adjustment rows in either version. Historical inputs do not validate future adjustments or realized sales.
- The regional audit previously grouped MarketCheck search ZIP, Auto.dev seller ZIP and unknown labels together and compared a reduced decision invocation with a full acquisition review. It now reports retrieval-center, seller-city and seller-state slices separately and uses the same full review/clarification/profile pipeline for both sides. The original minimum of four qualified close peers and comparable adverse ceiling is unchanged. No replacement of the retrieval gate with a statewide cohort.
- Real frozen inputs: 66 confirmed retrieval-center slices (max 3 close peers), 796 seller-city slices (max 2), 245 seller-state slices (max 6; one qualifying state cohort but no comparable conservative ceiling). Retrieval evidence remains **not passed**. The old mixed 338-slice count was not 338 verified search centers.
- Fixed a navigation deadlock: optional additional geography/configuration recommendation no longer disables the explicit Continue to Verdict action when no work is running. High-confidence automatic advancement can resume after an actually completed automatic search with a recorded nonfailed refinement and no outstanding cross-check. A failed/manual/restored/unfinished search never triggers automatic advancement. Search effect defers while a Verdict confirmation or evidence/configuration dialog is active. All completion/credit checks remain in place. Browser visual acceptance pending.

### Targeted geographic acceptance (bounded provider plan)
1. Reuse the previously captured 2019 Toyota Camry XSE 2.5L four-cylinder gasoline FWD (~117k mi) benchmark. Its Durham 27707 search-center slice already had three close peers. Start with one narrow, confirmed exact-configuration search in a large untested market (e.g., Charlotte or Atlanta) using an authorized nonproduction test configuration. Review the actual returned candidates and export the resulting engine-review snapshot privately.
2. If the four-close-peer search-center minimum is not reached, allow one additional targeted market or use a common lower-mileage exact-configuration vehicle. Stop once a comparable cohort is available or after these two deliberately bounded searches; report insufficient evidence if it remains. Do not lower quality, configuration or sample thresholds. This is diagnostic asking-price evidence, not predictive validation.
3. A new authorized provider key/test environment, or exported evaluation using the existing reviewed test flow, is required for fresh evidence. No paid provider key was available in this local executor; do not extract production credentials or run production evaluations to circumvent isolation.

**Release blockers:** actual local/hosted authenticated account and credit smoke with the matching candidate migration/writer, mobile/desktop product acceptance, regional data gap, reconciliation with main, subject-identity metering integrity and concurrency preflight already documented. Do not re-open broad commercial implementation unless a focused failure justifies it.

**Final offline verification:** postprebuild TypeScript, authority-enabled production compilation using local fixture keys, and built-app HTTP smoke all passed; offline validation remains 17/18 with geographic coverage incomplete. No paid provider calls, Stripe transactions, hosted database changes or Netlify deployment. Unrelated generated worktree changes were discarded. Before any fresh provider query, confirm the authorized test configuration and a known per-call cost and hard call limit; otherwise stop.

## Launch validation — evaluation identity and credit reuse

- Reproduced a launch-relevant metering flaw in the real completion handler with synthetic Auth/PostgREST: a different declared vehicle using the same completed session returned HTTP 200 instead of the expected HTTP 409. Direct save used the same completion path.
- The candidate, still-unapplied migration now accepts a server-derived SHA-256 vehicle identity in the atomic completion RPC. VIN is the stable identity when available; VIN-less identity is the declared normalized year/make/model/trim. Price, bid, mileage and cost edits do not change the bound subject. Saved records with known identity reject replacement. The server also rejects a declared make/model/year inconsistent with the market calculation. Existing pre-authority usage receipts without a binding are bound on first reuse under the company lock (not retrospective provider authentication). A priced legacy saved exemption still requires its known saved identity to agree.
- Actual route fixtures now verify the former bypass returns 409 on completion and direct save, saved vehicle replacement returns 409, inconsistent market vehicle returns 422, case-only correction remains allowed, and repeat confirmation/save does not spend another credit. Actual embedded PostgreSQL verifies distinct identity rejection, unchanged original receipt and usage, legacy receipt first binding, existing permissions, gift idempotency, and atomic rollback. The frozen replay fixture now supplies the complete vehicle identity that the actual client sends; all 21 replays retain display/server/pipeline parity.
- Scope limitation: a manual vehicle without a VIN cannot distinguish two physically different cars of the same basic configuration; neither the VIN nor listing evidence is independently authenticated against upstream providers. Legacy records missing their original vehicle identity cannot retrospectively establish it. Independent PostgreSQL connections and hosted Auth still need acceptance; the embedded run is not a concurrency test.
- Live geographic evidence and desktop/mobile hydration remain unverified. No isolated automotive provider credentials or functional browser executable are present in this executor. Do not run production credentials, restore Stripe, or create a paid deployment to circumvent this. Prefer an existing isolated preview/test account or a privately exported targeted search review; retain the maximum of two searches and verify provider limits before execution.

**Result:** 17/18 offline regression suites passed (the only incomplete suite is genuine geographic search-center coverage); the launch-readiness replay was rerun after making its synthetic request match the complete client vehicle identity. Postprebuild TypeScript, authority-enabled production build and built-app HTTP smoke passed with fixture keys. No external provider requests, Stripe transactions, hosted database changes, deploys or merge to main. The existing candidate migration/RPC must be deployed together with its matching server caller; neither has been activated in a hosted environment.

## Live acceptance on existing #46 preview — two customer-authorized evaluations

- Existing hosted review build (not the current authority candidate): authenticated successfully; manual vehicle entry, VIN decoding, unknown-condition flow, automatic market refinement, configuration reassessment without a new search, explicit Verdict transition, cost editor, new-evaluation reset, and Decision Details panel all exercised. No fictitious records saved to the live Pipeline, no dealer profile changes, Stripe changes, hosted migration or deployment. Actual provider charge count/cost was not independently inspected; only two requested evaluation flows were initiated and no additional manual search was ordered.
- Manual benchmark: 2019 Camry XSE, 117k mi, synthetic $10,500 bid; 119 raw candidates, 98 used after confirming 4 cylinders/FWD, zero close peers, $16,700 retail, $13,700–$20,900 range and Low confidence. Verdict remained conditional and acknowledged unknown condition. Changing the test auction fee by $500 moved all-in cost from $10,500 to $11,000 and suggested/conservative ceilings down $500 each, with all 119 raw candidates preserved.
- VIN benchmark: 2019 Camry XSE, 110,262 mi, same synthetic bid; 23 candidates, 17 used, 2 close peers, $18,100 retail, $15,400–$21,900 range and Low confidence. Reported gasoline, 4 cylinders and 2WD; the latter two were correctly locked in the dialog. Reconfirming trim stayed on Verdict and preserved the 23 candidates. New-evaluation reset was confirmed before this benchmark.
- Both genuine private downloads pass current-candidate authority parity and saved-Pipeline projection replay, but neither reaches the four-close-peer retrieval-center criterion. The manual export lacks subject fuel even though the test intent was gasoline. As a separate explicitly hypothetical diagnostic (not a genuine frozen review), setting the intended fuel to gasoline in a copy of that captured input yields four qualified close peers in Greenville search center 29601, Medium confidence, $19,400 regional vs $19,300 full retail, $6,000 regional vs $9,200 full adverse ceiling. This confirms material geographic sensitivity without spending another provider request. Do not count the modified input as authentic acceptance evidence or lower the criteria.
- Candidate-only fix: manual configuration now offers an explicit optional fuel/propulsion selector, retains dealer-confirmed provenance, and feeds subsequent search/qualification and 2.0 valuation input. Unknown stays unknown; VIN-backed reported configuration behavior is preserved. Existing candidate listings are reassessed without requesting a new search. New provenance assertions passed. The fix has not been visually verified in a hosted build; no further live lookup was made.
- The hosted preview explicitly labels itself legacy-storage review mode, so this round is not an end-to-end acceptance of the newer server authority migration, account/credit transaction, or mobile browser. The synthetic test draft remains unsaved. A matched candidate build, migration sequencing/rollback approval, and narrow final acceptance are still necessary before launch.

**Verification:** 17/18 offline suites on 23 genuine exports; 23/23 authority/pipeline replays passed. Postprebuild TypeScript, authority-enabled production compilation and built-app HTTP smoke passed using local fixture keys. Unrelated prebuild-generated Garage Logic changes discarded. No additional live provider requests after the two authorized evaluations.
