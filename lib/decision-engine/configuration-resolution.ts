/** Evidence-backed model-specific configuration resolution for shadow pricing.
 * Do not conflate optional equipment with different trims or generic 2WD with FWD.
 */
import { canonicalDrivetrain, normalizeVehicleText } from "../marketcheck/vehicle-identity";
export const CRV_2019_SOURCE="https://hondanews.com/en-US/honda-automobiles/releases/2019-cr-v-specifications-features";
type Vehicle={make?:string;model?:string;year:number;drive?:string|null;trim?:string|null};
export function resolvePricingConfiguration(v:Vehicle){
  const drive=canonicalDrivetrain(v.drive);
  const trim=v.trim;
  const notes:string[]=[];
  // US 2019 CR-V: Honda offered FWD and AWD; navigation was optional equipment on EX-L.
  // Scope deliberately limited to documented model/year. Raw descriptions are never overwritten.
  const documented=normalizeVehicleText(v.make)==="honda"&&["cr v","honda cr v"].includes(normalizeVehicleText(v.model))&&v.year===2019;
  let resolvedDrive=drive,resolvedTrim=trim;
  if(documented&&drive==="2wd"){
    resolvedDrive="fwd";
    notes.push("FWD inferred from reported 2WD and documented 2019 Honda CR-V drivetrain offerings.");
  }
  if(documented&&["ex l ex l navi","ex l navi","ex l with navigation","ex l navigation","ex l ex l navigation"].includes(normalizeVehicleText(trim))){
    resolvedTrim="EX-L";
    notes.push("EX-L core trim resolved; optional navigation equipment remains unverified and no premium is assumed.");
  }
  return {drive:resolvedDrive,trim:resolvedTrim,notes,source:notes.length?CRV_2019_SOURCE:null,documented};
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
