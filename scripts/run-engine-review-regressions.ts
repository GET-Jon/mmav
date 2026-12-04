import assert from "node:assert/strict";
import { buildClarifications } from "../lib/decision-engine/clarifications";
import { readFileSync } from "node:fs";
import { defaultAssumptions } from "../lib/assumptions";
import { calculateCompSummary } from "../lib/comps";
import { estimateMarket } from "../lib/decision-engine/market-v2";
import { createReviewSnapshot, replayReview, type ReviewInput } from "../lib/decision-engine/review-snapshot";
import { calculateValuation } from "../lib/valuation";
import { canonicalDrivetrain, compareDrivetrain } from "../lib/marketcheck/vehicle-identity";
import { evaluateVehicleEquivalence } from "../lib/marketcheck/vehicle-equivalence";
import type { MarketComp } from "../types/comps";

const comp=(id:string, patch:Partial<MarketComp>={}):MarketComp=>({id,included:true,source:"MarketCheck/API",distance:10,year:2021,model:"Honda CR-V",trim:"EX-L",mileage:80000,askingPrice:24000,qualityScore:97,equivalenceTier:"direct",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"AWD",raw:{privatePayload:true},dealerPhone:"omit"},...patch});
const comps=[comp("valid"),comp("conflict",{marketCheckDetails:{drivetrain:"FWD",fuelType:"Gasoline"}}),comp("unknown",{marketCheckDetails:{}}),comp("near",{equivalenceTier:"near"}),comp("not-selected",{included:false,autoIncludeEligible:false}),comp("mileage",{mileage:140000}),comp("duplicate-a",{marketCheckDetails:{vin:"2T2ZZMCA9KC140285",fuelType:"Gasoline",drivetrain:"AWD"}}),comp("duplicate-b",{marketCheckDetails:{vin:"2T2ZZMCA9KC140285",fuelType:"Gasoline",drivetrain:"AWD"}})];
const input:ReviewInput={
 market:{comps,make:"Honda",model:"CR-V",year:2021,mileage:80000,trim:"EX-L",fuel:"Gasoline",drive:"AWD",assumptions:defaultAssumptions},
 legacyMarket:{targetMileage:80000,targetYear:2021,targetFuelType:"Gasoline",targetDrivetrain:"AWD"},
 decision:{valuation:{targetResaleUsed:23000,currentBid:15000,targetProfit:0,totalRiskPoints:0,costs:{auctionFee:700,transport:500,recon:1000,detailAdmin:350,generalRiskReserve:500,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}},market:{count:6,confidence:"Low"},condition:{status:"clear",reviewed:true,materialRisk:false,riskGrade:"Low"}},
 display:{legacyLabel:"Review required",legacyScore:80,marketEvidence:"Low",primaryCount:3,activeAge:30,soldMedian:null},
};
// Reported traction labels must not create false conflicts or upgrade ambiguity.
assert.equal(compareDrivetrain("4WD","AWD"),"compatible");
assert.equal(compareDrivetrain("AWD","4WD"),"compatible");
assert.equal(compareDrivetrain("quattro","all-wheel drive"),"exact");
assert.equal(compareDrivetrain("4x2","FWD"),"partial");
assert.equal(compareDrivetrain("2WD","RWD"),"partial");
assert.equal(compareDrivetrain("2WD","2WD"),"partial");
assert.equal(compareDrivetrain("FWD","RWD"),"conflict");
assert.equal(compareDrivetrain("4WD","FWD"),"conflict");
assert.equal(compareDrivetrain("AWD","2WD"),"conflict");
assert.equal(compareDrivetrain("unknown","FWD"),"unknown");
assert.equal(canonicalDrivetrain("FWD/AWD"),null);
assert.equal(canonicalDrivetrain("FWD/RWD"),null);
const identity={year:2021,make:"Honda",model:"CR-V",trim:"EX-L",fuelType:"Gasoline",drivetrain:"4WD"};
const equivalent=(drive:string,fuel="Gasoline",target=identity)=>evaluateVehicleEquivalence({target,candidate:{...target,drivetrain:drive,fuelType:fuel}});
assert.equal(equivalent("AWD").tier,"direct");
assert.equal(equivalent("FWD").tier,"supporting");
assert.equal(equivalent("AWD","Hybrid").tier,"reject");
const broad={...identity,drivetrain:"2WD"};
assert.equal(equivalent("FWD","Gasoline",broad).tier,"near");
assert.ok(equivalent("FWD","Gasoline",broad).reasons.some(r=>r.includes("specificity incomplete")));
assert.equal(equivalent("RWD","Gasoline",{...identity,drivetrain:"FWD"}).tier,"supporting");
const four=Array.from({length:4},(_,i)=>comp("all-wheel-"+i));
const compatible=replayReview({...input,market:{...input.market,comps:four,drive:"4WD"},legacyMarket:{...input.legacyMarket,targetDrivetrain:"4WD"}});
assert.equal(compatible.legacySummary.primaryCompCount,4);
assert.equal(compatible.marketV2.closeCount,4);
const partial=replayReview({...input,market:{...input.market,comps:four.map(c=>({...c,marketCheckDetails:{...c.marketCheckDetails,drivetrain:"FWD"}})),drive:"2WD"},legacyMarket:{...input.legacyMarket,targetDrivetrain:"2WD"}});
assert.equal(partial.marketV2.closeCount,0);
assert.equal(partial.marketV2.count,4);
assert.ok(partial.primaryTrace.every(t=>t.unverified));
assert.ok(partial.marketTrace.every(t=>t.reasons.includes("configuration_unverified")));

// Clarification is advisory; questions require supported decision impact.
const variants=[...Array.from({length:4},(_,i)=>comp("xl-"+i,{trim:"XL",askingPrice:22000,equivalenceTier:"near"})),
  ...Array.from({length:4},(_,i)=>comp("lariat-"+i,{trim:"Lariat",askingPrice:33000,equivalenceTier:"near"}))];
const generic={...input.market,trim:"F-Series",comps:variants};
const before=JSON.stringify(generic);
const questions=buildClarifications(generic,estimateMarket(generic),input.decision);
const trimQuestion=questions.find(q=>q.id==="trim");
assert.ok(trimQuestion&&trimQuestion.materiality!>=1000);
assert.ok(trimQuestion.options.some(o=>o.value==="unknown"));
assert.ok(trimQuestion.options.some(o=>o.value==="other"));
assert.equal(JSON.stringify(generic),before);
const confirmed={...generic,trim:"XL"};
assert.ok(!buildClarifications(confirmed,estimateMarket(confirmed),input.decision).some(q=>q.id==="trim"));
const similar={...generic,comps:variants.map(c=>({...c,askingPrice:22000}))};
assert.ok(!buildClarifications(similar,estimateMarket(similar),input.decision).some(q=>q.id==="trim"));
const single={...generic,comps:variants.slice(0,4)};
assert.ok(!buildClarifications(single,estimateMarket(single),input.decision).some(q=>q.id==="trim"));
assert.ok(!buildClarifications(generic,estimateMarket(generic),{...input.decision,market:{...input.decision.market,manualOverride:true}}).some(q=>q.id==="trim"));
assert.equal(buildClarifications(generic,estimateMarket(generic),{...input.decision,searching:true}).length,0);
assert.equal(buildClarifications(generic,estimateMarket(generic),{...input.decision,valuation:{...input.decision.valuation,hasAvoidFlag:true}}).length,0);
assert.equal(buildClarifications(generic,estimateMarket(generic),input.decision,{reportedFuel:"Hybrid"})[0].id,"fuel");
assert.ok(!buildClarifications(generic,estimateMarket(generic),input.decision,{reportedFuel:"Gas"}).some(q=>q.id==="fuel"));
assert.ok(questions.length<=2);
const lowCost={...input.decision,valuation:{...input.decision.valuation,currentBid:10000},condition:{...input.decision.condition,status:"unknown" as const,reviewed:false}};
const unknownCondition=buildClarifications(input.market,estimateMarket(input.market),lowCost).find(q=>q.id==="condition");
assert.ok(unknownCondition&&unknownCondition.options.some(o=>o.value==="unknown"));
assert.ok(!buildClarifications(input.market,estimateMarket(input.market),{...lowCost,valuation:{...lowCost.valuation,currentBid:99999}}).some(q=>q.id==="condition"));

const original=JSON.stringify(input);
const output=replayReview(input);
assert.deepEqual(output.legacySummary,calculateCompSummary({...input.legacyMarket,comps,assumptions:defaultAssumptions}));
assert.deepEqual(output.marketV2,estimateMarket(input.market));
assert.equal(output.primaryTrace.length,comps.length);
assert.ok(output.primaryTrace.find(r=>r.id==="conflict")?.reasons.includes("drive_conflict"));
assert.ok(output.primaryTrace.find(r=>r.id==="unknown")?.unverified);
assert.ok(output.primaryTrace.find(r=>r.id==="not-selected")?.reasons.includes("not_selected"));
assert.ok(output.marketTrace.find(r=>r.id==="conflict")?.reasons.includes("drive_conflict"));
assert.ok(output.marketTrace.find(r=>r.id==="unknown")?.reasons.includes("configuration_unverified"));
assert.ok(output.marketTrace.some(r=>r.id==="duplicate-b"&&r.stage==="duplicate_removed"));
const snapshot=createReviewSnapshot(input,calculateValuation(input.decision.valuation,defaultAssumptions));
const serialized=JSON.stringify(snapshot);
assert.ok(!serialized.includes("privatePayload")&&!serialized.includes("dealerPhone"));
assert.deepEqual(JSON.parse(JSON.stringify(replayReview(JSON.parse(serialized).input))),JSON.parse(serialized).output);
assert.equal(JSON.stringify(input),original);
console.log("Engine review replay and qualification diagnostics passed.");
// Pass one or more saved snapshot paths to replay real-world cases offline.
for(const file of process.argv.slice(2)){
 const snapshot=JSON.parse(readFileSync(file,"utf8"));
 assert.equal(snapshot.schema,"lot-logic-engine-review/v1");
 const replay=JSON.parse(JSON.stringify(replayReview(snapshot.input)));
 const changes=JSON.stringify(replay)!==JSON.stringify(snapshot.output);
 console.log(JSON.stringify({file,changedFromCapture:changes,legacyRetail:replay.legacySummary.fastSaleTarget,v2Retail:replay.marketV2.retail,legacyPrimary:replay.legacySummary.primaryCompCount,v2Close:replay.marketV2.closeCount,v2Confidence:replay.marketV2.confidence,broadVariability:replay.marketV2.diagnostics?.variability,v2Range:[replay.marketV2.low,replay.marketV2.high],v2AdverseCeiling:replay.comparison.result.adverseCeiling,legacyVerdict:snapshot.input.display.legacyLabel,v2Verdict:replay.comparison.result.verdict,clarifications:replay.clarifications.map((q:{id:string;materiality:number|null})=>({id:q.id,materiality:q.materiality}))}));
}

import {redactExportCredentials} from "../lib/export-redaction";
const credentialTest=redactExportCredentials({imageUrl:"https://example.test/image?api_key=FAKE_SECRET&size=100",nested:{token:"value",apiKey:"FAKE_SECRET"},list:["https://example.test/?access_token=FAKE_SECRET"]});
assert.ok(!JSON.stringify(credentialTest).includes("FAKE_SECRET"));
assert.ok(JSON.stringify(credentialTest).includes("size=100"));
console.log("Export credential redaction passed.");
