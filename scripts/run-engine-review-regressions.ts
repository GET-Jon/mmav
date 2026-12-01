import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { defaultAssumptions } from "../lib/assumptions";
import { calculateCompSummary } from "../lib/comps";
import { estimateMarket } from "../lib/decision-engine/market-v2";
import { createReviewSnapshot, replayReview, type ReviewInput } from "../lib/decision-engine/review-snapshot";
import { calculateValuation } from "../lib/valuation";
import type { MarketComp } from "../types/comps";

const comp=(id:string, patch:Partial<MarketComp>={}):MarketComp=>({id,included:true,source:"MarketCheck/API",distance:10,year:2021,model:"Honda CR-V",trim:"EX-L",mileage:80000,askingPrice:24000,qualityScore:97,equivalenceTier:"direct",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"AWD",raw:{privatePayload:true},dealerPhone:"omit"},...patch});
const comps=[comp("valid"),comp("conflict",{marketCheckDetails:{drivetrain:"FWD",fuelType:"Gasoline"}}),comp("unknown",{marketCheckDetails:{}}),comp("near",{equivalenceTier:"near"}),comp("not-selected",{included:false,autoIncludeEligible:false}),comp("mileage",{mileage:140000}),comp("duplicate-a",{marketCheckDetails:{vin:"2T2ZZMCA9KC140285",fuelType:"Gasoline",drivetrain:"AWD"}}),comp("duplicate-b",{marketCheckDetails:{vin:"2T2ZZMCA9KC140285",fuelType:"Gasoline",drivetrain:"AWD"}})];
const input:ReviewInput={
 market:{comps,make:"Honda",model:"CR-V",year:2021,mileage:80000,trim:"EX-L",fuel:"Gasoline",drive:"AWD",assumptions:defaultAssumptions},
 legacyMarket:{targetMileage:80000,targetYear:2021,targetFuelType:"Gasoline",targetDrivetrain:"AWD"},
 decision:{valuation:{targetResaleUsed:23000,currentBid:15000,targetProfit:0,totalRiskPoints:0,costs:{auctionFee:700,transport:500,recon:1000,detailAdmin:350,generalRiskReserve:500,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}},market:{count:6,confidence:"Low"},condition:{status:"clear",reviewed:true,materialRisk:false,riskGrade:"Low"}},
 display:{legacyLabel:"Review required",legacyScore:80,marketEvidence:"Low",primaryCount:3,activeAge:30,soldMedian:null},
};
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
 console.log(JSON.stringify({file,changedFromCapture:changes,legacyRetail:replay.legacySummary.fastSaleTarget,v2Retail:replay.marketV2.retail,legacyPrimary:replay.legacySummary.primaryCompCount,v2Close:replay.marketV2.closeCount,legacyVerdict:snapshot.input.display.legacyLabel,v2Verdict:replay.comparison.result.verdict}));
}
