/** Shadow-only clarification recommendations. No inferred answers or evaluator mutation. */
import type { MarketInput, MarketEstimate } from "./market-v2";
import { withMarketEstimate } from "./market-v2";
import { evaluateV2, type EngineInput, type DecisionResult } from "./v2";
import { genericTrim, observedTrimCohorts } from "./observed-trim-cohorts";
import { canonicalFuelType } from "../marketcheck/vehicle-identity";

export type ClarificationOption = { value:string; label:string; count?:number; retail?:number; ceiling?:number|null; adverseCeiling?:number|null; guidance:string };
export type Clarification = { id:"trim"|"fuel"|"condition"; question:string; why:string; basis:"observed-cohorts"|"reported-conflict"|"policy-stress"; materiality:number|null; options:ClarificationOption[] };
export type ClarificationContext = { reportedFuel?:string|null };
const money=(n:number)=>"$"+Math.round(n).toLocaleString("en-US");
const knownFuel=(v:unknown)=>["gasoline","diesel","hybrid","plug-in hybrid","electric"].includes(canonicalFuelType(v));
const unknownOption:ClarificationOption={value:"unknown",label:"I don’t know",guidance:"Continue with the existing qualified estimate; this uncertainty remains unresolved."};
function atBid(result:DecisionResult,bid:number){return result.expectedCeiling!==null&&bid>0&&bid<=result.expectedCeiling;}
export function buildClarifications(market:MarketInput,estimate:MarketEstimate,decision:EngineInput,context:ClarificationContext={}):Clarification[]{
  if(decision.searching||decision.valuation.hasAvoidFlag||decision.condition.riskGrade==="High/Avoid")return [];
  const out:Clarification[]=[];
  const baseline=withMarketEstimate(decision,estimate);
  const result=evaluateV2(baseline);
  const bid=decision.valuation.currentBid;
  // Policy threshold, not a statistical estimate: material shifts to bid ceiling, or crossing the entered price.
  const threshold=Math.max(1000,(estimate.retail??decision.valuation.targetResaleUsed??0)*.05);
  const targetFuel=canonicalFuelType(market.fuel), reportedFuel=canonicalFuelType(context.reportedFuel);
  if(knownFuel(targetFuel)&&knownFuel(reportedFuel)&&targetFuel!==reportedFuel){
    out.push({id:"fuel",question:"Which fuel type is correct?",why:"Two reported fuel types disagree. Pricing one powertrain with another can materially misstate retail value.",basis:"reported-conflict",materiality:null,
      options:[targetFuel,reportedFuel].map(value=>({value,label:value,guidance:"Confirm against the vehicle or documentation, then correct Vehicle details and rerun market search. No estimated fuel premium is assumed."})).concat(unknownOption)});
  }
  // A trim-specific observed cohort is a directional what-if, not a causal trim premium.
  // Keep the existing identity and exclusion gates; use only unique accepted same-year, close-mileage listings.
  if(!decision.market.manualOverride&&genericTrim(market.trim)&&estimate.peers.length){
    const options:ClarificationOption[]=observedTrimCohorts(market,estimate.peers).map(g=>{
      const scenario=evaluateV2({...baseline,valuation:{...baseline.valuation,targetResaleUsed:g.retail},
        market:{count:g.count,confidence:"Low",provisional:true,median:g.retail}});
      return {value:g.value,label:g.label,count:g.count,retail:g.retail,ceiling:scenario.expectedCeiling,
        guidance:"Confirm this trim to use its qualified same-year cohort in the 2.0 preview. Engine, equipment, condition and geography may still differ; pricing remains provisional."};
    });
    options.sort((a,b)=>(b.count??0)-(a.count??0)||a.value.localeCompare(b.value));
    const ceilings=options.map(o=>o.ceiling).filter((x):x is number=>x!==null&&x!==undefined);
    const spread=ceilings.length>=2?Math.max(...ceilings)-Math.min(...ceilings):0;
    const crosses=bid>0&&ceilings.some(c=>c>=bid)&&ceilings.some(c=>c<bid);
    if(options.length>=2&&(spread>=threshold||crosses)){
      out.push({id:"trim",question:"Which trim is this vehicle?",why:`The available same-year, close-mileage trim cohorts differ by ${money(spread)} in indicative acquisition ceilings. Confirming trim could change the buying decision.`,basis:"observed-cohorts",materiality:spread,options:[...options,{value:"other",label:"Another trim",guidance:"Enter the verified trim in Vehicle details and rerun the search; no unsupported adjustment is assumed."},unknownOption]});
    }
  }
  const condition=baseline.condition;
  if((condition.status==="unknown"||condition.status==="unreviewed"||!condition.reviewed)&&!condition.materialRisk&&condition.riskGrade!=="High"){
    // Compare the existing stress policy with a hypothetical completed clear review.
    const clear=evaluateV2({...baseline,condition:{...condition,reviewed:true,status:"clear"}});
    const adverse=result.adverseCeiling, clearAdverse=clear.adverseCeiling;
    const shift=adverse!==null&&clearAdverse!==null?Math.max(0,clearAdverse-adverse):0;
    const crosses=bid>0&&adverse!==null&&clearAdverse!==null&&bid>adverse&&bid<=clearAdverse;
    const viable=bid<=0||atBid(result,bid)||atBid(clear,bid);
    if(viable&&(shift>=threshold||crosses)){
      out.push({id:"condition",question:"Can you verify the vehicle has no material condition or title issues?",why:`Our current downside cost policy reduces the indicative adverse bid ceiling by ${money(shift)} versus a completed clear review. This is a stress assumption, not observed repair cost.`,basis:"policy-stress",materiality:shift,
        options:[{value:"clear",label:"Reviewed — no material issues reported",adverseCeiling:clearAdverse,guidance:"Confirm only if you have reviewed the vehicle and title. The 2.0 preview will retain existing costs and downside risk."},{value:"issues",label:"Known issues or title concerns",guidance:"Enter the known issues and estimated costs in Condition before committing capital."},unknownOption]});
    }
  }
  // Known contradiction first, then biggest evidenced decision impact. At most two actionable prompts.
  return out.sort((a,b)=>a.basis==="reported-conflict"?-1:b.basis==="reported-conflict"?1:(b.materiality??0)-(a.materiality??0)||a.id.localeCompare(b.id)).slice(0,2);
}

export type ClarificationResponses=Record<string,string>;
export function applyClarifications(market:MarketInput,estimate:MarketEstimate,decision:EngineInput,questions:Clarification[],responses:ClarificationResponses={}){
  let refinedMarket=market,refinedDecision=decision;
  const applied:string[]=[],accepted:ClarificationResponses={};
  for(const q of questions){
    const option=q.options.find(o=>o.value===responses[q.id]);
    if(!option)continue;
    accepted[q.id]=option.value;
    if(q.id==="trim"&&option.value!=="unknown"&&option.value!=="other"){
      const cohort=observedTrimCohorts(market,estimate.peers).find(g=>g.value===option.value);
      if(cohort){
        const ids=new Set(cohort.ids);
        // Use only the already qualified, deduplicated cohort; do not upgrade identity or invent adjustments.
        refinedMarket={...market,trim:cohort.label,comps:market.comps.filter(c=>ids.has(c.id))};
        applied.push("Confirmed trim: "+cohort.label+". Pricing restricted to existing matched trim evidence; configuration remains provisional.");
      }
    }
    if(q.id==="condition"&&option.value==="clear"){
      refinedDecision={...refinedDecision,condition:{...refinedDecision.condition,status:"clear",reviewed:true}};
      applied.push("Dealer confirmed a completed condition/title review; existing costs and risk flags retained.");
    }
  }
  return {market:refinedMarket,decision:refinedDecision,applied,accepted};
}
