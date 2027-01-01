/** Replay a privately exported, redacted, server-saved evaluation without provider calls.
 * This is the same retrieval-center acceptance rule as the frozen review audit;
 * a seller location is not a search center, and asking prices are not sale prices. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acquisitionReview } from "../lib/decision-engine/acquisition-review";
import { readAuthorityRecord, sameAcquisitionSnapshot, type AuthorityRequest } from "../lib/decision-engine/authority";
import { retrievalCenter } from "../lib/decision-engine/seller-geography";
import { calculateValuation } from "../lib/valuation";
import type { Assumptions } from "../types/assumptions";
import type { MarketComp } from "../types/comps";
import type { ValuationInput } from "../types/evaluation";

type Capture = {
  evidence: Omit<AuthorityRequest, "expected">;
  assumptions: Assumptions;
  valuation: ValuationInput;
  decision: unknown;
  comps: MarketComp[];
};

assert.ok(process.argv.length > 2, "Supply a private saved-authority capture JSON file");
let qualified = 0;
for (const file of process.argv.slice(2)) {
  const capture = JSON.parse(readFileSync(file, "utf8")) as Capture;
  const saved = readAuthorityRecord(capture.decision);
  assert.ok(saved, "A valid authoritative saved decision is required");
  const legacy = calculateValuation(capture.valuation, capture.assumptions);
  const decision = { ...capture.evidence.decision, valuation: capture.valuation };
  const evaluate = (comps: MarketComp[]) => acquisitionReview(
    { ...capture.evidence.market, comps, assumptions: capture.assumptions },
    decision, legacy, null, capture.evidence.timing, undefined,
    { context: capture.evidence.context, responses: capture.evidence.responses },
  );
  const full = evaluate(capture.comps);
  assert.ok(sameAcquisitionSnapshot(full.snapshot, saved.snapshot), "Full replay must exactly match the saved decision");
  console.log(JSON.stringify({scope:"full", count:full.marketV2.count, close:full.marketV2.closeCount, retail:full.marketV2.retail, adverse:full.snapshot.decision.adverseCeiling, confidence:full.marketV2.confidence}));
  const centers = [...new Set(capture.comps.map(retrievalCenter).filter((zip): zip is string => !!zip))];
  for (const center of centers) {
    const regional = evaluate(capture.comps.filter(comp => retrievalCenter(comp) === center));
    const close = regional.marketV2.closeCount;
    const adverse = regional.snapshot.decision.adverseCeiling;
    const fullAdverse = full.snapshot.decision.adverseCeiling;
    const comparable = close >= 4 && regional.marketV2.retail !== null && adverse !== null && fullAdverse !== null && !decision.market.manualOverride;
    if (comparable) qualified++;
    console.log(JSON.stringify({scope:"retrieval-center", center, close, confidence:regional.marketV2.confidence, retail:regional.marketV2.retail, adverse, comparable, delta:comparable ? adverse - fullAdverse : null}));
  }
}
assert.ok(qualified > 0, "Need at least four close peers and a comparable conservative ceiling in a confirmed retrieval-center cohort");
console.log(`Saved authority geographic acceptance passed: ${qualified} qualifying retrieval-center cohort(s).`);
