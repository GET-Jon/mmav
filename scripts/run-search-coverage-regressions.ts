/** Frozen geographic sensitivity audit; not a replay of historic provider calls.
 * Keep retrieval-center sensitivity and seller-location sensitivity separate. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayReview,type ReviewInput} from "../lib/decision-engine/review-snapshot";
import {reviewSearchCoverage,pricingMarketScope} from "../lib/decision-engine/search-coverage";
import {reportedSellerCity,reportedSellerState,retrievalCenter} from "../lib/decision-engine/seller-geography";
assert.deepEqual(reviewSearchCoverage(["29412","29412"],4,8),{searched:1,extraMarketBudget:2,needsCrossCheck:true});
assert.equal(reviewSearchCoverage(["29412","29201","28201"],4,8).needsCrossCheck,false);
assert.equal(reviewSearchCoverage(["29412"],0,8).needsCrossCheck,false);
assert.equal(reviewSearchCoverage(["29412"],2,0).needsCrossCheck,false);
assert.equal(reviewSearchCoverage([],99,8).extraMarketBudget,3);
const groups={retrievalCenter,sellerCity:reportedSellerCity,sellerState:reportedSellerState};
const stats=()=>({slices:0,maxClose:0,qualified:0,comparable:0,material:0,highSingle:0});
const totals={retrievalCenter:stats(),sellerCity:stats(),sellerState:stats()};
for(const path of process.argv.slice(2)){
 const {input}=JSON.parse(readFileSync(path,"utf8")) as {input:ReviewInput};
 const full=replayReview(input);
 for(const name of Object.keys(groups) as (keyof typeof groups)[]){
  const grouping=groups[name],s=totals[name];
  const regions=[...new Set(input.market.comps.map(grouping).filter((v):v is string=>!!v))];
  for(const region of regions){
   const market={...input.market,comps:input.market.comps.filter(c=>grouping(c)===region)};
   const regional=replayReview({...input,market});
   const m=regional.marketV2;
   s.slices++;s.maxClose=Math.max(s.maxClose,m.closeCount);
   if(m.closeCount<4||m.retail===null)continue;
   s.qualified++;
   if(name==="sellerCity") assert.equal(pricingMarketScope(market,m).closeMarketCount,1);
   if(name==="sellerState") assert.equal(pricingMarketScope(market,m).reportedStateCount,1);
   // Both paths use the same acquisition/clarification/profile pipeline;
   // a manual override or missing bid ceiling is not a pricing comparison.
   const comparable=!input.decision.market.manualOverride&&regional.snapshot.decision.adverseCeiling!==null&&full.snapshot.decision.adverseCeiling!==null;
   const delta=comparable?regional.snapshot.decision.adverseCeiling!-full.snapshot.decision.adverseCeiling!:null;
   if(delta!==null){s.comparable++;if(Math.abs(delta)>=1000)s.material++;if(m.confidence==="High")s.highSingle++;}
   console.log(JSON.stringify({file:path.split("/").at(-1),cohort:name,region,close:m.closeCount,confidence:m.confidence,regionalRetail:m.retail,fullRetail:full.marketV2.retail,regionalAdverse:regional.snapshot.decision.adverseCeiling,fullAdverse:full.snapshot.decision.adverseCeiling,delta}));
  }
 }
}
console.log(JSON.stringify(totals));
assert.ok(totals.retrievalCenter.comparable>0,"Insufficient frozen regional retrieval evidence: need at least four close peers and a comparable bid ceiling in one confirmed search-center cohort. Seller-state or seller-city results do not substitute.");
