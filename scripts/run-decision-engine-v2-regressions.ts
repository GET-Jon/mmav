import assert from "node:assert/strict";
import { compareEconomics } from "../lib/decision-engine/comparison";
import type { ValuationOutput } from "../types/evaluation";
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
assert.match(unknown.verdict,/Worth investigating/);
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
assert.match(run({valuation:{...base.valuation,currentBid:27000}}).verdict,/Above buy target/);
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

// User-reported Lexus RX test: reconstructed cost breakdown (actual breakdown unknown).
// The comparison must preserve the 100/100 baseline despite provisional pricing.
const lexusInput:EngineInput={
  ...base,
  valuation:{...base.valuation,targetResaleUsed:28000,currentBid:15000,costs:{auctionFee:700,transport:500,recon:0,detailAdmin:300,generalRiskReserve:300,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}},
  market:{count:6,confidence:"Low",provisional:true},
  dealerFit:39,
};
const lexusLegacy:ValuationOutput={totalCostAdders:1800,allInCost:16800,expectedGrossProfit:11200,desiredProfitTarget:4700,maxSmartBid:21500,safeBid:21500,stretchBid:21500,riskGrade:"Low",decision:"Strong Buy"};
const lexusComparison=compareEconomics(lexusInput,lexusLegacy,100);
assert.equal(lexusComparison.comparableScore,100);
assert.equal(lexusComparison.allIn,16800);
assert.equal(lexusComparison.profit,11200);
assert.equal(lexusComparison.result.confidence,"Low");
assert.match(lexusComparison.result.verdict,/verify market/);
assert.equal(compareEconomics({...lexusInput,minimumProfit:10000},lexusLegacy,100).comparableScore,100);
assert.ok(compareEconomics({...lexusInput,minimumProfit:10000},lexusLegacy,100).policyScore!<100);
assert.equal(compareEconomics({...lexusInput,market:{count:0,confidence:"None"}},lexusLegacy,null).comparableScore,null);
assert.equal(compareEconomics({...lexusInput,searching:true},lexusLegacy,null).comparableScore,null);
assert.equal(compareEconomics({...lexusInput,valuation:{...lexusInput.valuation,currentBid:0}},lexusLegacy,null).comparableScore,null);
console.log("Apples-to-apples comparison regression suite passed (Lexus and missing-input cases).");

// Score is a policy-based measure of economic resilience, not a confidence
// percentage. Raw expected economics and dealer fit remain unchanged.
const uncertainDeal:EngineInput={...base,valuation:{...base.valuation,currentBid:8000,targetResaleUsed:14100,costs:{auctionFee:800,transport:500,recon:0,detailAdmin:500,generalRiskReserve:0,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}},market:{count:20,closeCount:0,confidence:"Low",low:12000,median:14100,high:23600}};
const uncertain=compareEconomics(uncertainDeal,lexusLegacy,100);
assert.equal(uncertain.policyScore,100);
assert.ok(uncertain.supportedScore!<uncertain.policyScore!);
assert.equal(uncertain.supportedScore,uncertain.downsideScore);
assert.equal(compareEconomics({...uncertainDeal,dealerFit:10},lexusLegacy,100).supportedScore,uncertain.supportedScore);
const strong=compareEconomics({...uncertainDeal,market:{...uncertainDeal.market,count:10,closeCount:10,confidence:"High"}},lexusLegacy,100);
assert.equal(strong.supportedScore,strong.policyScore);
const moderatelySupported=compareEconomics({...uncertainDeal,market:{...uncertainDeal.market,count:10,closeCount:5,confidence:"Medium"}},lexusLegacy,100);
assert.ok(moderatelySupported.supportedScore!>=moderatelySupported.downsideScore!&&moderatelySupported.supportedScore!<=moderatelySupported.policyScore!);
console.log("Evidence-aware economics score and independent raw projection safeguards passed.");
