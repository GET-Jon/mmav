import type {MarketEstimate,MarketInput} from "./market-v2";
import {reportedSellerCity,reportedSellerState} from "./seller-geography";
/** A bounded coverage floor, not proof of representative market sampling. */
export const MIN_REVIEW_SEARCH_MARKETS=3;
export function reviewSearchCoverage(searchedZips:readonly string[]|undefined,available:number,closeCount:number){
  const searched=new Set((searchedZips??[]).filter(zip=>/^\d{5}$/.test(zip))).size;
  const extraMarketBudget=Math.min(Math.max(0,Math.floor(available)),Math.max(0,MIN_REVIEW_SEARCH_MARKETS-searched));
  return {searched,extraMarketBudget,needsCrossCheck:closeCount>=4&&extraMarketBudget>0};
}
export function pricingMarketScope(input:MarketInput,estimate:MarketEstimate){
  const byId=new Map(input.comps.map(c=>[c.id,c]));
  const cities=new Set<string>(),states=new Set<string>();
  let knownCityCount=0;
  for(const p of estimate.peers.filter(p=>p.close)){
    const comp=byId.get(p.id);
    if(!comp)continue;
    const city=reportedSellerCity(comp),state=reportedSellerState(comp);
    if(city){cities.add(city);knownCityCount++;}
    if(state)states.add(state);
  }
  const missing=estimate.closeCount-knownCityCount;
  const description=estimate.closeCount===0?"No close pricing peers."
    : cities.size===0?"Seller locations are unverified for the close pricing peers. Search centers do not establish geographic coverage."
    : cities.size===1?`Close pricing peers with reported locations are concentrated in one seller city.${missing?` ${missing} close peer(s) lack a reported city and state.`:""} Confidence applies to the retrieved sample, not every market.`
    : `Close pricing peers have reported seller locations in ${cities.size} cities across ${states.size} state(s).${missing?` ${missing} close peer(s) lack a reported city and state.`:""} This is not proof of representative market coverage.`;
  return {closeMarketCount:cities.size,reportedStateCount:states.size,unknownLocationCount:missing,description};
}
