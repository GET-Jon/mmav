import assert from "node:assert/strict";
import {canonicalVehicleVariant} from "../lib/marketcheck/vehicle-identity";
assert.equal(canonicalVehicleVariant({year:2014,make:"BMW",model:"428i",trim:"3-Series"}),"428i");
assert.equal(canonicalVehicleVariant({year:2015,make:"BMW",model:"335i GT",trim:"3-Series"}),"335i gt");
assert.equal(canonicalVehicleVariant({year:2019,make:"Toyota",model:"Camry",trim:"XSE"}),"xse");
import {readFileSync} from "node:fs";
import {replayReview,type ReviewInput} from "../lib/decision-engine/review-snapshot";
import {readSavedReview} from "../lib/decision-engine/acquisition-review";
import {calculateProfileFit} from "../lib/dealer-fit/calculate-profile-fit";
const camry={year:2019,make:"Toyota",model:"Camry",bodyClass:"Sedan",mileage:117000};
assert.equal(calculateProfileFit(camry,null).score,null);
assert.equal(calculateProfileFit(camry,{preferredMakes:["Toyota"],maxMileage:150000}).score,100);
assert.equal(calculateProfileFit(camry,{preferredMakes:["BMW"],maxMileage:90000}).score,0);
assert.equal(calculateProfileFit({}, {preferredMakes:["Toyota"]}).score,null);
assert.equal(calculateProfileFit(camry,{preferredMakes:["Toyota"],maxYear:2020}).score,100);
assert.equal(calculateProfileFit({make:"BMW",year:2013},{preferredMakes:["BMW"],excludedMakes:["Nissan"],minYear:2015}).score,89);
assert.equal(calculateProfileFit({make:"BMW",year:2013},{preferredMakes:["BMW"],minYear:2015}).score,83);
let count=0;
for(const file of process.argv.slice(2)){
 const {input}=JSON.parse(readFileSync(file,"utf8")) as {input:ReviewInput};
 const vehicle={year:input.market.year,make:input.market.make,model:input.market.model,trim:input.market.trim,driveType:input.market.drive,fuelType:input.market.fuel,mileage:input.market.mileage};
 const make = vehicle.make;
 assert.ok(typeof make === "string" && make.trim(), "Benchmark must identify the manufacturer");
 const run=(p:ReviewInput["decision"]["purchasingProfile"],legacyFit=99)=>replayReview({...input,decision:{...input.decision,dealerFitVehicle:vehicle,purchasingProfile:p,dealerFit:legacyFit}});
 const unconfigured=run(null), favorable=run({preferredMakes:[make]}), unfavorable=run({excludedMakes:[make]});
 assert.equal(unconfigured.dealerFit?.score,null);
 assert.equal(unconfigured.v2Input.dealerFit,undefined);
 assert.equal(favorable.dealerFit?.score,100);
 assert.equal(unfavorable.dealerFit?.score,0);
 assert.deepEqual(run(null,1).snapshot,unconfigured.snapshot);
 for(const result of [unconfigured,favorable,unfavorable]){
  assert.deepEqual(result.comparison.result.scenarios,unconfigured.comparison.result.scenarios);
  assert.equal(result.marketV2.retail,unconfigured.marketV2.retail);
  assert.equal(result.snapshot.profit,unconfigured.snapshot.profit);
  assert.deepEqual(result.snapshot.economics,unconfigured.snapshot.economics);
  assert.deepEqual(readSavedReview(JSON.parse(JSON.stringify(result.snapshot))),result.snapshot);
 }
 const noComps=replayReview({...input,market:{...input.market,comps:[]},decision:{...input.decision,dealerFitVehicle:vehicle,purchasingProfile:{preferredMakes:[make]}}});
 assert.deepEqual(noComps.dealerFit,favorable.dealerFit);
 console.log(file.split("/").at(-1),unconfigured.dealerFit?.label,favorable.dealerFit?.score,unfavorable.dealerFit?.score);
 count++;
}
console.log({profileUnitChecks:7,benchmarkFiles:count});
