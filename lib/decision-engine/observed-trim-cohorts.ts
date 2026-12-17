/** Directional same-year trim cohorts; not causal premiums or realized sales. */
import type { MarketInput } from "./market-v2";
import { exactTrim } from "./market-adjustments";
import { calculateMileageAdjustment } from "../comps";
import { canonicalFuelType, compareDrivetrain } from "../marketcheck/vehicle-identity";
const median=(n:number[])=>{const a=[...n].sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const rounded=(n:number)=>Math.round(n/100)*100;
const knownFuel=(v:unknown)=>["gasoline","diesel","hybrid","plug-in hybrid","electric"].includes(canonicalFuelType(v));
export function genericTrim(v:string|null|undefined){return !exactTrim(v)||/^(f series|unspecified|unknown|other|not specified|n a)$/.test(exactTrim(v));}
export function observedTrimCohorts(market:MarketInput,peers:readonly {id:string}[]){
  if(!genericTrim(market.trim))return [];
  const targetFuel=canonicalFuelType(market.fuel);
    const byId=new Map(market.comps.map(c=>[c.id,c]));
    const groups=new Map<string,{label:string;prices:number[];ids:string[]}>();
    for(const peer of peers){
      const c=byId.get(peer.id);if(!c||c.year!==market.year||genericTrim(c.trim)||c.qualityScore<75)continue;
      const details=c.marketCheckDetails;
      if(!knownFuel(targetFuel)||canonicalFuelType(details?.fuelType)!==targetFuel)continue;
      const drive=compareDrivetrain(market.drive,details?.drivetrain);
      if(drive!=="exact"&&drive!=="compatible")continue;
      const m=calculateMileageAdjustment({comp:c,targetMileage:market.mileage,assumptions:market.assumptions});
      if(m.capped||m.reliability!=="normal"||Math.abs(m.mileageDelta)>20000)continue;
      const price=c.askingPrice+m.appliedAdjustment;
      if(!Number.isFinite(price)||price<=0)continue;
      const key=exactTrim(c.trim);const group=groups.get(key)??{label:c.trim,prices:[],ids:[]};group.prices.push(price);group.ids.push(c.id);groups.set(key,group);
    }
  return [...groups].filter(([,g])=>g.prices.length>=3).map(([value,g])=>({
    value,label:g.label,count:g.prices.length,ids:g.ids,retail:rounded(median(g.prices)*(1-market.assumptions.compSettings.fastSaleDiscount))
  })).filter(g=>Number.isFinite(g.retail)&&g.retail>0).sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value));
}
