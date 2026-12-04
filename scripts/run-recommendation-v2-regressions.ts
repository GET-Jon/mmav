/** Systematic decision audit against frozen market evidence; not completed-sale validation. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateV2, type EngineInput } from "../lib/decision-engine/v2";
import { replayReview, type ReviewInput } from "../lib/decision-engine/review-snapshot";

const opportunityRank=["Economically unattractive","Speculative upside","Promising / sensitive","Resilient"];
const ceiling=(n:number|null)=>n??0;
let tested=0;
for(const file of process.argv.slice(2)){
  const snapshot=JSON.parse(readFileSync(file,"utf8")) as {input:ReviewInput};
  const input=replayReview(snapshot.input).v2Input;
  const baseline=evaluateV2(input);
  const label=file.split("/").at(-1);
  if(!baseline.scenarios.length)continue;
  const v=input.valuation;
  const withBid=(currentBid:number):EngineInput=>({...input,valuation:{...v,currentBid}});
  let prevRank=Infinity;
  const boundaries=baseline.scenarios.flatMap(s=>s.maxBuy===null?[]:[s.maxBuy-1,s.maxBuy,s.maxBuy+1,s.maxBuy+99]);
  const bids=[...new Set([1,100,...boundaries,v.currentBid,Math.ceil(v.targetResaleUsed)])].filter(b=>b>0).sort((a,b)=>a-b);
  for(const bid of bids){
    const r=evaluateV2(withBid(bid));
    const rank=opportunityRank.indexOf(r.opportunity);
    assert.ok(rank>=0&&rank<=prevRank,label+" bid monotonicity");prevRank=rank;
    assert.equal(r.expectedCeiling,baseline.expectedCeiling,label+" ceiling independent of current bid");
    const meets=(s:typeof r.scenarios[number])=>s.maxBuy!==null&&bid<=s.maxBuy;
    const [f,e,a]=r.scenarios;
    assert.equal(r.opportunity,meets(a)?"Resilient":meets(e)?"Promising / sensitive":meets(f)?"Speculative upside":"Economically unattractive",label+" ceiling/opportunity alignment");
    if(meets(e)&&!meets(a)&&!v.hasAvoidFlag&&input.condition.riskGrade!=="High/Avoid"){
      assert.ok(r.nextActions.some(x=>/downside/i.test(x)),label+" downside action must survive other uncertainty");
      if(a.maxBuy!==null)assert.ok(r.nextActions.some(x=>x.includes(a.maxBuy!.toLocaleString("en-US"))),label+" guidance should name conservative ceiling");
    }
    if(!r.conditional)assert.ok(meets(a),label+" unconditional pursuit must meet adverse limit");
    tested++;
  }
  for(const increment of [500,2000,5000]){
    const cost=evaluateV2({...input,valuation:{...v,costs:{...v.costs,recon:v.costs.recon+increment}}});
    const profit=evaluateV2({...input,valuation:{...v,targetProfit:Math.max(v.targetProfit,baseline.scenarios[1].requiredProfit)+increment}});
    for(const r of [cost,profit]){
      assert.ok(ceiling(r.expectedCeiling)<=ceiling(baseline.expectedCeiling),label+" cost/profit monotonicity");
      assert.ok(ceiling(r.adverseCeiling)<=ceiling(baseline.adverseCeiling),label+" adverse monotonicity");
      tested++;
    }
  }
  const missing=evaluateV2({...input,condition:{...input.condition,status:"unknown",reviewed:false}});
  assert.ok(missing.conditional&&ceiling(missing.adverseCeiling)<=ceiling(baseline.adverseCeiling));
  const weak=evaluateV2({...input,market:{...input.market,confidence:"Low",provisional:true}});
  assert.ok(weak.conditional&&ceiling(weak.adverseCeiling)<=ceiling(baseline.adverseCeiling));
  const avoid=evaluateV2({...input,valuation:{...v,hasAvoidFlag:true}});
  assert.equal(avoid.verdict,"Pass — unacceptable risk");
  assert.ok(avoid.nextActions.every(a=>!/improve comparable|negotiate/i.test(a)),label+" avoid must not suggest pursuing");
  const noMarket=evaluateV2({...input,market:{count:0,confidence:"None"}});
  assert.equal(noMarket.expectedCeiling,null);
  tested+=4;
  console.log(label,baseline.verdict,"→",baseline.opportunity);
}
assert.ok(tested>0,"Supply frozen benchmark snapshot paths");
console.log("Recommendation benchmark audit passed:",tested,"scenario variations");
