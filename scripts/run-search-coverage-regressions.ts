/** Frozen geography-slice sensitivity audit; not a replay of historic provider calls. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayReview,type ReviewInput} from "../lib/decision-engine/review-snapshot";
import {estimateMarket,withMarketEstimate} from "../lib/decision-engine/market-v2";
import {evaluateV2} from "../lib/decision-engine/v2";
import {reviewSearchCoverage,pricingMarketScope} from "../lib/decision-engine/search-coverage";
assert.deepEqual(reviewSearchCoverage(["29412","29412"],4,8),{searched:1,extraMarketBudget:2,needsCrossCheck:true});
assert.equal(reviewSearchCoverage(["29412","29201","28201"],4,8).needsCrossCheck,false);
assert.equal(reviewSearchCoverage(["29412"],0,8).needsCrossCheck,false);
assert.equal(reviewSearchCoverage(["29412"],2,0).needsCrossCheck,false);
assert.equal(reviewSearchCoverage([],99,8).extraMarketBudget,3);
let cases=0,material=0,highSingle=0;
for(const path of process.argv.slice(2)){
 const {input}=JSON.parse(readFileSync(path,"utf8")) as {input:ReviewInput};
 const full=replayReview(input);
 const grouping=(c:typeof input.market.comps[number])=>c.regionZip||c.region||"unknown";
 const regions=[...new Set(input.market.comps.map(grouping))];
 for(const region of regions){
  const subset={...input.market,comps:input.market.comps.filter(c=>grouping(c)===region)};
  const m=estimateMarket(subset);
  if(m.closeCount<4||m.retail===null)continue;
  assert.match(pricingMarketScope(subset,m).description,/concentrated/);
  const result=evaluateV2(withMarketEstimate(input.decision,m));
  if(result.adverseCeiling===null||full.snapshot.decision.adverseCeiling===null)continue;
  const delta=result.adverseCeiling-full.snapshot.decision.adverseCeiling;
  cases++;if(Math.abs(delta)>=1000)material++;if(m.confidence==="High")highSingle++;
  console.log(JSON.stringify({file:path.split("/").at(-1),region,close:m.closeCount,confidence:m.confidence,regionalRetail:m.retail,fullRetail:full.marketV2.retail,regionalAdverse:result.adverseCeiling,fullAdverse:full.snapshot.decision.adverseCeiling,delta}));
 }
}
assert.ok(cases>0,"Supply frozen snapshots with regional evidence");
console.log({cases,material,highSingle});
