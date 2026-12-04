import assert from "node:assert/strict";
import { verdictEvidenceScope, shouldRecoverVerdictEvidence } from "../lib/evaluation-draft";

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
