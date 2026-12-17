import { resolveVehicleGeneration } from "../vehicle-generations";
import { canonicalModelFamily } from "../marketcheck/vehicle-identity";
type Vehicle={make?:string;model?:string;year:number;trim?:string|null};
export function adjacentYearEligibility(subject:Vehicle,candidate:Vehicle):boolean {
  if(Math.abs(subject.year-candidate.year)!==1)return false;
  const resolve=(v:Vehicle)=>{
    const family=canonicalModelFamily({year:v.year,make:v.make||"",model:v.model||"",trim:v.trim||""});
    return resolveVehicleGeneration({make:v.make,model:family||v.model,year:v.year,trim:v.trim});
  };
  const a=resolve(subject),b=resolve(candidate);
  if(!a||!b||a.id!==b.id||a.confidence?.toLowerCase()!=="high"||b.confidence?.toLowerCase()!=="high")return false;
  const low=Math.min(subject.year,candidate.year),high=Math.max(subject.year,candidate.year);
  return !a.refreshYears.some(y=>y>low&&y<=high);
}
