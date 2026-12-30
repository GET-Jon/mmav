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
bash scripts/run-lot-logic-release-validation.sh /absolute/private/path/*.json
```

This wraps 17 regression runners, continues through failures and exits nonzero if any check is not passed. It does not replace browser, hosted or database tests. It uses pinned tsx 4.20.6; in constrained execution environments the official installed tsx loader can be passed via `LOT_LOGIC_TSX_LOADER`. Keep raw replay logs and data private.

For full build verification use the repository's CI commands in a disposable checkout, record tracked diffs before/after `npm run prebuild`, and do not stage generated changes. Do not run a hosted deploy to test offline assertions.

## Ownership

Implementer records exact commit and checks; independent reviewer examines changes and the evidence; validator confirms isolated functional/role workflows; product owner decides disputed automotive behavior and authorizes the exact release. This is a working checklist, not a sign-off.
