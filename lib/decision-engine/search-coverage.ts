import type {MarketEstimate,MarketInput} from "./market-v2";
/** A bounded coverage floor, not proof of representative market sampling. */
export const MIN_REVIEW_SEARCH_MARKETS=3;
export function reviewSearchCoverage(searchedZips:readonly string[]|undefined,available:number,closeCount:number){
  const searched=new Set((searchedZips??[]).filter(zip=>/^\d{5}$/.test(zip))).size;
  const extraMarketBudget=Math.min(Math.max(0,Math.floor(available)),Math.max(0,MIN_REVIEW_SEARCH_MARKETS-searched));
  return {searched,extraMarketBudget,needsCrossCheck:closeCount>=4&&extraMarketBudget>0};
}
export function pricingMarketScope(input:MarketInput,estimate:MarketEstimate){
  const byId=new Map(input.comps.map(c=>[c.id,c]));
  const regions=new Set(estimate.peers.filter(p=>p.close).map(p=>{const c=byId.get(p.id);return c?.regionZip||c?.region||null;}).filter(Boolean));
  return {closeMarketCount:regions.size,description:estimate.closeCount===0?"No close pricing peers.":regions.size<=1?"Close-peer prices are geographically concentrated or location is unverified. Confidence applies to the retrieved sample, not every market.":`Close peers retrieved across ${regions.size} search areas; overlapping areas may share inventory.`};
}
