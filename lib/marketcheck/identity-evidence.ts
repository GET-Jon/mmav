import type { MarketComp } from "../../types/comps";
import type { VehicleIdentity } from "./vehicle-equivalence";
import { evaluateVehicleEquivalence } from "./vehicle-equivalence";
import type { CandidateVinIdentity } from "./candidate-vin-identity";

// Provider attribution is not a configuration discrepancy.
export function identityReasons(reasons: string[] = []) {
  return reasons.filter(r => !/^independently sourced Auto\.dev retail listing$/i.test(r));
}

// Verify the highest-value exact-year, close-mileage candidates first. A VIN
// decode is independent evidence, not a reason to assume a matching engine.
export async function verifyMissingEngineEvidence(comps: MarketComp[], target: VehicleIdentity, mileage: number, decode: (vin: string) => Promise<CandidateVinIdentity | null>, limit = 8) {
  const validVin = (c: MarketComp) => String(c.marketCheckDetails?.vin || "").trim().toUpperCase();
  const candidates = target.cylinders && mileage > 0 ? comps.filter(c =>
    c.year === target.year && Math.abs(c.mileage-mileage)<=20000 &&
    c.qualityScore>=70 && c.autoIncludeEligible !== false && c.dealerDecision !== "exclude" &&
    ["direct","near"].includes(c.equivalenceTier || "") &&
    !c.marketCheckDetails?.cylinders && !c.marketCheckDetails?.identityVerification?.cylinders &&
    /^[A-HJ-NPR-Z0-9]{17}$/.test(validVin(c))
  ).sort((a,b)=>Math.abs(a.mileage-mileage)-Math.abs(b.mileage-mileage)||b.qualityScore-a.qualityScore||a.id.localeCompare(b.id)) : [];
  const vins = [...new Set(candidates.map(validVin))].slice(0,Math.max(0,Math.min(8,limit)));
  const decoded = new Map(await Promise.all(vins.map(async vin => {
    try { return [vin,await decode(vin)] as const; } catch { return [vin,null] as const; }
  })));
  let verified=0;
  const enriched=comps.map(c=>{
    const evidence=decoded.get(validVin(c));
    if(!evidence?.cylinders || evidence.year!==c.year || !evidence.make || !evidence.model) return c;
    const d=c.marketCheckDetails || {};
    // Verify the VIN belongs to the actual advertised year/make/model; don't
    // override the listing's independently reported trim with a generic decode.
    const match=evaluateVehicleEquivalence({target:{year:c.year,make:target.make,model:c.model,trim:c.trim},candidate:{year:evidence.year,make:evidence.make,model:evidence.model,trim:c.trim}});
    if(!["direct","near"].includes(match.tier)) return c;
    verified++;
    return {...c,marketCheckDetails:{...d,cylinders:evidence.cylinders,identityVerification:{
      ...evidence,source:"nhtsa-vin" as const,status:"partial" as const,
      // Only cylinder count is being resolved here; other advertised fields
      // retain their source and must not silently be upgraded by this check.
      trim:null, fuelType:null, drivetrain:null, bodyType:null,
      note:"Engine cylinder count resolved from matching year/make/model VIN evidence."
    }}};
  });
  return {comps:enriched,attempted:vins.length,verified};
}
