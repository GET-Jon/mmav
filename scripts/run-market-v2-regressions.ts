import assert from "node:assert/strict";
import { estimateMarket, withMarketEstimate, type MarketInput } from "../lib/decision-engine/market-v2";
import { defaultAssumptions } from "../lib/assumptions";
import { evaluateV2, type EngineInput } from "../lib/decision-engine/v2";
import { calculateCompSummary } from "../lib/comps";
import { canAutoAdvanceAfterSearch, canRequestVerdict } from "../lib/decision-engine/market-navigation";
import { pricingMarketScope } from "../lib/decision-engine/search-coverage";
import { retrievalCenter, reportedSellerCity } from "../lib/decision-engine/seller-geography";
import type { MarketComp } from "../types/comps";
const comp=(id:string,overrides:Partial<MarketComp>={}):MarketComp=>({id,included:true,source:"MarketCheck/API",distance:20,year:2019,model:"Lexus RX",trim:"350",mileage:85000,askingPrice:28000,qualityScore:90,equivalenceTier:"direct",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD"},...overrides});
const input:MarketInput={comps:[],year:2019,mileage:85000,fuel:"Gasoline",drive:"FWD",trim:"350",assumptions:defaultAssumptions};
const run=(comps:MarketComp[],patch:Partial<MarketInput>={})=>estimateMarket({...input,comps,...patch});
const close=Array.from({length:8},(_,i)=>comp("close"+i,{askingPrice:27500+i*100}));
assert.equal(run(close).confidence,"High");
const related=Array.from({length:30},(_,i)=>comp("related"+i,{year:2021,askingPrice:50000,mileage:50000,equivalenceTier:"near",included:false,autoIncludeEligible:true}));
const mixed=run([...close,...related]);
assert.ok(mixed.retail!<30000,"Many weaker expensive comps cannot overwhelm close pricing peers");
assert.equal(mixed.extraCount,30);
// Broader disagreement no longer falsely downgrades dominant, coherent close evidence.
assert.equal(mixed.confidence,"High");
assert.equal(mixed.diagnostics?.variability,"High");
assert.equal(mixed.diagnostics?.minimumResaleStress,.15);
assert.ok(mixed.low!<=mixed.retail!*.85+100,"Broad disagreement must retain downside stress");
const deal:EngineInput={valuation:{currentBid:1000,targetResaleUsed:0,targetProfit:0,totalRiskPoints:0,costs:{auctionFee:300,transport:200,recon:0,detailAdmin:300,generalRiskReserve:0,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}},market:{count:0,confidence:"None"},condition:{status:"clear",reviewed:true,materialRisk:false,riskGrade:"Low"},dealerFit:90};
const highRisk=evaluateV2(withMarketEstimate(deal,mixed));
assert.ok(highRisk.conditional,"High broader variability must not receive an unconditional pursuit verdict");
assert.equal(highRisk.verdict,"Worth investigating — verify market variability");
assert.ok(highRisk.nextActions.some(a=>a.includes("broad market price disagreement")));
assert.equal(evaluateV2(withMarketEstimate(deal,run(close))).verdict,"Worth pursuing");
assert.equal(run(close.slice(0,2)).confidence,"Low");
assert.equal(run(close.slice(0,1)).diagnostics?.variability,"Insufficient");
const dispersed=close.map((c,i)=>({...c,askingPrice:i<4?18000:40000}));
assert.equal(run(dispersed).confidence,"Low","Disagreement within the close cohort still reduces valuation confidence");
const strongerBroad=Array.from({length:40},(_,i)=>comp("broad"+i,{askingPrice:50000+i*100,equivalenceTier:"near",included:false,autoIncludeEligible:true}));
const diluted=run([...close,...strongerBroad]);
assert.ok(diluted.confidence!=="High","A broader cohort with substantial influence cannot establish high confidence");
assert.equal(diluted.diagnostics?.variability,"High");

assert.equal(run([comp("reject",{equivalenceTier:"reject",dealerDecision:"include"})]).retail,null);
assert.equal(run([comp("hybrid",{marketCheckDetails:{fuelType:"Hybrid",drivetrain:"FWD"}})]).retail,null);
assert.equal(run([comp("awd",{marketCheckDetails:{fuelType:"Gasoline",drivetrain:"AWD"}})]).retail,null);
assert.equal(run([comp("excluded",{dealerDecision:"exclude"})]).retail,null);
assert.equal(run([comp("wild",{mileage:250000})]).retail,null);
assert.equal(run([comp("broken",{askingPrice:NaN})]).retail,null);
assert.equal(run([comp("old",{year:2015})]).retail,null);
const vin="2T2ZZMCA9KC140285";
assert.equal(run([comp("a",{marketCheckDetails:{vin}}),comp("b",{marketCheckDetails:{vin}})]).count,1);
assert.equal(run([comp("a",{marketCheckDetails:{vin},dealerDecision:"exclude"}),comp("b",{marketCheckDetails:{vin}})]).count,0);
assert.equal(run(close,{trim:"350 Base/F Sport"}).confidence,"Low");
assert.equal(run(close,{drive:"4x2"}).confidence,"Low");
// Four visible rows from Jon's screenshot only; not the full 52-listing live dataset.
const lexus=[comp("1",{year:2019,askingPrice:29288,mileage:93283}),comp("2",{year:2018,askingPrice:26014,mileage:92947}),comp("3",{year:2019,askingPrice:24499,mileage:123380}),comp("4",{year:2021,askingPrice:34390,mileage:78263})].map(c=>({...c,equivalenceTier:"near" as const}));
const result=run(lexus,{trim:"350 Base/F Sport",drive:"4x2"});
assert.equal(result.confidence,"Low");assert.equal(result.closeCount,0);assert.equal(result.count,4);
assert.ok(result.retail!>0&&result.low!<result.retail!&&result.high!>result.retail!);
const a=calculateCompSummary({comps:lexus,targetMileage:85000,targetYear:2019,assumptions:defaultAssumptions});
console.log("Lexus partial screenshot replay (not live data):",JSON.stringify({legacy:a.fastSaleTarget,weighted:result.retail,low:result.low,high:result.high,confidence:result.confidence,weights:result.peers.map(p=>({id:p.id,weight:p.weight}))}));
assert.deepEqual(run([...lexus].reverse(),{trim:"350 Base/F Sport",drive:"4x2"}),result);
const mockInput={valuation:{targetResaleUsed:12345},market:{manualOverride:true}} as Parameters<typeof withMarketEstimate>[0];
assert.equal(withMarketEstimate(mockInput,result),mockInput);
console.log("Market v2 regressions passed.");

// Matched same-market listing cohorts: 2020 Base -> 2019 Base -> 2019 F Sport.
const cohort=(year:number,trim:string,ask:number,region="Charleston")=>Array.from({length:4},(_,i)=>comp(year+trim+region+i,{year,trim,region,regionZip:"29412",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD",city:region,state:region==="Atlanta"?"GA":"SC"},askingPrice:ask+i*100,mileage:85000+i*1000,equivalenceTier:year===2019&&trim==="350 F Sport"?"direct":"near"}));
const groups=[...cohort(2020,"350 Base",30000),...cohort(2019,"350 Base",27000),...cohort(2019,"350 F Sport",29000)];
const subject={make:"Lexus",model:"RX",trim:"350 F Sport"};
const learned=run(groups,subject);
const both=learned.peers.find(p=>p.id==="2020350 BaseCharleston0")!;
assert.equal(both.classification,"Market-adjusted");
assert.deepEqual(both.adjustments.map(a=>[a.dimension,a.amount]),[["year",-3000],["trim",2000]]);
assert.equal(both.price,29000);
assert.equal(learned.adjustedCount,8);
assert.equal(run(groups,{...subject,trim:"350 Base/F Sport"}).adjustedCount,0);
assert.equal(run(groups.filter(c=>c.year!==2019||c.trim!=="350 Base"),subject).adjustedCount,0);
assert.equal(run([...cohort(2020,"350 Base",30000,"Atlanta"),...cohort(2019,"350 Base",27000),...cohort(2019,"350 F Sport",29000)],subject).peers.filter(p=>p.id.startsWith("2020")&&p.classification==="Market-adjusted").length,0);
const unstable=groups.map(c=>c.year===2019&&c.trim==="350 Base"&&c.id.endsWith("3")?{...c,askingPrice:39000}:c);
assert.equal(run(unstable,subject).peers.find(p=>p.id==="2020350 BaseCharleston0")!.classification,"Directional");
assert.equal(run([...groups,...cohort(2023,"350 F Sport",42000)],{...subject,year:2021}).peers.some(p=>p.id.startsWith("2023")),false);
assert.deepEqual(run([...groups].reverse(),subject),learned);
// The search center can retrieve listings from unrelated seller cities. Do not
// learn a trim/year premium from coincidental differences in geography.
const farSeller=groups.map(c=>c.year===2020?{...c,marketCheckDetails:{...c.marketCheckDetails,city:"Atlanta",state:"GA"}}:c);
assert.equal(run(farSeller,subject).peers.filter(p=>p.id.startsWith("2020")&&p.classification==="Market-adjusted").length,0);
const missingSeller=groups.map(c=>({...c,marketCheckDetails:{...c.marketCheckDetails,city:null,state:null}}));
assert.equal(run(missingSeller,subject).adjustedCount,0);
const multipleSearchCenters=groups.map((c,i)=>({...c,regionZip:String(29410+i),region:"Search "+i}));
assert.deepEqual(run(multipleSearchCenters,subject),learned,"Same seller city, differing search centers must not prevent a defensible matched adjustment");
const commonSearch=close.map((c,i)=>({...c,regionZip:"29412",region:"Charleston",marketCheckDetails:{...c.marketCheckDetails,city:i<4?"Charleston":"Savannah",state:i<4?"SC":"GA"}}));
assert.equal(pricingMarketScope({...input,comps:commonSearch},run(commonSearch)).closeMarketCount,2);
const unknownSeller=close.map(c=>({...c,regionZip:"29412",region:"Charleston"}));
assert.match(pricingMarketScope({...input,comps:unknownSeller},run(unknownSeller)).description,/unverified/);
assert.equal(pricingMarketScope({...input,comps:unknownSeller},run(unknownSeller)).unknownLocationCount,8);
const mixedLocations=commonSearch.map((c,i)=>i>=5?{...c,marketCheckDetails:{...c.marketCheckDetails,city:null}}:c);
assert.equal(pricingMarketScope({...input,comps:mixedLocations},run(mixedLocations)).unknownLocationCount,3);
assert.match(pricingMarketScope({...input,comps:mixedLocations},run(mixedLocations)).description,/3 close peer/);
assert.equal(retrievalCenter(commonSearch[0]),"29412");
assert.equal(retrievalCenter({...commonSearch[0],source:"Auto.dev"}),null);
assert.equal(reportedSellerCity({...commonSearch[0],marketCheckDetails:{city:"National",state:"SC"}}),null);
console.log("Seller geography: retrieval/seller distinction, unknown locations, and matched-adjustment safeguards passed.");
// Navigation reflects work actually in progress, not optional recommendations.
assert.equal(canRequestVerdict(false,false),true);
assert.equal(canRequestVerdict(true,false),false);
assert.equal(canRequestVerdict(false,true),false);
const settled={handedOff:false,automaticPassFinished:false,refinementTracking:false,needsCrossCheck:false};
assert.equal(canAutoAdvanceAfterSearch(settled),true);
assert.equal(canAutoAdvanceAfterSearch({...settled,needsCrossCheck:true}),false);
const automatic={...settled,handedOff:true,automaticPassFinished:true,lastSearch:{origin:"automatic" as const,status:"improved" as const}};
assert.equal(canAutoAdvanceAfterSearch(automatic),true,"Completed automatic improvement may advance when the other evidence gates allow");
assert.equal(canAutoAdvanceAfterSearch({...automatic,refinementTracking:true}),false);
assert.equal(canAutoAdvanceAfterSearch({...automatic,needsCrossCheck:true}),false);
assert.equal(canAutoAdvanceAfterSearch({...automatic,lastSearch:{origin:"automatic",status:"failed"}}),false);
assert.equal(canAutoAdvanceAfterSearch({...automatic,lastSearch:{origin:"manual",status:"improved"}}),false);
assert.equal(canAutoAdvanceAfterSearch({...automatic,lastSearch:undefined}),false);
assert.equal(canAutoAdvanceAfterSearch({...automatic,automaticPassFinished:false}),false);
console.log("Market navigation: optional cross-check, completed automatic refinement, manual and failed search safeguards passed.");


console.log("Matched trim and year adjustments:",JSON.stringify({adjusted:learned.adjustedCount,retail:learned.retail,example:both.adjustments}));
// Range sources are distinct; sparse data cannot establish empirical dispersion.
assert.equal(run(close.slice(0,1)).rangeDiagnostics?.observedLow,null);
assert.equal(run(close).rangeDiagnostics?.trimLow,null);
assert.ok(run(close).rangeDiagnostics!.observedLow!>run(close).low!);
const generic=[...cohort(2019,"XL",27000),...cohort(2019,"Limited",41000),...Array.from({length:60},(_,i)=>comp("volume"+i,{trim:"XLT",askingPrice:28000,equivalenceTier:"near"}))];
const unknown=run(generic,{trim:"F Series"});
assert.equal(unknown.rangeDiagnostics?.trimCohortCount,3);
assert.ok(unknown.high!>=unknown.rangeDiagnostics!.trimHigh!);
assert.ok(unknown.rangeDiagnostics!.trimHigh!>Math.max(unknown.rangeDiagnostics!.observedHigh!,unknown.rangeDiagnostics!.stressHigh));
assert.equal(run(generic,{trim:"XLT"}).rangeDiagnostics?.trimLow,null);
assert.equal(run(generic.filter(c=>c.trim==="XLT"),{trim:"F Series"}).rangeDiagnostics?.trimLow,null);
assert.equal(run(generic.map(c=>c.trim==="Limited"?{...c,dealerDecision:"exclude"}:c),{trim:"F Series"}).rangeDiagnostics?.trimCohortCount,2);
assert.deepEqual(run([...generic].reverse(),{trim:"F Series"}),unknown);

// Documented 2019 CR-V configurations: support core EX-L and FWD while preserving unknown equipment.
const honda={make:"Honda",model:"CR-V",year:2019,trim:"EX-L/EX-L Navi",drive:"2WD"};
const hondaComp=(id:string,patch:Partial<MarketComp>={})=>comp(id,{model:"Honda CR-V",trim:"EX-L",equivalenceTier:"near",equivalenceReasons:["drivetrain specificity incomplete: 2wd vs fwd"],...patch});
const hc=hondaComp("crv");
const inferred=run([hc],honda);
assert.equal(inferred.closeCount,1);
assert.ok(inferred.peers[0].notes.some(n=>n.includes("FWD inferred")));
assert.ok(inferred.reasons.some(n=>n.includes("navigation equipment remains unverified")));
assert.equal(hc.equivalenceTier,"near");
assert.equal(run([hc],{...honda,year:2018}).closeCount,0);
assert.equal(run([hc],{...honda,make:"Other"}).closeCount,0);
assert.equal(run([hc],{...honda,trim:"EX-L/Touring"}).closeCount,0);
assert.equal(run([hc],{...honda,drive:"FWD/AWD"}).closeCount,0);
assert.equal(run([hondaComp("awd",{marketCheckDetails:{fuelType:"Gasoline",drivetrain:"AWD"}})],honda).count,0);
assert.equal(run([hondaComp("wrong-trim",{trim:"Touring"})],honda).closeCount,0);
assert.equal(run([hondaComp("unknown-reason",{equivalenceReasons:[]})],honda).closeCount,0);
assert.equal(run([hondaComp("other-reason",{equivalenceReasons:["drivetrain specificity incomplete: 2wd vs fwd","engine family differs"]})],honda).count,0);
assert.equal(run([hondaComp("excluded",{dealerDecision:"exclude"})],honda).count,0);
assert.equal(run([hondaComp("supporting",{equivalenceTier:"supporting"})],honda).count,0);
assert.equal(run([hondaComp("wrong-model",{model:"Honda Civic"})],honda).closeCount,0);
assert.equal(run([hondaComp("ineligible",{included:false,autoIncludeEligible:false})],honda).count,0);
assert.equal(run([hondaComp("far",{mileage:120000})],honda).closeCount,0);
console.log("Documented configuration resolution safeguards passed.");

// Velar-style regression: abbreviated structured label versus original listing title.
const trimBase={make:"Land Rover",model:"Range Rover Velar",trim:"R-Dynamic SE",drive:"AWD",cylinders:4};
const titleComp=(id:string,heading:string,cylinders:number,extra:Partial<MarketComp>={}):MarketComp=>comp(id,{model:"Range Rover Velar",trim:"SE",equivalenceTier:"near",equivalenceReasons:["variant differs or is incomplete: r dynamic se vs se"],marketCheckDetails:{heading,cylinders,fuelType:"Gasoline",drivetrain:"AWD"},...extra});
const recovered=run([
 titleComp("title-a","2019 Land Rover Range Rover Velar P250 R-Dynamic SE",4),
 titleComp("title-b","2019 Range Rover Velar SE R-Dynamic SUV",4),
 titleComp("conflicting-engine","2019 Range Rover Velar P380 R-Dynamic SE",6),
 titleComp("not-a-trim","2019 Range Rover Velar SE R-Dynamic SE style",4),
 titleComp("hard-conflict","2019 Range Rover Velar R-Dynamic SE",4,{equivalenceTier:"supporting"}),
],trimBase);
assert.equal(recovered.closeCount,2);
assert.ok(recovered.peers.filter(p=>p.close).every(p=>p.resolvedTrim==="R-Dynamic SE"));
assert.ok(!recovered.peers.some(p=>p.id==="conflicting-engine"||p.id==="hard-conflict"));
assert.equal(recovered.confidence,"Low");
assert.ok(recovered.diagnostics!.closeWeightShare>=1/1.65-1e-9);
console.log("Listing-title recovery, conflicting-engine exclusion and directional-weight cap passed.");

// Manufacturer-backed scope: 2019 Camry FWD is the unique 2WD configuration;
// do not upgrade ambiguous 2WD on a model/year without a registered fact.
const camryBase={make:"Toyota",model:"Camry",year:2019,trim:"XSE",drive:"2wd",cylinders:4};
const camryComp=(id:string,patch:Partial<MarketComp>={}):MarketComp=>comp(id,{model:"Toyota Camry",trim:"XSE",equivalenceTier:"near",equivalenceReasons:["drivetrain specificity incomplete: 2wd vs fwd"],marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD",cylinders:4},...patch});
const camryPeers=Array.from({length:9},(_,i)=>camryComp("camry"+i,{askingPrice:18000+i*100}));
const camryResult=run([...camryPeers,camryComp("v6",{marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD",cylinders:6}}),camryComp("other-reason",{equivalenceReasons:["drivetrain specificity incomplete: 2wd vs fwd","transmission differs"]}),camryComp("unknown-engine",{marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD"}})],camryBase);
assert.equal(camryResult.closeCount,9);
assert.ok(!camryResult.peers.some(p=>p.id==="v6"||p.id==="other-reason"));
assert.ok(!camryResult.peers.find(p=>p.id==="unknown-engine")?.close);
assert.equal(run(camryPeers.map(c=>({...c,year:2020})),{...camryBase,year:2020}).closeCount,0);
assert.equal(run(camryPeers.map(c=>({...c,model:"Toyota Tacoma"})),{...camryBase,model:"Tacoma"}).closeCount,0);
assert.equal(run([camryComp("excluded",{dealerDecision:"exclude"})],camryBase).count,0);
console.log("Camry documented drivetrain recovery, year scope, engine and exclusion safeguards passed.");

// Provider naming can be reconciled only when core configuration is independently aligned.
const derivativeComp=comp("derivative",{model:"BMW 3 Series",trim:"320i",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"AWD",cylinders:4}});
const derivativeInput={make:"BMW",model:"320i",drive:"AWD",cylinders:4,trim:"xDrive"};
assert.equal(run([derivativeComp],derivativeInput).closeCount,1);
const suffix=run([derivativeComp],{...derivativeInput,trim:"xDrive SA"});
assert.equal(suffix.closeCount,0);
assert.ok(suffix.peers[0].notes.some(n=>n.includes('suffix "SA" is unverified')));
assert.equal(run([{...derivativeComp,trim:"M Sport"}],derivativeInput).closeCount,0);
assert.equal(run([{...derivativeComp,marketCheckDetails:{fuelType:"Gasoline",drivetrain:"RWD",cylinders:4}}],derivativeInput).count,0);

const configuredTruck=comp("truck",{model:"Ford F-150",trim:"XLT",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"4WD",cylinders:8,heading:"2019 Ford F-150 XLT SuperCrew 5.5 ft bed"}});
const truckInput={make:"Ford",model:"F-150",trim:"XLT",drive:"4WD",cylinders:8,confirmedConfiguration:{trim:"XLT",cab:"crew",bed:"5.5"}};
assert.equal(run([configuredTruck],truckInput).closeCount,1);
assert.equal(run([configuredTruck],{...truckInput,confirmedConfiguration:{...truckInput.confirmedConfiguration,cab:"regular"}}).count,0);
assert.equal(run([configuredTruck],{...truckInput,confirmedConfiguration:{...truckInput.confirmedConfiguration,bed:"8"}}).count,0);
assert.equal(run([{...configuredTruck,marketCheckDetails:{...configuredTruck.marketCheckDetails,heading:"Ford F-150 XLT"}}],truckInput).closeCount,0);
assert.equal(run([{...configuredTruck,trim:"XL"}],truckInput).closeCount,0);
assert.equal(run([{...configuredTruck,dealerDecision:"exclude"}],truckInput).count,0);
console.log("Dealer-confirmed pickup configuration safeguards passed.");

// Audit detail must describe the actual mismatch and preserve the input's source.
import { compareConfirmedPickupConfiguration, configurationSources } from "../lib/decision-engine/confirmed-configuration";
const audit=compareConfirmedPickupConfiguration({cab:"regular",bed:"6"},configuredTruck);
assert.ok(audit.conflict);
assert.ok(audit.details.some(d=>d.includes("Regular cab")&&d.includes("Crew cab")));
assert.ok(audit.details.some(d=>d.includes("6 ft")&&d.includes("5.5 ft")));
const beforeConfig={trim:"",cab:"",bed:"",cylinders:"8",drivetrain:"4WD"};
const afterConfig={...beforeConfig,cab:"regular",bed:"6"};
assert.deepEqual(configurationSources(beforeConfig,afterConfig),{trim:"unknown",cab:"dealer-confirmed",bed:"dealer-confirmed",cylinders:"reported",drivetrain:"reported"});
assert.equal(configurationSources(afterConfig,{...afterConfig,cab:""},configurationSources(beforeConfig,afterConfig)).cab,"unknown");
const reportedHybrid={trim:"XLE HV",cab:"",bed:"",cylinders:"4",drivetrain:"4wd"};
assert.deepEqual(configurationSources(reportedHybrid,reportedHybrid,{},false,true,["trim"]),{trim:"dealer-confirmed",cab:"unknown",bed:"unknown",cylinders:"reported",drivetrain:"reported"});
const repeated=configurationSources(reportedHybrid,reportedHybrid,{},false,true,["trim"]);
assert.deepEqual(configurationSources(reportedHybrid,reportedHybrid,repeated,true,true,["trim"]),repeated);
assert.equal(configurationSources(reportedHybrid,{...reportedHybrid,trim:""},repeated,true,true,["trim"]).trim,"unknown");
const manualFuelBefore={...beforeConfig,fuelType:""};
const manualFuelAfter={...manualFuelBefore,fuelType:"gasoline"};
assert.equal(configurationSources(manualFuelBefore,manualFuelAfter,{},false,false).fuelType,"dealer-confirmed");
assert.equal(configurationSources(manualFuelAfter,{...manualFuelAfter,fuelType:""},configurationSources(manualFuelBefore,manualFuelAfter,{},false,false),true,false).fuelType,"unknown");
assert.equal(configurationSources({...reportedHybrid,fuelType:"hybrid"},{...reportedHybrid,fuelType:"hybrid"}, {},false,true).fuelType,"reported");
console.log("Configuration provenance, unchanged confirmation and mismatch explanations passed.");

// Shared propulsion safeguards across manufacturers and provider representations.
import { resolvePowertrain, canonicalFuelType } from "../lib/marketcheck/vehicle-identity";
import { evaluateVehicleEquivalence } from "../lib/marketcheck/vehicle-equivalence";
assert.equal(resolvePowertrain({make:"Toyota",model:"RAV4",trim:"XLE HV",fuelType:"Gasoline"}).fuel,"hybrid");
assert.equal(resolvePowertrain({make:"Lexus",model:"RX",trim:"HV",fuelType:"Gasoline"}).fuel,"hybrid");
assert.equal(resolvePowertrain({make:"Honda",model:"CR-V",fuelType:"Gasoline",secondaryFuel:"Electric",electrificationLevel:"HEV (Hybrid Electric Vehicle) - Level Unknown"}).fuel,"hybrid");
assert.equal(resolvePowertrain({make:"Volvo",model:"XC60",fuelType:"Gasoline",electrificationLevel:"MHEV (Mild Hybrid Electric Vehicle)"}).fuel,"mild hybrid");
assert.equal(resolvePowertrain({make:"BMW",model:"330e",fuelType:"Gasoline",electrificationLevel:"PHEV (Plug-in Hybrid Electric Vehicle)"}).fuel,"plug-in hybrid");
assert.equal(resolvePowertrain({make:"Hyundai",model:"Ioniq 5",fuelType:"Electric",electrificationLevel:"BEV (Battery Electric Vehicle)"}).fuel,"electric");
assert.equal(resolvePowertrain({fuelType:"Hydrogen",electrificationLevel:"FCEV (Fuel Cell Electric Vehicle)"}).fuel,"fuel cell");
assert.equal(resolvePowertrain({fuelType:"Gasoline",secondaryFuel:"Electric"}).unverified,true);
assert.equal(resolvePowertrain({fuelType:"Gasoline / Electric"}).unverified,true);
assert.equal(resolvePowertrain({fuelType:"Gasoline",heading:"Honda CR-V Hybrid"}).unverified,true);
assert.equal(resolvePowertrain({fuelType:"Hybrid",electrificationLevel:"PHEV"}).unverified,true);
assert.equal(resolvePowertrain({make:"Ford",model:"F-150",trim:"HV",fuelType:"Gasoline"}).fuel,"gasoline");
assert.equal(canonicalFuelType("Hybrid Electric Vehicle"),"hybrid");
const hybridSubject={year:2020,make:"Toyota",model:"RAV4",trim:"XLE HV",fuelType:"Gasoline",drivetrain:"AWD"};
assert.equal(evaluateVehicleEquivalence({target:hybridSubject,candidate:{...hybridSubject,trim:"XLE",fuelType:"Hybrid"}}).tier,"direct");
assert.equal(evaluateVehicleEquivalence({target:hybridSubject,candidate:{...hybridSubject,trim:"XLE",fuelType:"Gasoline"}}).tier,"reject");
const hybridComp=(id:string,fuelType:string,heading?:string)=>comp(id,{year:2020,model:"RAV4",trim:"XLE",mileage:61000,marketCheckDetails:{fuelType,heading,drivetrain:"AWD"}});
const hybridMarket=run([hybridComp("hev","Hybrid"),hybridComp("ice","Gasoline"),hybridComp("unknown",""),hybridComp("title","Gasoline","Toyota RAV4 Hybrid XLE"),hybridComp("phev","PHEV")],{make:"Toyota",model:"RAV4",year:2020,mileage:60000,trim:"XLE HV",fuel:"Gasoline",drive:"AWD"});
assert.equal(hybridMarket.count,1);assert.equal(hybridMarket.closeCount,1);
console.log("Cross-manufacturer powertrain and valuation isolation safeguards passed.");

// Generic trim recovery is evidence, not automatic verification.
import { recoverGenericConfiguration } from "../lib/decision-engine/configuration-resolution";
assert.equal(recoverGenericConfiguration("Performance","Base","2020 Tesla Model 3 Performance AWD","Model 3"),"Performance");
assert.equal(recoverGenericConfiguration("Performance","Base","2020 Tesla Model 3 Long Range AWD","Model 3"),"Long Range");
assert.equal(recoverGenericConfiguration("Performance","Base","2020 Tesla Model 3 Performance package","Model 3"),null);
assert.equal(recoverGenericConfiguration("Performance","Long Range","2020 Tesla Model 3 Performance","Model 3"),null);
assert.equal(recoverGenericConfiguration("P300","Base","2019 Range Rover Velar P300","Range Rover Velar"),"P300");
assert.equal(recoverGenericConfiguration("Premium Plus","Base","2019 Audi A4 Premium Plus","A4"),"Premium Plus");
const evComp=(id:string,trim:string,heading:string,price=22000)=>comp(id,{year:2021,model:"Model 3",trim,mileage:100000,askingPrice:price,marketCheckDetails:{fuelType:"Electric",drivetrain:"AWD",heading}});
const evInput={make:"Tesla",model:"Model 3",year:2021,mileage:100000,trim:"Performance",fuel:"Electric",drive:"AWD",confirmedConfiguration:{trim:"Performance"}};
const inferredEV=run([evComp("generic","Base","2021 Tesla Model 3 Performance AWD")],evInput);
assert.equal(inferredEV.closeCount,0);
assert.equal(inferredEV.peers[0].sameConfiguration,true);
assert.equal(inferredEV.peers[0].resolvedTrim,"Performance");
const evCohort=run([evComp("a","Performance","2021 Tesla Model 3 Performance"),evComp("b","Performance","2021 Tesla Model 3 Performance"),...Array.from({length:40},(_,i)=>evComp("related"+i,"Long Range","2021 Tesla Model 3 Long Range",40000))],evInput);
assert.ok(evCohort.retail!<30000);
assert.equal(evCohort.closeCount,2);
console.log("Shared generic-grade recovery and configuration cohort safeguards passed.");

// A named derivative may be split across provider fields. Abundant weaker
// listings must never outweigh the most relevant reported configuration.
import { derivativeRelation, namedDerivative } from "../lib/marketcheck/model-derivative";
import { buildTargetedDiscoveryQueries } from "../lib/autodev/discovery-models";
const bmw={make:"BMW",model:"335i",trim:"xDrive GT"};
const gt={make:"BMW",model:"3 Series",trim:"335i",heading:"Used 2015 BMW 3 Series Gran Turismo"};
assert.equal(derivativeRelation(bmw,gt)?.exact,true);
assert.equal(derivativeRelation(bmw,{...gt,trim:"328i"})?.badgeConflict,true);
assert.equal(derivativeRelation(bmw,{...gt,heading:"BMW 3 Series sedan"})?.exact,false);
assert.equal(namedDerivative({make:"Ford",model:"Mustang",trim:"GT"}),null);
assert.equal(namedDerivative({make:"Audi",model:"A5 Sportback",trim:"Premium Plus"})?.kind,"sportback");
assert.equal(buildTargetedDiscoveryQueries(bmw)[0].model,"3 Series Gran Turismo");
assert.equal(buildTargetedDiscoveryQueries({make:"Audi",model:"A5",trim:"Premium Plus Sportback"})[0].model,"A5 Sportback");
const bmwInput={...bmw,year:2015,mileage:65000,fuel:"gasoline",drive:"AWD",cylinders:6};
const gtComp=comp("gt",{year:2015,model:"3 Series",trim:"335i",mileage:112109,askingPrice:11457,equivalenceTier:"near",equivalenceReasons:["variant differs or is incomplete: 335i gt vs gt"],marketCheckDetails:{heading:gt.heading,fuelType:"Gasoline",drivetrain:"AWD",cylinders:6}});
const weakBmw=Array.from({length:30},(_,i)=>comp("weak"+i,{year:2015,model:"3 Series",trim:"328i xDrive",mileage:65000,askingPrice:25000,equivalenceTier:"near",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"AWD"}}));
const gtMarket=run([gtComp,...weakBmw],bmwInput);
assert.equal(gtMarket.closeCount,0);
assert.equal(gtMarket.confidence,"Low");
assert.equal(gtMarket.peers.find(p=>p.id==="gt")?.sameConfiguration,true);
assert.ok(gtMarket.peers.filter(p=>p.id!=="gt").reduce((s,p)=>s+p.weight,0)<=gtMarket.peers.find(p=>p.id==="gt")!.weight+1e-9);
assert.equal(run([{...gtComp,mileage:65000}],bmwInput).closeCount,1);
assert.equal(run([{...gtComp,mileage:65000,marketCheckDetails:{...gtComp.marketCheckDetails,cylinders:4}}],bmwInput).closeCount,0);
console.log("Named derivative cross-field identity and sparse cohort safeguards passed.");

// Captured benchmark #15: direct identity already verified before pricing;
// dealer-confirmed trim must be evaluated after derivative reconciliation.
const confirmedGtInput={...bmwInput,mileage:85000,confirmedConfiguration:{trim:"xDrive GT"}};
const directGt={...gtComp,equivalenceTier:"direct" as const,equivalenceReasons:["Named derivative and engine badge aligned across reported fields"]};
const confirmedGt=run([directGt,...weakBmw],confirmedGtInput);
assert.equal(confirmedGt.peers.find(p=>p.id==="gt")?.sameConfiguration,true);
assert.equal(confirmedGt.peers.find(p=>p.id==="gt")?.resolvedTrim,"335i xDrive GT");
assert.ok(!confirmedGt.peers.find(p=>p.id==="gt")?.notes.some(n=>n.includes("suffix")||n.includes("Dealer-confirmed subject trim differs")));
assert.equal(confirmedGt.closeCount,0,"Mileage gap still prevents close qualification");
assert.equal(run([{...directGt,mileage:85000}],confirmedGtInput).closeCount,1);
assert.equal(run([{...directGt,mileage:85000,trim:"328i"}],confirmedGtInput).closeCount,0);
console.log("Confirmed subject and pre-qualified named derivative reconciliation passed.");

// Provider provenance is not an identity conflict; unknown engine remains provisional.
const sourceReason="independently sourced Auto.dev retail listing";
const driveReason="drivetrain specificity incomplete: 2wd vs fwd";
const providerCamry=camryComp("provider",{source:"Auto.dev",equivalenceReasons:[driveReason,sourceReason]});
assert.equal(run([providerCamry],camryBase).closeCount,1);
assert.equal(run([{...providerCamry,marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD"}}],camryBase).closeCount,0);
assert.equal(run([{...providerCamry,equivalenceReasons:[driveReason,sourceReason,"transmission differs"]}],camryBase).count,0);
assert.equal(run([{...providerCamry,equivalenceTier:"direct",marketCheckDetails:{fuelType:"Gasoline",drivetrain:"FWD"}}],camryBase).closeCount,0);
