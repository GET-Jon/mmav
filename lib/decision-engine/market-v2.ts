import { adjacentYearEligibility } from "./adjacent-year";
import { identityReasons } from "../marketcheck/identity-evidence";
import { derivativeRelation } from "../marketcheck/model-derivative";
/** Shadow-only asking-price estimator. Weights/uncertainty are policy assumptions, not calibrated probabilities. */
import { compareConfirmedPickupConfiguration, type ConfirmedConfiguration } from "./confirmed-configuration";
import type { MarketComp } from "../../types/comps";
import type { Assumptions } from "../../types/assumptions";
import { calculateMileageAdjustment } from "../comps";
import { canonicalBodyClass, canonicalDrivetrain, resolvePowertrain, corePowertrainTrim, electrifiedPowertrain, compareDrivetrain } from "../marketcheck/vehicle-identity";
import { resolveVehicleGeneration } from "../vehicle-generations";
import { deriveAdjustments, exactTrim, type AdjustmentObservation, type ObservedAdjustment } from "./market-adjustments";
import { compareDerivativeTrim, resolveListingTrim, resolvePricingConfiguration, genericProviderTrim, recoverGenericConfiguration } from "./configuration-resolution";
import { observedTrimCohorts } from "./observed-trim-cohorts";
import { reportedSellerCity } from "./seller-geography";
import type { EngineInput, Evidence } from "./v2";

export type MarketInput = { comps: MarketComp[]; make?:string; model?:string; year: number; mileage: number; fuel?: string|null; drive?: string|null; trim?: string|null; cylinders?:number|null; bodyClass?:string|null; confirmedConfiguration?:ConfirmedConfiguration; assumptions: Assumptions };
type Peer = { id:string; label:string; resolvedTrim?:string; sameConfiguration?:boolean; derivativeRelevance?:number; price:number; weight:number; close:boolean; uncertain:boolean; yearGap:number; notes:string[]; adjustments:ObservedAdjustment[]; classification:"Direct"|"Market-adjusted"|"Directional" };
export type MarketVariability = "Insufficient" | "Low" | "Moderate" | "High";
export type EvidenceDiagnostics = { closeEffectiveCount:number; closeWeightShare:number; closeCentralSpread:number|null; closeFullSpread:number|null; broadCentralSpread:number; broadFullSpread:number; medianDivergence:number|null; variability:MarketVariability; minimumResaleStress:number };
export type RangeDiagnostics = { observedLow:number|null; observedHigh:number|null; stressLow:number; stressHigh:number; trimLow:number|null; trimHigh:number|null; trimCohortCount:number };
export type MarketEstimate = { rangeDiagnostics:RangeDiagnostics|null; diagnostics:EvidenceDiagnostics|null; retail:number|null; low:number|null; high:number|null; median:number|null; confidence:Evidence; closeCount:number; adjustedCount:number; count:number; effectiveCount:number; extraCount:number; peers:Peer[]; reasons:string[] };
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
export type MarketTrace = { id:string; stage:string; reasons:string[]; normalized?: { targetFuel:string|null; fuel:string|null; targetDrive:string|null; drive:string|null; targetTrim:string; trim:string }; };
/** Generic provider labels are not proof of body equivalence. URL tokens are
 * listing evidence, not VIN verification. Contradictory explicit evidence is rejected. */
export function bodyEvidence(subject: string|null|undefined, c: MarketComp) {
  const d=c.marketCheckDetails;
  const classify=(value:unknown)=>canonicalBodyClass({year:c.year,make:"",model:"",bodyType:String(value??"")});
  const target=classify(subject);
  const reported=classify(d?.bodyType);
  const verified=d?.identityVerification?.status==="verified"?classify(d.identityVerification.bodyType):null;
  const heading=classify(d?.heading);
  // Only inspect path, not tracking parameters or the seller's domain.
  const path=(d?.listingUrl||"").replace(/^https?:\/\/[^/]+/i,"").split(/[?#]/)[0].replace(/[-_]/g," ").replace(/\bconv\b/gi,"convertible");
  const fromUrl=classify(path);
  const known=[verified,reported,heading,fromUrl].filter(Boolean);
  const conflict=new Set(known).size>1 || (!!target&&known.some(b=>b!==target));
  return {conflict,unverified:!!target&&!known.length};
}
function robustMedian(values:number[]) {
  const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);
  return a.length%2?a[i]:(a[i-1]+a[i])/2;
}
export function priceOutlierIds(peers:{id:string;price:number;close:boolean}[]) {
  const cohort=peers.filter(p=>p.close);
  if(cohort.length<5)return new Set<string>();
  const center=robustMedian(cohort.map(p=>p.price));
  const mad=robustMedian(cohort.map(p=>Math.abs(p.price-center)));
  if(!mad||!center)return new Set<string>();
  const flagged=cohort.filter(p=>.6745*Math.abs(p.price-center)/mad>3.5&&Math.abs(p.price-center)/center>.2);
  return new Set(cohort.length-flagged.length>=4?flagged.map(p=>p.id):[]);
}
/** Directional anomalies need a stable independent close-peer anchor.
 * Retain clusters of similarly priced listings as possible real submarkets.
 * Thresholds are conservative initial policy, not calibrated probabilities. */
export function directionalOutlierIds(peers:{id:string;price:number;close:boolean}[]) {
  const anchor=peers.filter(p=>p.close&&positive(p.price));
  if(anchor.length<4)return new Set<string>();
  const prices=anchor.map(p=>p.price),center=robustMedian(prices);
  if(!center||(Math.max(...prices)-Math.min(...prices))/center>.5)return new Set<string>();
  const mad=robustMedian(prices.map(p=>Math.abs(p-center)));
  const directional=peers.filter(p=>!p.close&&positive(p.price));
  return new Set(directional.filter(p=>{
    const delta=Math.abs(p.price-center);
    if(delta/center<.40||delta<=Math.max(center*.15,3.5*mad/.6745))return false;
    // Do not quarantine a supported alternative price cohort merely for differing
    // from the subject. Two independent nearby observations preserve the signal.
    return !directional.some(q=>q.id!==p.id&&Math.abs(q.price-p.price)/p.price<=.12);
  }).map(p=>p.id));
}
export function estimateMarket(input:MarketInput, trace?:(row:MarketTrace)=>void):MarketEstimate {
  const result:MarketEstimate={rangeDiagnostics:null,diagnostics:null,retail:null,low:null,high:null,median:null,confidence:"None",closeCount:0,adjustedCount:0,count:0,effectiveCount:0,extraCount:0,peers:[],reasons:[]};
  if(!Number.isInteger(input.year)||input.year<1900||!Number.isFinite(input.mileage)||input.mileage<0) {result.reasons.push("Confirm model year and mileage before pricing.");return result;}
  const excluded=new Set(input.comps.filter(c=>c.dealerDecision==="exclude").map(key));
  const unique=new Map<string,{peer:Peer;selected:boolean;observation:AdjustmentObservation}>();
  const generation=resolveVehicleGeneration({make:input.make,model:input.model,year:input.year,trim:input.trim});
  const targetConfig=resolvePricingConfiguration({make:input.make,model:input.model,year:input.year,drive:input.drive,trim:input.trim});
  const targetPower=resolvePowertrain({make:input.make,model:input.model,trim:input.trim,fuelType:input.fuel});
  const targetTrim=exactTrim(corePowertrainTrim(targetConfig.trim,targetPower.fuel,input.make));
  if(targetConfig.notes.length)result.reasons.push(...targetConfig.notes.map(n=>n+" Source: "+targetConfig.source));
  let rejected=0;
  for(const c of input.comps){
    let identity=c.equivalenceTier;
    const yearGap=Math.abs(c.year-input.year);
    const details=c.marketCheckDetails;
    const body=bodyEvidence(input.bodyClass,c);
    const candidatePower=resolvePowertrain({make:details?.identityVerification?.make||input.make,model:c.model,trim:details?.identityVerification?.trim||c.trim,fuelType:details?.identityVerification?.fuelType||details?.fuelType,heading:details?.heading});
    const targetFuel=targetPower.fuel, fuel=candidatePower.fuel;
    const candidateConfig=resolvePricingConfiguration({make:input.make,model:c.model,year:c.year,drive:details?.drivetrain,trim:c.trim});
    // Only apply candidate rules when the subject is in the same documented model scope.
    const scoped=!!targetConfig.fact&&targetConfig.fact===candidateConfig.fact;
    let candidateTrim=scoped?candidateConfig.trim:c.trim;
    const candidateCylinders=details?.identityVerification?.cylinders??details?.cylinders;
    const engineConflict=!!input.cylinders&&!!candidateCylinders&&input.cylinders!==candidateCylinders;
    const genericRecovered=recoverGenericConfiguration(targetConfig.trim,candidateTrim,details?.heading,input.model);
    const verifiedTrim=details?.identityVerification?.status==="verified"&&!genericProviderTrim(details.identityVerification.trim)?details.identityVerification.trim:null;
    const recoverFromGeneric=genericProviderTrim(candidateTrim)&&(identity==="direct"||identity==="near")&&!engineConflict&&!!(verifiedTrim||genericRecovered);
    if(recoverFromGeneric)candidateTrim=verifiedTrim||genericRecovered!;
    const recovered=resolveListingTrim(targetConfig.trim,candidateTrim,details?.heading,input.model);
    const canRecover=identity==="near"&&!!recovered&&!engineConflict&&(!input.cylinders||!!candidateCylinders)&&
      c.equivalenceReasons?.length===1&&/^variant differs or is incomplete:/i.test(c.equivalenceReasons[0]);
    if(canRecover){candidateTrim=recovered;identity="direct";}
    const targetDrive=targetConfig.drive, drive=scoped?candidateConfig.drive:canonicalDrivetrain(details?.drivetrain);
    const resolvedNotes=scoped?[...targetConfig.notes,...candidateConfig.notes]:[];
    if(recoverFromGeneric)resolvedNotes.push(verifiedTrim?"Specific configuration recovered from VIN verification.":"Specific configuration reported in listing title; not independently verified.");
    if(canRecover)resolvedNotes.push("Specific trim recovered from original listing title; structured trim was abbreviated. Engine conflicts remain excluded.");
    const derivativeComparison=identity==="direct"&&targetDrive===drive&&targetFuel&&fuel===targetFuel&&!!input.cylinders&&candidateCylinders===input.cylinders?compareDerivativeTrim(input.model,targetConfig.trim,candidateTrim,targetDrive):null;
    const trimMatch=!!targetTrim&&(exactTrim(corePowertrainTrim(candidateTrim,fuel,input.make))===targetTrim||derivativeComparison?.exact===true);
    // Upgrade only an existing near peer whose sole recorded objection was 2WD/FWD specificity.
    // Never set aside exclusions, unknown reasons, material differences or supporting/reject identity.
    if(scoped&&identity==="near"&&trimMatch&&!engineConflict&&(!input.cylinders||candidateCylinders===input.cylinders)&&targetDrive==="fwd"&&drive==="fwd"&&
      identityReasons(c.equivalenceReasons).length===1&&/^drivetrain specificity incomplete: (2wd vs fwd|fwd vs 2wd)$/i.test(identityReasons(c.equivalenceReasons)[0])&&
      (canonicalDrivetrain(input.drive)==="2wd"||canonicalDrivetrain(details?.drivetrain)==="2wd")){
      identity="direct";
      resolvedNotes.push("Near identity upgraded: the only reported difference was resolved by documented drivetrain configuration.");
    }
    const driveRelation=compareDrivetrain(targetDrive,drive);
    const derivative=derivativeRelation({make:input.make,model:input.model,trim:input.trim},{make:input.make,model:c.model,trim:candidateTrim,heading:details?.heading});
    const derivativeExact=Boolean(derivative?.exact&&!engineConflict&&!!targetFuel&&fuel===targetFuel&&["exact","compatible"].includes(driveRelation)&&
      (identity==="direct"||(identity==="near"&&c.equivalenceReasons?.some(r=>/^variant differs or is incomplete:/i.test(r))&&c.equivalenceReasons.every(r=>/^variant differs or is incomplete:|^independently sourced Auto.dev retail listing$/i.test(r)))));
    if(derivativeExact){identity="direct";resolvedNotes.push("Named body derivative and engine badge resolved across reported fields.");}
    const effectiveTrimMatch=trimMatch||derivativeExact;
    // Reconcile the derivative before applying dealer-confirmed trim mismatch.
    // A provider's abbreviated trim must not undo a direct verified identity.
    if(derivativeComparison&&!derivativeExact)resolvedNotes.push(derivativeComparison.note);
    if(input.confirmedConfiguration?.trim&&identity==="direct"&&!effectiveTrimMatch){
      identity="near";resolvedNotes.push("Dealer-confirmed subject trim differs from or is missing on this listing; retained as directional evidence only.");
    }
    const sameConfiguration=!body.conflict&&!body.unverified&&effectiveTrimMatch&&(!derivative||derivativeExact||(derivative.same&&!derivative.badgeConflict&&trimMatch))&&!engineConflict&&!!targetFuel&&fuel===targetFuel&&(driveRelation==="exact"||driveRelation==="compatible")&&identity==="direct";
    const driveConflict=driveRelation==="conflict";
    // Near peers can inform direction; supporting/rejected or explicit drivetrain/fuel conflicts cannot set a price.
    const normalized={targetFuel,fuel,targetDrive,drive,targetTrim,trim:exactTrim(corePowertrainTrim(candidateTrim,fuel,input.make))};
    const pickupComparison=compareConfirmedPickupConfiguration(input.confirmedConfiguration||{},c);
    const reasons=[
      pickupComparison.conflict&&"confirmed_pickup_configuration_conflict",
      ...(pickupComparison.conflict?pickupComparison.details:[]),
      generation&&(c.year<generation.startYear||c.year>generation.endYear)&&"generation_mismatch",
      excluded.has(key(c))&&"dealer_excluded",
      (!c.included&&c.autoIncludeEligible===false)&&"not_auto_eligible",
      !["direct","near"].includes(identity||"")&&"identity_not_direct_or_near",
      (!Number.isFinite(c.qualityScore)||c.qualityScore<Math.max(60,input.assumptions.compSettings.minimumQualityScore))&&"quality_below_minimum",
      (!positive(c.askingPrice)||!Number.isFinite(c.mileage)||c.mileage<0||!Number.isInteger(c.year))&&"invalid_price_mileage_or_year",
      yearGap>2&&"year_gap_over_2",
      (targetFuel&&fuel&&targetFuel!==fuel)&&"fuel_conflict",
      (targetPower.unverified||candidatePower.unverified||(electrifiedPowertrain(targetFuel)&&!fuel)||(electrifiedPowertrain(fuel)&&!targetFuel))&&"powertrain_unverified",
      body.conflict&&"body_configuration_conflict",
      driveConflict&&"drive_conflict",
      engineConflict&&"engine_cylinder_conflict",
      (c.equivalenceReasons||[]).some(r=>/transmission differs|engine family differs|generation mismatch|material variant differs|body configuration differs|cab configuration differs/i.test(r))&&"material_identity_conflict",
    ].filter((r):r is string=>typeof r==="string"&&r.length>0);
    if(reasons.length){trace?.({id:c.id,stage:"rejected",reasons,normalized});rejected++;continue;}
    const m=calculateMileageAdjustment({comp:c,targetMileage:input.mileage,assumptions:input.assumptions});
    if(m.reliability==="low"||!Number.isFinite(m.appliedAdjustment)){trace?.({id:c.id,stage:"rejected",reasons:["unreliable_mileage_adjustment"],normalized});rejected++;continue;}
    const price=c.askingPrice+m.appliedAdjustment;
    if(!positive(price)){trace?.({id:c.id,stage:"rejected",reasons:["invalid_adjusted_price"],normalized});rejected++;continue;}
    const missingTrim=genericProviderTrim(targetConfig.trim)||genericProviderTrim(candidateTrim)||!!(recoverFromGeneric&&!verifiedTrim)||/[/]|\bunknown\b/i.test(targetConfig.trim||"")||/\bunknown\b/i.test(candidateTrim||"");
    const missingEngine=!!input.cylinders&&!candidateCylinders&&targetFuel==="gasoline";
    const missingConfig=(body.unverified||missingEngine||!targetFuel||!fuel||driveRelation==="partial"||driveRelation==="unknown"||missingTrim||pickupComparison.unverified);
    const adjacentEligible=sameConfiguration&&!missingConfig&&!!input.bodyClass&&!body.unverified&&adjacentYearEligibility({make:input.make,model:input.model,year:input.year,trim:input.trim},{make:input.make,model:c.model,year:c.year,trim:candidateTrim});
    const close=identity==="direct"&&!missingConfig&&(yearGap===0||adjacentEligible)&&effectiveTrimMatch&&(!derivative||derivativeExact||(derivative.same&&!derivative.badgeConflict&&trimMatch))&&Math.abs(m.mileageDelta)<=20000&&!m.capped&&m.reliability==="normal";
    trace?.({id:c.id,stage:close?"close_candidate":"directional_candidate",normalized,reasons:[
      ...resolvedNotes, ...(identity!=="direct"?["identity_not_direct"]:[]), ...(missingConfig?["configuration_unverified"]:[]), ...(body.unverified?["body_configuration_unverified"]:[]), ...(missingEngine?["engine_cylinders_unverified"]:[]), ...(pickupComparison.unverified?["confirmed_pickup_configuration_unverified",...pickupComparison.details]:[]),
      ...(adjacentEligible?["adjacent_year_same_documented_generation"]:yearGap!==0?["year_not_exact"]:[]), ...(!effectiveTrimMatch?[derivativeComparison?"provider_suffix_unverified":"trim_not_exact"]:[]),
      ...(Math.abs(m.mileageDelta)>20000?["mileage_gap_over_20000"]:[]), ...(m.capped?["mileage_capped"]:[]),
      ...(m.reliability!=="normal"?["mileage_not_normal"]:[]),
    ]});
    const notes=[identity==="direct"?"Direct identity":"Related trim/configuration",yearGap===0?"Same year":yearGap+" model year(s) away"];
    notes.push(...resolvedNotes);
    if(adjacentEligible)notes.push("Adjacent model year in the same documented generation, without a recorded refresh boundary; year weight reduced.");
    if(missingConfig)notes.push("Configuration not fully verified");
    if(m.capped)notes.push("Mileage correction capped");
    if(!c.included)notes.push("Additional eligible candidate");
    // Continuous mileage, year and quality weighting; do not invent a dollar trim/year adjustment.
    const weight=(identity==="direct"?1:.48)*(yearGap===0?1:yearGap===1?.65:.32)*
      (1/(1+Math.abs(m.mileageDelta)/25000))*(Math.min(100,c.qualityScore)/100)*
      (missingConfig ? .7 : 1)*(m.capped ? .3 : m.reliability==="caution" ? .5 : 1)*
      (c.included?1:.85);
    const peer:Peer={id:c.id,label:[c.year,c.model,candidateTrim].filter(Boolean).join(" "),...(derivativeExact?{resolvedTrim:[input.model,targetConfig.trim].filter(Boolean).join(" ")}:(canRecover||recoverFromGeneric)&&candidateTrim?{resolvedTrim:candidateTrim}:{}),sameConfiguration,derivativeRelevance:derivative?(derivativeExact?3:derivative.same&&!derivative.badgeConflict?2:derivative.badgeMatch&&!derivative.explicitConflict?1:0):undefined,price,weight,close,uncertain:!!missingConfig||identity==="near"||m.capped,yearGap,notes,adjustments:[],classification:close?"Direct":"Directional"};
    // A shared search ZIP is not evidence of a shared seller market.
    const region=reportedSellerCity(c)??"";
    const configuration=[details?.bodyType,details?.engine,details?.transmission,details?.cylinders].map(v=>String(v||"").trim().toLowerCase()).join("|");
    const observation:AdjustmentObservation={id:c.id,year:c.year,trim:exactTrim(corePowertrainTrim(candidateTrim,fuel,input.make)),region,drive:drive||"",fuel:fuel||"",configuration,mileage:c.mileage,price,eligible:!!region&&!!targetTrim&&!/^\d+$/.test(targetTrim)&&!!exactTrim(candidateTrim)&&!/^\d+$/.test(exactTrim(candidateTrim))&&!missingConfig&&!m.capped&&m.reliability==="normal"&&Math.abs(m.mileageDelta)<=40000&&c.qualityScore>=75&&drive===targetDrive&&fuel===targetFuel};
    const old=unique.get(key(c));
    if(!old||peer.weight>old.peer.weight||(peer.weight===old.peer.weight&&peer.price<old.peer.price)){
      if(old)trace?.({id:old.peer.id,stage:"duplicate_removed",reasons:["higher_weight_duplicate_retained"]});
      unique.set(key(c),{peer,selected:c.included,observation});
    } else trace?.({id:c.id,stage:"duplicate_removed",reasons:["higher_weight_or_earlier_duplicate_retained"]});
  }
  const allEntries=[...unique.values()].sort((a,b)=>a.peer.id.localeCompare(b.peer.id));
  const outliers=priceOutlierIds(allEntries.map(e=>e.peer));
  const entries=allEntries.filter(e=>!outliers.has(e.peer.id));
  for(const e of allEntries.filter(e=>outliers.has(e.peer.id)))trace?.({id:e.peer.id,stage:"robust_outlier",reasons:["robust_price_outlier","Retained in candidate listings for review; excluded from primary pricing."]});
  if(outliers.size)result.reasons.push(outliers.size+" unusually priced close listing(s) excluded from pricing; review condition, equipment and title before relying on them.");
  const observations=entries.map(e=>e.observation);
  for(const {peer,observation} of entries){
    if(peer.close&&peer.yearGap===0)continue;
    const adjustments=deriveAdjustments(observation,observations,input.year,targetTrim,!!generation);
    if(adjustments?.length){
      const delta=adjustments.reduce((sum,a)=>sum+a.amount,0);
      if(!positive(peer.price+delta)||Math.abs(delta)>peer.price*.25)continue;
      peer.price+=delta;peer.adjustments=adjustments;peer.classification=peer.close?"Direct":"Market-adjusted";
      if(!peer.close)peer.weight*=1.5;peer.uncertain=true;
      peer.notes.push(...adjustments.map(a=>a.dimension+" "+a.from+" → "+a.to+": "+(a.amount>=0?"+":"−")+"$"+Math.abs(a.amount).toLocaleString("en-US")+" ("+a.pairs+" matched pairs)"));
    }
  }
  // Check directional anomalies after applying defensible observed adjustments.
  // Exclude from central pricing, not from downside review or the candidate list.
  const directionalOutliers=directionalOutlierIds(entries.map(e=>e.peer));
  const pricingEntries=entries.filter(e=>!directionalOutliers.has(e.peer.id));
  for(const e of entries.filter(e=>directionalOutliers.has(e.peer.id)))trace?.({id:e.peer.id,stage:"robust_outlier",reasons:["directional_price_outlier","Isolated price anomaly relative to stable close peers; retained for manual review and downside stress."]});
  if(directionalOutliers.size)result.reasons.push(directionalOutliers.size+" isolated directional price anomaly/anomalies excluded from central pricing. Review condition, equipment and title; lower-price evidence remains in downside planning.");
  const peers=pricingEntries.map(e=>e.peer);
  if(!peers.length){result.reasons.push("No defensible direct or related pricing evidence; do not infer a retail price.");return result;}
  // A pile of weak observations cannot drown out a meaningful close-peer cohort.
  const uncappedPeers=peers.map(p=>({...p}));
  const rawPricePeers=[...uncappedPeers,...allEntries.filter(e=>outliers.has(e.peer.id)).map(e=>e.peer),...entries.filter(e=>directionalOutliers.has(e.peer.id)).map(e=>e.peer)];
  // Cap weaker *cohorts*, even when only one strongest derivative listing exists.
  // A lone distant match does not warrant high confidence; related rows remain context.
  const derivativePeers=peers.filter(p=>p.derivativeRelevance!==undefined);
  if(derivativePeers.length){
    const strongest=Math.max(...derivativePeers.map(p=>p.derivativeRelevance!));
    if(strongest>0){
      const anchor=derivativePeers.filter(p=>p.derivativeRelevance===strongest);
      const weak=derivativePeers.filter(p=>p.derivativeRelevance!<strongest);
      const anchorWeight=anchor.reduce((s,p)=>s+p.weight,0),weakWeight=weak.reduce((s,p)=>s+p.weight,0);
      const cap=anchorWeight*(anchor.length>=2?.65:1.0);
      if(weakWeight>cap)for(const p of weak){p.weight*=cap/weakWeight;p.notes.push("Less relevant derivative cohort influence capped");}
      result.reasons.push("Named derivative evidence prioritized over less specific or conflicting model grades; a single distant match remains provisional.");
    }
  }
  const matching=peers.filter(p=>p.sameConfiguration);
  const matchTotal=matching.reduce((s,p)=>s+p.weight,0), relatedTotal=peers.filter(p=>!p.sameConfiguration).reduce((s,p)=>s+p.weight,0);
  const relatedCap=matchTotal*(matching.length>=2?.65:1);
  if(matching.length>=1&&relatedTotal>relatedCap){for(const p of peers.filter(p=>!p.sameConfiguration)){p.weight*=relatedCap/relatedTotal;p.notes.push("Related configuration influence capped");}}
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
  // Confidence measures the quality/consistency of the evidence carrying the valuation.
  // Wider-market disagreement is separately measured and never silently removed from downside.
  const closePeers=peers.filter(p=>p.close);
  const closeEffective=closeTotal>0?closeTotal*closeTotal/closePeers.reduce((s,p)=>s+p.weight*p.weight,0):0;
  const closeMedian=closeCount?quantile(closePeers,.5):null;
  const closeSpread=closeMedian?(quantile(closePeers,.75)-quantile(closePeers,.25))/closeMedian:null;
  const closeFullSpread=closeMedian?(Math.max(...closePeers.map(p=>p.price))-Math.min(...closePeers.map(p=>p.price)))/closeMedian:null;
  const medianDivergence=closeMedian?Math.abs(median-closeMedian)/closeMedian:null;
  const variability:MarketVariability=peers.length<2?"Insufficient":
    outliers.size>0||directionalOutliers.size>0||fullSpread>.5||spread>.2||(medianDivergence??0)>.15?"High":
    fullSpread>.35||spread>.12||(medianDivergence??0)>.10?"Moderate":"Low";
  const confidence:Evidence=closeCount>=8&&closeEffective>=6&&closeWeight>=.8&&closeSpread!==null&&closeSpread<=.12&&closeFullSpread!==null&&closeFullSpread<=.35&&medianDivergence!==null&&medianDivergence<=.10?"High":
    closeCount>=4&&closeEffective>=3&&closeWeight>=.6&&closeSpread!==null&&closeSpread<=.2&&closeFullSpread!==null&&closeFullSpread<=.5&&medianDivergence!==null&&medianDivergence<=.15?"Medium":"Low";
  // For this increment only, retain the previous whole-cohort stress floor as a
  // safety baseline. This isolates confidence changes from range calibration.
  const previousConfidence:Evidence=closeCount>=8&&effective>=6&&closeWeight>=.8&&spread<=.12&&fullSpread<=.35?"High":
    closeCount>=4&&effective>=3&&closeWeight>=.6&&spread<=.2&&fullSpread<=.5?"Medium":"Low";
  const stressFor=(level:Evidence)=>level==="High"?.05:level==="Medium"?.10:.15;
  const stress=Math.max(stressFor(confidence),stressFor(previousConfidence),(outliers.size||directionalOutliers.size)?.15:0);
  result.diagnostics={closeEffectiveCount:Math.round(closeEffective*10)/10,closeWeightShare:closeWeight,closeCentralSpread:closeSpread,closeFullSpread,broadCentralSpread:spread,broadFullSpread:fullSpread,medianDivergence,variability,minimumResaleStress:stress};
  const retail=round(median*(1-discount));
  if(!positive(retail)){result.reasons.push("No usable adjusted asking-price estimate.");return result;}
  const observedLow=round(Math.min(quantile(peers,.1),quantile(uncappedPeers,.1),quantile(rawPricePeers,.1))*(1-discount)), observedHigh=round(Math.max(quantile(peers,.9),quantile(uncappedPeers,.9),quantile(rawPricePeers.filter(p=>!directionalOutliers.has(p.id)||p.price<=median),.9))*(1-discount));
  const stressLow=round(median*(1-stress)*(1-discount)), stressHigh=round(median*(1+stress)*(1-discount));
  const cohorts=observedTrimCohorts(input,peers);
  const trimLow=cohorts.length>=2?Math.min(...cohorts.map(c=>c.retail)):null;
  const trimHigh=cohorts.length>=2?Math.max(...cohorts.map(c=>c.retail)):null;
  const sufficientSpreadEvidence=peers.length>=3&&effective>=3;
  result.rangeDiagnostics={observedLow:sufficientSpreadEvidence?observedLow:null,observedHigh:sufficientSpreadEvidence?observedHigh:null,stressLow,stressHigh,trimLow,trimHigh,trimCohortCount:cohorts.length};
  result.retail=retail;result.median=round(median);
  result.low=Math.min(observedLow,stressLow,trimLow??Infinity,...entries.filter(e=>directionalOutliers.has(e.peer.id)&&e.peer.price<median).map(e=>round(e.peer.price*(1-discount))));
  result.high=Math.max(observedHigh,stressHigh,trimHigh??-Infinity);result.confidence=confidence;
  if(!sufficientSpreadEvidence)result.reasons.push("Too few effective listings to infer market dispersion; planning range includes policy stress, not a measured sale-price interval.");
  if(trimLow!==null&&(trimLow<Math.min(observedLow,stressLow)||trimHigh!>Math.max(observedHigh,stressHigh)))result.reasons.push("Planning range expanded to include supported unresolved trim scenarios; these are directional asking-price cohorts, not verified sale prices or trim premiums.");
  result.closeCount=closeCount;result.adjustedCount=peers.filter(p=>p.classification==="Market-adjusted").length;result.count=peers.length;result.effectiveCount=Math.round(effective*10)/10;
  result.extraCount=pricingEntries.filter(e=>!e.selected).length;
  result.peers=peers.sort((a,b)=>b.weight-a.weight||a.id.localeCompare(b.id));
  result.reasons.push("Weighted median of unique adjusted asking prices; same-year, closer-mileage and configuration-qualified direct peers carry more influence; documented equivalent adjacent years may qualify at reduced weight.", "Asking prices are not completed-sale values; range is an illustrative evidence stress band.");
  result.reasons.push("Pricing confidence uses the close-peer cohort’s effective size, price consistency and influence on the weighted estimate. Overall asking-price dispersion is reported separately.");
  if(confidence==="Low"&&closeCount>=4)result.reasons.push("Close-peer price consistency limits confidence; review price differences rather than automatically expanding the search.");
  if(variability==="High")result.reasons.push("High broader market price variability: verify why prices differ; downside evidence and conservative stress remain in force.");
  if(result.adjustedCount)result.reasons.push(result.adjustedCount+" listing(s) normalized with observed trim/year differences; matched asking-price evidence is not a sold-price premium. Adjusted peers remain lower-confidence than direct peers.");
  if(!closeCount)result.reasons.push("No configuration-qualified close pricing peers; estimate remains directional. Confirm exact trim and drivetrain, then seek same-year or documented equivalent adjacent-year listings near the subject mileage.");
  if(peers.some(p=>p.uncertain))result.reasons.push("Trim, drivetrain or adjustment uncertainty reduces influence; unresolved differences are not assigned an invented dollar premium.");
  if(result.extraCount)result.reasons.push(result.extraCount+" additional eligible candidate(s), not selected in 1.0, contributed to 2.0.");
  if(rejected)result.reasons.push(rejected+" candidate row(s) excluded by identity, data, quality or dealer-selection rules.");
  return result;
}

export function withMarketEstimate(input:EngineInput,estimate:MarketEstimate):EngineInput {
  // A dealer's explicit price override is honored by both engines, not silently overwritten.
  if(input.market.manualOverride)return input;
  return {...input,valuation:{...input.valuation,targetResaleUsed:estimate.retail??0},market:{
    count:estimate.count,closeCount:estimate.closeCount,confidence:estimate.confidence,provisional:estimate.confidence==="Low",
    variability:estimate.diagnostics?.variability,minimumResaleStress:estimate.diagnostics?.minimumResaleStress,
    low:estimate.low??undefined,high:estimate.high??undefined,median:estimate.retail??undefined,
  }};
}
