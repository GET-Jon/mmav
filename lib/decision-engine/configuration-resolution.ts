/** Evidence-backed model-specific configuration resolution for shadow pricing.
 * Do not conflate optional equipment with different trims or generic 2WD with FWD.
 */
import { canonicalDrivetrain, normalizeVehicleText } from "../marketcheck/vehicle-identity";
export const CRV_2019_SOURCE="https://hondanews.com/en-US/honda-automobiles/releases/2019-cr-v-specifications-features";
export const CAMRY_2019_SOURCE="https://pressroom.toyota.com/get-a-grip-toyota-introduces-new-camry-and-avalon-all-wheel-drive-sedans/";
type Vehicle={make?:string;model?:string;year:number;drive?:string|null;trim?:string|null};
type ConfigurationFact={make:string;models:readonly string[];years:readonly number[];twoWheelDrive:"fwd"|"rwd";source:string;label:string;trimAliases?:Readonly<Record<string,string>>};
// US-market manufacturer facts, not inferred from asking prices or listing frequency.
// A new fact must be supported by manufacturer documentation and scoped to model/year.
const configurationFacts:readonly ConfigurationFact[]=[
  {make:"honda",models:["cr v","honda cr v"],years:[2019],twoWheelDrive:"fwd",source:CRV_2019_SOURCE,label:"2019 Honda CR-V",trimAliases:{"ex l ex l navi":"EX-L","ex l navi":"EX-L","ex l with navigation":"EX-L","ex l navigation":"EX-L","ex l ex l navigation":"EX-L"}},
  {make:"toyota",models:["camry","toyota camry"],years:[2018,2019],twoWheelDrive:"fwd",source:CAMRY_2019_SOURCE,label:"2018–2019 Toyota Camry"},
];
export function resolvePricingConfiguration(v:Vehicle){
  const drive=canonicalDrivetrain(v.drive),trim=v.trim,notes:string[]=[];
  const fact=configurationFacts.find(f=>f.make===normalizeVehicleText(v.make)&&f.models.includes(normalizeVehicleText(v.model))&&f.years.includes(v.year));
  let resolvedDrive=drive,resolvedTrim=trim;
  if(fact&&drive==="2wd"){
    resolvedDrive=fact.twoWheelDrive;
    notes.push(`${fact.twoWheelDrive.toUpperCase()} inferred from reported 2WD and documented ${fact.label} drivetrain offerings.`);
  }
  const alias=fact?.trimAliases?.[normalizeVehicleText(trim)];
  if(alias){resolvedTrim=alias;notes.push("EX-L core trim resolved; optional navigation equipment remains unverified and no premium is assumed.");}
  return {drive:resolvedDrive,trim:resolvedTrim,notes,source:notes.length?fact?.source??null:null,documented:!!fact,fact};
}

/** Recover a more specific reported trim from the original listing title.
 * Only refine a shorter structured label that is a whole-word subset of the requested
 * trim. Never substitute an unrelated or explicitly conflicting trim.
 */
export function resolveListingTrim(target:string|null|undefined, structured:string|null|undefined, heading:string|null|undefined, model:string|undefined) {
  const t=normalizeVehicleText(target), s=normalizeVehicleText(structured), h=normalizeVehicleText(heading), m=normalizeVehicleText(model);
  const phrase=(hay:string,needle:string)=>!!needle&&(" "+hay+" ").includes(" "+needle+" ");
  if(!t||!s||t===s||!phrase(t,s)||!(phrase(h,t)||(t.endsWith(" "+s)&&phrase(h,s+" "+t.slice(0,-s.length).trim())))||!phrase(h,m)||/\b(not|style|look|replica|clone|conversion)\b/.test(h))return null;
  return target??null;
}

/** Describe provider field differences only when the derivative, drivetrain and
 * other identity evidence have already been independently aligned. Unknown
 * suffixes remain unverified; they never establish a trim premium or close peer.
 */
export function compareDerivativeTrim(model:string|undefined, target:string|null|undefined, candidate:string|null|undefined, drive:string|null) {
  const derivative=normalizeVehicleText(model), a=normalizeVehicleText(target), b=normalizeVehicleText(candidate);
  if (!/^(?=.*[a-z])(?=.*\d)[a-z0-9]+$/.test(derivative)||a===b) return null;
  const other=a===derivative?b:b===derivative?a:null;
  if (!other||!drive) return null;
  const tokens=other.split(" ");
  if (canonicalDrivetrain(tokens[0])!==drive) return null;
  if (tokens.length===1) return { exact:true, note:"Model derivative and reported drivetrain align; provider places the drivetrain in the trim field." };
  return { exact:false, note:`Model derivative and reported drivetrain align; additional provider suffix "${tokens.slice(1).join(" ").toUpperCase()}" is unverified. No trim equivalence or premium is assumed.` };
}

/** Generic provider labels are not proof of a grade. Recover a reported grade
 * only from an affirmative model-specific heading, never from equipment prose. */
export function genericProviderTrim(value:unknown) {
  return !normalizeVehicleText(value)||/^(base|unknown|unspecified|unavailable|n a)$/.test(normalizeVehicleText(value));
}
export function recoverGenericConfiguration(target:string|null|undefined,structured:string|null|undefined,heading:string|null|undefined,model:string|undefined){
  if(!genericProviderTrim(structured)||genericProviderTrim(target))return null;
  const h=normalizeVehicleText(heading),m=normalizeVehicleText(model),t=normalizeVehicleText(target);
  if(!m||!h||/\b(not|style|look|replica|clone|conversion|package|upgrade|spoiler|badged)\b/.test(h))return null;
  const phrase=(hay:string,needle:string)=>(" "+hay+" ").includes(" "+needle+" ");
  if(!phrase(h,m))return null;
  // Target grade and common explicit derivative descriptors. Longest match wins;
  // multiple incompatible claims are unresolved, not a forced match.
  const grades=[...new Set([t,"performance","long range","standard range plus","standard range","extended range","premium plus","limited","xle","xse","p250","p300","p400","2 0t","3 0t"])].filter(Boolean).sort((a,b)=>b.length-a.length);
  const suffix=h.slice(h.indexOf(m)+m.length).trim();
  const matches=grades.filter(g=>phrase(suffix,g));
  const distinct=matches.filter(g=>!matches.some(x=>x!==g&&phrase(x,g)));
  if(distinct.length!==1)return null;
  return distinct[0]===t?target!:distinct[0].replace(/\b\w/g,c=>c.toUpperCase());
}
