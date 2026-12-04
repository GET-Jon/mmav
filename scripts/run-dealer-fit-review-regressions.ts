import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayReview,type ReviewInput} from "../lib/decision-engine/review-snapshot";
import {readSavedReview} from "../lib/decision-engine/acquisition-review";
let count=0,corrected=0;
for(const file of process.argv.slice(2)){
 const {input}=JSON.parse(readFileSync(file,"utf8")) as {input:ReviewInput};
 const old=replayReview(input);
 const dealerFitVehicle={year:input.market.year,make:input.market.make,model:input.market.model,trim:input.market.trim,driveType:input.market.drive,fuelType:input.market.fuel,mileage:input.market.mileage};
 const revised=replayReview({...input,decision:{...input.decision,dealerFitVehicle}});
 assert.ok(revised.dealerFit);
 assert.equal(revised.v2Input.dealerFit,revised.dealerFit.score);
 assert.deepEqual(revised.comparison.result.scenarios,old.comparison.result.scenarios,"Fit must not alter purchase arithmetic");
 assert.equal(revised.marketV2.retail,old.marketV2.retail);
 assert.equal(revised.snapshot.profit,old.snapshot.profit);
 assert.deepEqual(readSavedReview(JSON.parse(JSON.stringify(revised.snapshot))),revised.snapshot);
 if(!input.decision.market.manualOverride&&["High","Medium"].includes(revised.marketV2.confidence)){
  assert.ok(!revised.dealerFit.matchedRules.includes("low-comp-confidence"));
  assert.ok(!revised.dealerFit.cautions.some(c=>c.includes("stronger same-generation")));
  if(input.decision.market.confidence==="Low")corrected++;
 }
 if(revised.marketV2.closeCount>=4)assert.ok(!revised.dealerFit.cautions.some(c=>c.includes("stronger same-generation")));
 const otherLegacy=replayReview({...input,decision:{...input.decision,dealerFit:99,dealerFitVehicle}});
 assert.deepEqual(otherLegacy.snapshot,revised.snapshot,"Legacy score must not leak into new fit result");
 console.log(file.split("/").at(-1),input.decision.dealerFit,"→",revised.dealerFit.score,revised.dealerFit.label,revised.snapshot.decision.verdict);
 count++;
}
assert.ok(count>0);assert.ok(corrected>0,"At least one mixed legacy/2.0 confidence case required");
console.log({count,corrected});
