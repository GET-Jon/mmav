import assert from "node:assert/strict";
import { verdictEvidenceScope, shouldRecoverVerdictEvidence, readDraftContinuation } from "../lib/evaluation-draft";

const base = {
  evaluationUsageId: "evaluation-a",
  vin: "4T1B61HK0KU000001",
  targetMileage: 117000,
  decodedVehicle: { vin: "4T1B61HK0KU000001", year: "2019", make: "Toyota", model: "Camry", trim: "XSE", driveType: "2wd", fuelType: "gasoline", engineCylinders: "4", bodyClass: "Sedan" },
};
const scope = verdictEvidenceScope(base);
assert.ok(scope);
const changedBid = { ...base, evaluation: { currentBid: 10500 } };
assert.equal(verdictEvidenceScope(changedBid), scope);
assert.ok(shouldRecoverVerdictEvidence(scope, verdictEvidenceScope(changedBid), 0, "verdict", false));
assert.ok(!shouldRecoverVerdictEvidence(scope, scope, 50, "verdict", false));
assert.ok(!shouldRecoverVerdictEvidence(scope, scope, 0, "market", false));
assert.ok(!shouldRecoverVerdictEvidence(scope, scope, 0, "verdict", true));
assert.ok(!shouldRecoverVerdictEvidence(null, null, 0, "verdict", false));
for (const changed of [
  { ...base, evaluationUsageId: "evaluation-b" },
  { ...base, targetMileage: 90000 },
  { ...base, vin: "4T1B61HK0KU000002", decodedVehicle: { ...base.decodedVehicle, vin: "4T1B61HK0KU000002" } },
  { ...base, decodedVehicle: { ...base.decodedVehicle, trim: "LE" } },
  { ...base, decodedVehicle: { ...base.decodedVehicle, driveType: "AWD" } },
  { ...base, decodedVehicle: null },
]) {
  assert.ok(!shouldRecoverVerdictEvidence(scope, verdictEvidenceScope(changed), 0, "verdict", false));
}
console.log("Verdict evidence checkpoint scope and recovery regressions passed.");

const pickup = { ...base, decodedVehicle: { ...base.decodedVehicle,
  dealerConfirmedConfiguration: { cab: "Regular", bed: "6 ft", trim: "SR" },
} };
const pickupScope = verdictEvidenceScope(pickup);
for (const configuration of [
  { cab: "Double", bed: "6 ft", trim: "SR" },
  { cab: "Regular", bed: "5 ft", trim: "SR" },
  { cab: "Regular", bed: "6 ft", trim: "SR5" },
]) {
  assert.ok(!shouldRecoverVerdictEvidence(pickupScope, verdictEvidenceScope({
    ...pickup, decodedVehicle: { ...pickup.decodedVehicle, dealerConfirmedConfiguration: configuration },
  }), 0, "verdict", false));
}
assert.ok(!shouldRecoverVerdictEvidence(pickupScope, verdictEvidenceScope(base), 0, "verdict", false));
const pickupCostEdit = {...pickup, evaluation: {currentBid: 12345}};
assert.ok(shouldRecoverVerdictEvidence(pickupScope, verdictEvidenceScope(pickupCostEdit), 0, "verdict", false));

const continuation = {
  savedEvaluationId: "00000000-0000-4000-8000-000000000001",
  shadowClarification: {scope: "configured-pickup", values: {cab: "regular", bed: "long"}},
  manuallyEditedCosts: true,
};
assert.deepEqual(readDraftContinuation(JSON.parse(JSON.stringify(continuation))), continuation);
assert.deepEqual(readDraftContinuation({}), {savedEvaluationId: null, shadowClarification: {scope: "", values: {}}, manuallyEditedCosts: false});
assert.deepEqual(readDraftContinuation({savedEvaluationId: "invalid", shadowClarification: {scope: "a", values: {cab: "regular", invalid: 1}}}), {
  savedEvaluationId: null, shadowClarification: {scope: "a", values: {cab: "regular"}}, manuallyEditedCosts: false,
});
console.log("Confirmed configuration checkpoint and draft continuation round trips passed.");
