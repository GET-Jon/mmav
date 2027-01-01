import assert from "node:assert/strict";
import { defaultAssumptions } from "../lib/assumptions";
import { evaluatorReady, readEvaluationAssumptions } from "../lib/evaluation/assumptions-readiness";

for (const draftReady of [false, true]) {
  for (const state of ["loading", "error", "ready"] as const) {
    assert.equal(evaluatorReady(draftReady, state), draftReady && state === "ready");
  }
}
const snapshot = { ...defaultAssumptions, bidSettings: { ...defaultAssumptions.bidSettings, minimumTargetProfit: 7250 }, regionalMarkets: [] };
assert.deepEqual(readEvaluationAssumptions(JSON.parse(JSON.stringify(snapshot))), snapshot);
assert.equal(readEvaluationAssumptions(undefined), null);
assert.equal(readEvaluationAssumptions({}), null);
assert.equal(readEvaluationAssumptions({ ...snapshot, regionalMarkets: null }), null);
assert.equal(readEvaluationAssumptions({ ...snapshot, bidSettings: {} }), null);
console.log("Dealer assumptions readiness: pending/failure hides evaluator, retry permits it, saved snapshot retained, incomplete data rejected.");
