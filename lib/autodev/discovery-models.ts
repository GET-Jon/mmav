import { derivativeQueries } from "../marketcheck/model-derivative";
import { corePowertrainTrim, resolvePowertrain } from "../marketcheck/vehicle-identity";

function normalizeText(value: unknown) { return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
function uniqueStrings(values: Array<string | null | undefined>) {
  const seen = new Set<string>();
  return values.map(value => String(value || "").trim()).filter(value => {
    const key = value.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildDiscoveryModels(
  make: string,
  model: string,
  trim: string,
  providerAliases: string[] = [],
) {
  const models = [model, ...providerAliases];
  const normalizedMake = normalizeText(make);
  const normalizedModel = normalizeText(model);
  const normalizedTrim = normalizeText(trim);
  if (normalizedMake.includes("mercedes")) {
    const eqBadge = normalizedTrim.match(/\b(eq[a-z]*\d*)/i)?.[1] || normalizedModel.match(/\b(eq[a-z]*)/i)?.[1];
    if (eqBadge) {
      const family = eqBadge.replace(/\d+$/g, "").toUpperCase();
      models.push(family);
      if (normalizedModel.includes("suv")) models.push(`${family} SUV`);
    }
    const withoutClass = model.replace(/[-\s]*class\b/gi, "").replace(/\s+/g, " ").trim();
    if (withoutClass && withoutClass !== model) models.push(withoutClass);
  }
  return uniqueStrings(models).slice(0, 4);
}


// Retrieval aliases, not declarations of vehicle equivalence. Keep actual
// equipment grades and qualify every returned listing against the original
// subject. Only a resolved propulsion may generate propulsion aliases.
export function buildTargetedDiscoveryQueries(input: {
  make: string; model: string; trim: string; fuelType?: string; providerAliases?: string[];
}): Array<{model: string; trim: string}> {
  const {make,model,trim}=input;
  const power=resolvePowertrain(input);
  const core=corePowertrainTrim(trim,power.fuel,make);
  const hasCore=!!core && core!==normalizeText(trim);
  const grade=!power.unverified&&hasCore?core:trim;
  const models=buildDiscoveryModels(make,model,trim,input.providerAliases);
  const suffixes: Record<string,string[]> = {
    hybrid:["Hybrid"], "plug-in hybrid":["Plug-in Hybrid","PHEV"],
    "mild hybrid":["Mild Hybrid"], electric:["Electric","EV"], "fuel cell":["Fuel Cell"],
  };
  const propulsionSuffixes=power.unverified?[]:suffixes[power.fuel]||[];
  // Electric/fuel-cell dedicated models often omit a propulsion suffix.
  // Don't manufacture aliases for them unless the original naming provides
  // evidence that the descriptor is actually part of the name.
  const namedModel=corePowertrainTrim(model,power.fuel,make);
  const modelPower=resolvePowertrain({make,model});
  const modelHasDescriptor=(!!namedModel&&namedModel!==normalizeText(model))||(!modelPower.unverified&&modelPower.fuel===power.fuel&&!!power.fuel);
  const aliasNeeded=!power.unverified && (["hybrid","plug-in hybrid","mild hybrid"].includes(power.fuel)||hasCore||modelHasDescriptor);
  const queries:Array<{model:string;trim:string}>=derivativeQueries(input);
  if(aliasNeeded&&propulsionSuffixes.length&&grade.trim()&&!/[\/,]/.test(trim)){
    if(!modelHasDescriptor){
      for(const suffix of propulsionSuffixes)queries.push({model:model+" "+suffix,trim:grade});
    } else {
      queries.push({model,trim:grade});
    }
    queries.push({model,trim:grade});
    if(modelHasDescriptor) {
      // Preserve model punctuation while removing an explicit propulsion suffix.
      const stripped=model.replace(/\s+(?:plug[- ]in hybrid|mild hybrid|hybrid|phev|mhev|hev|electric|bev|ev|fuel cell|fcev|hv)\s*$/i,"").trim();
      if(stripped&&stripped!==model)queries.push({model:stripped,trim:grade});
    }
  }
  queries.push({model,trim});
  // Existing provider aliases (e.g. derivative vs. family) can be searched
  // with the same exact year/mileage filters before broad year expansion.
  for(const alias of models.slice(1))queries.push({model:alias,trim:grade});
  const seen=new Set<string>();
  return queries.filter(q=>{
    const key=[normalizeText(q.model),normalizeText(q.trim)].join("|");
    if(!q.model.trim()||!q.trim.trim()||seen.has(key))return false;
    seen.add(key);
    return true;
  }).slice(0,4);
}

/** Reopen only old scopes whose targeted query strategy actually changed. */
export function hasPropulsionRetrievalTranslation(input:{make:string;model:string;trim:string;fuelType?:string}):boolean {
  const queries=buildTargetedDiscoveryQueries(input);
  const power=resolvePowertrain(input);
  const originalModels=new Set(buildDiscoveryModels(input.make,input.model,input.trim).map(normalizeText));
  return !power.unverified && ["hybrid","plug-in hybrid","mild hybrid","electric","fuel cell"].includes(power.fuel) &&
    queries.some(q=>!originalModels.has(normalizeText(q.model))||normalizeText(q.trim)!==normalizeText(input.trim));
}
