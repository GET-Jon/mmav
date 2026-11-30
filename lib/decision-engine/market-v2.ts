/** Shadow-only asking-price estimator. Weights/uncertainty are policy assumptions, not calibrated probabilities. */
import type { MarketComp } from "../../types/comps";
import type { Assumptions } from "../../types/assumptions";
import { calculateMileageAdjustment } from "../comps";
import { canonicalDrivetrain, canonicalFuelType, canonicalTractionClass } from "../marketcheck/vehicle-identity";
import type { EngineInput, Evidence } from "./v2";

export type MarketInput = { comps: MarketComp[]; year: number; mileage: number; fuel?: string|null; drive?: string|null; trim?: string|null; assumptions: Assumptions };
type Peer = { id:string; label:string; price:number; weight:number; close:boolean; uncertain:boolean; yearGap:number; notes:string[] };
export type MarketEstimate = { retail:number|null; low:number|null; high:number|null; median:number|null; confidence:Evidence; closeCount:number; count:number; effectiveCount:number; extraCount:number; peers:Peer[]; reasons:string[] };
const positive=(n:number)=>Number.isFinite(n)&&n>0;
const round=(n:number)=>Math.round(n/100)*100;
const key=(c:MarketComp)=>{const vin=c.marketCheckDetails?.vin?.trim().toUpperCase();return vin&&/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)?vin:c.marketCheckDetails?.listingUrl?.trim()||c.id;};
function quantile(peers:Peer[],q:number) {
  const sorted=[...peers].sort((a,b)=>a.price-b.price||a.id.localeCompare(b.id));
  const total=sorted.reduce((s,p)=>s+p.weight,0);
  let acc=0, previous=sorted[0], previousPosition=0;
  for(const p of sorted){
    const position=(acc+p.weight/2)/total;
    if(q<=position) return p===sorted[0]?p.price:previous.price+(p.price-previous.price)*(q-previousPosition)/(position-previousPosition);
    acc+=p.weight;previous=p;previousPosition=position;
  }
  return sorted.at(-1)?.price??0;
}
export function estimateMarket(input:MarketInput):MarketEstimate {
  const result:MarketEstimate={retail:null,low:null,high:null,median:null,confidence:"None",closeCount:0,count:0,effectiveCount:0,extraCount:0,peers:[],reasons:[]};
  if(!Number.isInteger(input.year)||input.year<1900||!Number.isFinite(input.mileage)||input.mileage<0) {result.reasons.push("Confirm model year and mileage before pricing.");return result;}
  const excluded=new Set(input.comps.filter(c=>c.dealerDecision==="exclude").map(key));
  const unique=new Map<string,{peer:Peer;selected:boolean}>();
  let rejected=0;
  for(const c of input.comps){
    const identity=c.equivalenceTier;
    const yearGap=Math.abs(c.year-input.year);
    const details=c.marketCheckDetails;
    const targetFuel=canonicalFuelType(input.fuel);
    const fuel=canonicalFuelType(details?.fuelType);
    const targetDrive=canonicalDrivetrain(input.drive), drive=canonicalDrivetrain(details?.drivetrain);
    const driveConflict=targetDrive&&drive&&targetDrive!==drive&&(
      canonicalTractionClass(targetDrive)!==canonicalTractionClass(drive)||
      (targetDrive!=="2wd"&&drive!=="2wd"&&canonicalTractionClass(drive)==="two-wheel"));
    // Near peers can inform direction; supporting/rejected or explicit drivetrain/fuel conflicts cannot set a price.
    if(excluded.has(key(c))||(!c.included&&c.autoIncludeEligible===false)||!["direct","near"].includes(identity||"")||
      !Number.isFinite(c.qualityScore)||c.qualityScore<Math.max(60,input.assumptions.compSettings.minimumQualityScore)||
      !positive(c.askingPrice)||!Number.isFinite(c.mileage)||c.mileage<0||!Number.isInteger(c.year)||yearGap>2||
      (targetFuel&&fuel&&targetFuel!==fuel)||driveConflict||
      (c.equivalenceReasons||[]).some(r=>/transmission differs|engine family differs|generation mismatch|material variant differs|body configuration differs|cab configuration differs/i.test(r))){
      rejected++;continue;
    }
    const m=calculateMileageAdjustment({comp:c,targetMileage:input.mileage,assumptions:input.assumptions});
    if(m.reliability==="low"||!Number.isFinite(m.appliedAdjustment)){rejected++;continue;}
    const price=c.askingPrice+m.appliedAdjustment;
    if(!positive(price)){rejected++;continue;}
    const missingTrim=!input.trim?.trim()||!c.trim?.trim()||/[/]|\bunknown\b/i.test(input.trim||"")||/\bunknown\b/i.test(c.trim||"");
    const missingConfig=(!targetFuel||!fuel||!targetDrive||!drive||!["awd","4wd","fwd","rwd"].includes(targetDrive)||!["awd","4wd","fwd","rwd"].includes(drive)||missingTrim);
    const close=identity==="direct"&&!missingConfig&&yearGap<=1&&Math.abs(m.mileageDelta)<=20000&&!m.capped&&m.reliability==="normal";
    const notes=[identity==="direct"?"Direct identity":"Related trim/configuration",yearGap===0?"Same year":yearGap+" model year(s) away"];
    if(missingConfig)notes.push("Configuration not fully verified");
    if(m.capped)notes.push("Mileage correction capped");
    if(!c.included)notes.push("Additional eligible candidate");
    // Continuous mileage, year and quality weighting; do not invent a dollar trim/year adjustment.
    const weight=(identity==="direct"?1:.48)*(yearGap===0?1:yearGap===1?.65:.32)*
      (1/(1+Math.abs(m.mileageDelta)/25000))*(Math.min(100,c.qualityScore)/100)*
      (missingConfig ? .7 : 1)*(m.capped ? .3 : m.reliability==="caution" ? .5 : 1)*
      (c.included?1:.85);
    const peer:Peer={id:c.id,label:[c.year,c.model,c.trim].filter(Boolean).join(" "),price,weight,close,uncertain:!!missingConfig||identity==="near"||m.capped,yearGap,notes};
    const old=unique.get(key(c));
    if(!old||peer.weight>old.peer.weight||(peer.weight===old.peer.weight&&peer.price<old.peer.price))unique.set(key(c),{peer,selected:c.included});
  }
  const entries=[...unique.values()].sort((a,b)=>a.peer.id.localeCompare(b.peer.id));
  const peers=entries.map(e=>e.peer);
  if(!peers.length){result.reasons.push("No defensible direct or related pricing evidence; do not infer a retail price.");return result;}
  // A pile of weak observations cannot drown out a meaningful close-peer cohort.
  const closeTotal=peers.filter(p=>p.close).reduce((s,p)=>s+p.weight,0);
  const otherTotal=peers.filter(p=>!p.close).reduce((s,p)=>s+p.weight,0);
  if(peers.filter(p=>p.close).length>=2&&otherTotal>closeTotal*.65){
    for(const p of peers.filter(p=>!p.close)){p.weight*=closeTotal*.65/otherTotal;p.notes.push("Broader cohort influence capped");}
  }
  const total=peers.reduce((s,p)=>s+p.weight,0);
  const effective=total*total/peers.reduce((s,p)=>s+p.weight*p.weight,0);
  const median=quantile(peers,.5), q25=quantile(peers,.25),q75=quantile(peers,.75);
  const closeCount=peers.filter(p=>p.close).length;
  const closeWeight=peers.filter(p=>p.close).reduce((s,p)=>s+p.weight,0)/total;
  const spread=(q75-q25)/median;
  const fullSpread=(Math.max(...peers.map(p=>p.price))-Math.min(...peers.map(p=>p.price)))/median;
  const discount=input.assumptions.compSettings.fastSaleDiscount;
  if(!Number.isFinite(discount)||discount<0||discount>=1){result.reasons.push("Invalid fast-sale discount.");return result;}
  const confidence:Evidence=closeCount>=8&&effective>=6&&closeWeight>=.8&&spread<=.12&&fullSpread<=.35?"High":
    closeCount>=4&&effective>=3&&closeWeight>=.6&&spread<=.2&&fullSpread<=.5?"Medium":"Low";
  const stress=confidence==="High"?.05:confidence==="Medium"?.10:.15;
  const retail=round(median*(1-discount));
  if(!positive(retail)){result.reasons.push("No usable adjusted asking-price estimate.");return result;}
  result.retail=retail;result.median=round(median);result.low=round(Math.min(quantile(peers,.1),median*(1-stress))*(1-discount));
  result.high=round(Math.max(quantile(peers,.9),median*(1+stress))*(1-discount));result.confidence=confidence;
  result.closeCount=closeCount;result.count=peers.length;result.effectiveCount=Math.round(effective*10)/10;
  result.extraCount=entries.filter(e=>!e.selected).length;
  result.peers=peers.sort((a,b)=>b.weight-a.weight||a.id.localeCompare(b.id));
  result.reasons.push("Weighted median of unique adjusted asking prices; same-year, closer-mileage and configuration-qualified direct peers carry more influence.", "Asking prices are not completed-sale values; range is an illustrative evidence stress band.");
  if(!closeCount)result.reasons.push("No configuration-qualified close pricing peers; estimate remains directional. Confirm exact trim and drivetrain, then seek same-year listings near the subject mileage.");
  if(peers.some(p=>p.uncertain))result.reasons.push("Trim, drivetrain or adjustment uncertainty reduces influence; no unsupported dollar premium is assumed.");
  if(result.extraCount)result.reasons.push(result.extraCount+" additional eligible candidate(s), not selected in 1.0, contributed to 2.0.");
  if(rejected)result.reasons.push(rejected+" candidate row(s) excluded by identity, data, quality or dealer-selection rules.");
  return result;
}

export function withMarketEstimate(input:EngineInput,estimate:MarketEstimate):EngineInput {
  // A dealer's explicit price override is honored by both engines, not silently overwritten.
  if(input.market.manualOverride)return input;
  return {...input,valuation:{...input.valuation,targetResaleUsed:estimate.retail??0},market:{
    count:estimate.count,confidence:estimate.confidence,provisional:estimate.confidence==="Low",
    low:estimate.low??undefined,high:estimate.high??undefined,median:estimate.retail??undefined,
  }};
}
