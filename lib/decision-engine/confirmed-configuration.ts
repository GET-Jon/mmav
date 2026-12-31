import { normalizeVehicleText } from "../marketcheck/vehicle-identity";
import type { MarketComp } from "../../types/comps";
export type ConfigurationField = "trim"|"cylinders"|"drivetrain"|"fuelType"|"cab"|"bed";
export type ConfigurationSources = Partial<Record<ConfigurationField,"reported"|"dealer-confirmed"|"unknown"|"legacy-unverified">>;
export type ConfirmedConfiguration = { trim?: string; cab?: string; bed?: string; sources?: ConfigurationSources };
export function configurationSources(before:Partial<Record<ConfigurationField,string>>,after:Partial<Record<ConfigurationField,string>>,previous:ConfigurationSources={},hasLegacyConfirmation=false,vinDecoded=true, explicitlyConfirmed: readonly ConfigurationField[]=[]):ConfigurationSources {
  return Object.fromEntries((Object.keys(after) as ConfigurationField[]).map(key=>[key,!after[key]?"unknown":before[key]!==after[key]||explicitlyConfirmed.includes(key)?"dealer-confirmed":previous[key]||(key==="cab"||key==="bed"?"dealer-confirmed":hasLegacyConfirmation?"legacy-unverified":vinDecoded?"reported":"dealer-confirmed")]));
}
/** Only explicit listing labels count. Absence is uncertainty, not a match. */
export function compareConfirmedPickupConfiguration(target:ConfirmedConfiguration,comp:MarketComp) {
  const description=[comp.marketCheckDetails?.heading,comp.marketCheckDetails?.bodyType,comp.model].filter(Boolean).join(" ");
  const text=normalizeVehicleText(description);
  const cab=/\b(?:supercrew|crew cab|double cab|crewmax|mega cab)\b/.test(text)?"crew":/\b(?:supercab|extended cab|access cab|king cab|quad cab)\b/.test(text)?"extended":/\b(?:regular cab|single cab|standard cab)\b/.test(text)?"regular":null;
  const beds=[...description.matchAll(/\b(\d(?:\.\d+)?)\s*(?:ft\b|foot\b|feet\b|')\s*(?:bed\b|box\b)/gi)].map(m=>Number(m[1]));
  const bed=beds.length===1?beds[0]:null;
  const cabConflict=!!(target.cab&&cab&&target.cab!==cab),bedConflict=!!(target.bed&&bed!==null&&Math.abs(Number(target.bed)-bed)>.1);
  const label=(value:string|null|undefined)=>value==="crew"?"Crew cab":value==="extended"?"Extended cab":value==="regular"?"Regular cab":"Unverified";
  return {conflict:cabConflict||bedConflict,unverified:!!(target.cab&&!cab||target.bed&&bed===null),details:[
    ...(cabConflict?[`Cab mismatch: subject ${label(target.cab)} (dealer-confirmed); comparable ${label(cab)} (reported listing text).`]:[]),
    ...(bedConflict?[`Bed length mismatch: subject ${target.bed} ft (dealer-confirmed); comparable ${bed} ft (reported listing text).`]:[]),
    ...(target.cab&&!cab?["Comparable cab configuration is not explicitly reported."]:[]),
    ...(target.bed&&bed===null?["Comparable bed length is not explicitly reported."]:[]),
  ]};
}
