import assert from "node:assert/strict";
import { evaluateV2, type EngineInput } from "../lib/decision-engine/v2";
const base: EngineInput = {
  valuation:{currentBid:15000,targetResaleUsed:30000,targetProfit:0,totalRiskPoints:0,costs:{auctionFee:700,transport:500,recon:1000,detailAdmin:350,generalRiskReserve:500,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}},
  market:{count:10,confidence:"High",low:29000,median:30000,high:31000},
  condition:{status:"clear",reviewed:true,materialRisk:false,riskGrade:"Low"},
  dealerFit:80,minimumProfit:3000,
};
const run=(patch:Partial<EngineInput>={})=>evaluateV2({...base,...patch});
const normal=run();
assert.equal(normal.verdict,"Worth pursuing");
assert.equal(normal.opportunity,"Resilient");
assert.equal(normal.conditional,false);
const unknown=run({condition:{...base.condition,status:"unknown",reviewed:false}});
assert.equal(unknown.opportunity,"Resilient");
assert.equal(unknown.conditional,true);
assert.match(unknown.verdict,/Promising/);
assert.ok(unknown.adverseCeiling!<normal.adverseCeiling!);
const weak=run({market:{...base.market,count:2,confidence:"Low"}});
assert.equal(weak.confidence,"Low");
assert.match(weak.verdict,/verify market/);
assert.equal(run({market:{count:0,confidence:"None"}}).expectedCeiling,null);
assert.equal(run({market:{count:0,confidence:"None",manualOverride:true}}).conditional,true);
assert.equal(run({market:{...base.market,provisional:true}}).confidence,"Low");
assert.equal(run({valuation:{...base.valuation,currentBid:0}}).scenarios[0].profit,null);
assert.equal(run({valuation:{...base.valuation,currentBid:-1}}).expectedCeiling,null);
assert.equal(run({valuation:{...base.valuation,currentBid:NaN}}).expectedCeiling,null);
assert.match(run({condition:{...base.condition,riskGrade:"High"}}).verdict,/Review material risk/);
assert.match(run({valuation:{...base.valuation,hasAvoidFlag:true},market:{count:0,confidence:"None"}}).verdict,/Pass/);
assert.match(run({valuation:{...base.valuation,currentBid:1000,targetResaleUsed:5000}}).verdict,/viable bid/);
assert.match(run({valuation:{...base.valuation,currentBid:27000}}).verdict,/Above target/);
assert.equal(run({valuation:{...base.valuation,currentBid:20000}}).expectedCeiling,normal.expectedCeiling);
assert.ok(run({minimumProfit:8000}).expectedCeiling!<normal.expectedCeiling!);
assert.equal(run({dealerFit:30}).conditional,true);
assert.equal(run({searching:true}).scenarios.length,0);
assert.ok(run({condition:{...base.condition,highCost:7000}}).adverseCeiling!<normal.adverseCeiling!);
for(let resale=5000;resale<50000;resale+=37){
  const result=run({valuation:{...base.valuation,targetResaleUsed:resale,targetProfit:2549}});
  for(const s of result.scenarios){
    assert.ok(s.requiredProfit>=3000);
    if(s.maxBuy!==null)assert.ok(s.resale-s.additionalCosts-s.maxBuy>=s.requiredProfit);
  }
}
console.log("Decision engine v2 regression suite passed (20 scenarios + 1,217 resale stress iterations).");
