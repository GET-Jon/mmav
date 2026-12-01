import type { MarketInput, MarketEstimate } from "./market-v2";
export type TimingEvidence = { activeAge?:number|null; soldMedian?:number|null; historicalSoldCount?:number|null; source?:string|null };
export type Marketability = {
  label:"Historical timing available"|"Active listings only"|"Insufficient timing evidence";
  activeMedian:number|null; activeCount:number; cohort:"Close peers"|"Related pricing peers"|"None";
  broadActiveAverage:number|null; historicalTypicalDays:number|null; historicalCount:number|null;
  caution:string; nextAction:string|null;
};
const positive=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>0;
const median=(a:number[])=>{const s=[...a].sort((x,y)=>x-y);return Math.round((s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2);};
/** Active listings measure inventory exposure, not sell-through. Historical provider aggregate is broader than qualified trim. */
export function assessMarketability(market:MarketInput,estimate:MarketEstimate,timing:TimingEvidence={}):Marketability {
  const byId=new Map(market.comps.map(c=>[c.id,c]));
  const ages=(closeOnly:boolean)=>estimate.peers.filter(p=>!closeOnly||p.close).map(p=>byId.get(p.id)?.marketDays).filter(positive);
  const close=ages(true), all=ages(false), selected=close.length>=3?close:all;
  const activeMedian=selected.length>=3?median(selected):null;
  const historicalCount=Number.isInteger(timing.historicalSoldCount)&&positive(timing.historicalSoldCount)?timing.historicalSoldCount:null;
  const historicalTypicalDays=timing.source==="marketcheck-past-90-days"&&historicalCount!==null&&historicalCount>=8&&positive(timing.soldMedian)?Math.round(timing.soldMedian):null;
  const broadActiveAverage=positive(timing.activeAge)?Math.round(timing.activeAge):null;
  const label=historicalTypicalDays!==null?"Historical timing available":activeMedian!==null||broadActiveAverage!==null?"Active listings only":"Insufficient timing evidence";
  const caution=historicalTypicalDays!==null?"Provider-reported historical model/year timing, not a trim-specific or guaranteed resale window.": "No sufficiently supported historical sale timing; current listing age cannot establish demand or time to sell.";
  // Review threshold only; no inferred days-to-sale, holding-cost multiplier, or economic adjustment.
  const nextAction=(activeMedian!==null&&activeMedian>=75)||(historicalTypicalDays!==null&&historicalTypicalDays>=75)?"Review aged inventory, realistic exit strategy and potential holding costs before committing capital.":null;
  return {label,activeMedian,activeCount:selected.length,cohort:activeMedian===null?"None":close.length>=3?"Close peers":"Related pricing peers",broadActiveAverage,historicalTypicalDays,historicalCount,caution,nextAction};
}
