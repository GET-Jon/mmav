import { configurationSearchScope, needsConfigurationSearch, recommendCompSearchAction, type CompSearchOrchestrationInput } from "./comp-search-orchestration";

const base: CompSearchOrchestrationInput = {
  includedCount:11,primaryCompCount:0,confidence:"Low",returnedListings:42,usableListings:20,
  modelMismatchCount:0,qualityBelowThresholdCount:0,generationMismatchCount:0,
  regionsSearched:4,unsearchedExpansionMarkets:3,hasTaxonomyFallback:false,
  trimRelaxed:false,nationalDiscoveryAttempted:false,nationalDiscoveryTotal:0,nationalRecommendedMarkets:0,
};
export function assertCompSearchIntelligenceRegressionCases() {
  const cases: Array<[string,CompSearchOrchestrationInput,string]> = [
    ["11 related listings but zero close peers still warrants national search",base,"national-discovery"],
    ["4 close peers with sufficient confidence can finish",{...base,primaryCompCount:4,confidence:"Medium"},"complete"],
    ["Discovered national markets take precedence over generic expansion",{...base,nationalDiscoveryAttempted:true,nationalRecommendedMarkets:4},"discovered-markets"],
    ["A sparse regional sample still checks nearby markets",{...base,includedCount:2,primaryCompCount:0,regionsSearched:1},"expand-geography"],
  ];
  for (const [name,input,expected] of cases) {
    const actual = recommendCompSearchAction(input).action;
    if (actual !== expected) throw new Error(`${name}: expected ${expected}, got ${actual}`);
  }
  const legacy = {...base, includedCount:8, primaryCompCount:4, confidence:"Medium", regionsSearched:1};
  if (recommendCompSearchAction(legacy).action!=="complete") throw new Error("Legacy evidence should complete");
  if (recommendCompSearchAction(legacy,{count:4,closeCount:0,confidence:"Low"}).action!=="expand-geography") throw new Error("Displayed 2.0 evidence must override legacy completion");
  const subject={year:2021,make:"Tesla",model:"Model 3",mileage:100000,trim:"Performance",drivetrain:"AWD"};
  const scope=configurationSearchScope(subject);
  if(!scope || !needsConfigurationSearch(scope,null)) throw new Error("Confirmed configuration remains available independently of geography and after restoring an older draft");
  if(needsConfigurationSearch(scope,scope)) throw new Error("Completed configuration should not repeat after reload");
  if(!needsConfigurationSearch(configurationSearchScope({...subject,trim:"Long Range"}),scope)) throw new Error("Changed trim requires a fresh search scope");
  if(!needsConfigurationSearch(configurationSearchScope({...subject,mileage:80000}),scope)) throw new Error("Changed mileage requires a fresh search scope");
  if(needsConfigurationSearch(configurationSearchScope({...subject,trim:" performance "}),scope)) throw new Error("Case and whitespace do not change search scope");
  if(needsConfigurationSearch(configurationSearchScope({...subject,trim:""}),null)) throw new Error("Missing confirmation should not recommend targeted search");
  const pickup={year:2019,make:"Ford",model:"F-150",mileage:124000,trim:"XLT",cab:"Regular",bed:"6.5"};
  if(!needsConfigurationSearch(configurationSearchScope({...pickup,cab:"Crew"}),configurationSearchScope(pickup))) throw new Error("Pickup configuration change must reopen eligibility");
  const hybrid={year:2020,make:"Toyota",model:"RAV4",mileage:60000,trim:"XLE HV",drivetrain:"4wd",fuelType:"hybrid"};
  const oldHybridScope=JSON.stringify(["2020","toyota","rav4","","60000","xle hv","4wd","","",""]);
  const newHybridScope=configurationSearchScope(hybrid);
  if(!needsConfigurationSearch(newHybridScope,oldHybridScope)) throw new Error("New propulsion retrieval must reopen an old unnormalized hybrid search");
  if(needsConfigurationSearch(newHybridScope,newHybridScope)) throw new Error("Refined search cannot repeat after completion");
  if(configurationSearchScope({...subject,fuelType:"electric"})!==scope) throw new Error("Successful dedicated EV scope must not change");
  return {passed:cases.length+12};
}
