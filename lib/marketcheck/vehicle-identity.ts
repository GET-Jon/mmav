import type { VehicleIdentity } from "./vehicle-equivalence";

/**
 * Source-independent vehicle identity normalization.
 *
 * VIN decoders, auction feeds, and MarketCheck often describe the same vehicle
 * with different model strings (for example "A5" vs "A5 Sportback"). These
 * helpers collapse naming differences into a canonical model family while
 * leaving material configuration/performance differences available to the
 * equivalence engine.
 */

export function normalizeVehicleText(value: unknown) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function compactVehicleText(value: unknown) {
  return normalizeVehicleText(value).replace(/\s+/g, "");
}

export function canonicalVehicleMake(value: unknown) {
  const make = normalizeVehicleText(value);

  if (
    make === "mercedes" ||
    make === "mercedes benz" ||
    make === "mercedesbenz"
  ) {
    return "mercedes benz";
  }

  if (make === "vw") return "volkswagen";

  return make;
}

function startsWithAny(value: string, prefixes: string[]) {
  return prefixes.some((prefix) => value.startsWith(prefix));
}

function canonicalAudiFamily(modelCompact: string) {
  const families: Array<[string, string[]]> = [
    ["tt", ["ttrs", "tts", "tt"]],
    ["a3", ["rs3", "s3", "a3"]],
    ["a4", ["rs4", "s4", "a4"]],
    ["a5", ["rs5", "s5", "a5"]],
    ["a6", ["rs6", "s6", "a6"]],
    ["a7", ["rs7", "s7", "a7"]],
    ["a8", ["s8", "a8"]],
    ["q5", ["sq5", "q5"]],
    ["q8", ["rsq8", "sq8", "q8"]],
  ];

  for (const [family, prefixes] of families) {
    if (startsWithAny(modelCompact, prefixes)) return family;
  }

  return null;
}

/**
 * BMW's dedicated M cars are separate retail models, even when VIN feeds
 * describe them as a numbered Series. Do not confuse M Sport packages or
 * M340i/M550i M Performance derivatives with M3/M5.
 */
export function dedicatedBmwMModel(make: unknown, model: unknown, trim?: unknown): string | null {
  if (canonicalVehicleMake(make) !== "bmw") return null;
  const modelText = normalizeVehicleText(model);
  const trimText = normalizeVehicleText(trim);
  for (const id of ["2", "3", "4", "5", "6", "8"]) {
    const token = new RegExp(`\\bm${id}\\b`);
    if (token.test(modelText) || token.test(trimText)) return `M${id}`;
  }
  return null;
}

function canonicalBmwFamily(model: string, modelCompact: string) {
  const normalized = normalizeVehicleText(model);

  for (const series of ["1", "2", "3", "4", "5", "7", "8"]) {
    if (normalized === `${series} series`) return `${series} series`;
  }

  const families: Array<[string, string[]]> = [
    ["1 series", ["128i", "135i", "135is"]],
    ["2 series", ["m2", "228i", "230i", "m235i", "m240i"]],
    ["3 series", ["m3", "320i", "328i", "330i", "335i", "340i", "m340i"]],
    ["4 series", ["m4", "428i", "430i", "435i", "440i", "m440i"]],
    ["5 series", ["m5", "528i", "530i", "535i", "540i", "550i", "m550i"]],
    ["7 series", ["740i", "745e", "750i", "760i", "m760i"]],
    ["8 series", ["m8", "840i", "850i", "m850i"]],
  ];

  for (const [family, prefixes] of families) {
    if (startsWithAny(modelCompact, prefixes)) return family;
  }

  return null;
}

function canonicalMercedesFamily(model: string, modelCompact: string) {
  const normalized = normalizeVehicleText(model);
  const namedClasses = [
    "a class",
    "c class",
    "e class",
    "s class",
    "cla class",
    "m class",
    "ml class",
    "glc",
    "gle",
    "gls",
  ];

  // Pre-GLE Mercedes SUVs appear as M-Class, ML-Class, ML350 and ML 350.
  // Keep their family separate from later GLE despite shared lineage.
  if (["m class", "ml class", "mclass", "mlclass"].includes(normalized) ||
      modelCompact.startsWith("mlclass") ||
      /^ml(?:250|280|300|320|350|400|450|500|550|63)/.test(modelCompact)) {
    return "m class";
  }
  if (namedClasses.includes(normalized)) return normalized;

  if (
    ["eqe", "eqe suv", "eqe class", "eqe class suv"].includes(normalized)
  ) {
    return "eqe";
  }

  if (
    ["eqs", "eqs suv", "eqs class", "eqs class suv"].includes(normalized)
  ) {
    return "eqs";
  }

  const families: Array<[string, string[]]> = [
    ["eqe", ["eqeclasssuv", "eqesuv", "eqe350", "eqe500", "eqe53", "eqe"]],
    ["eqs", ["eqsclasssuv", "eqssuv", "eqs450", "eqs580", "eqs53", "eqs"]],
    ["a class", ["amga35", "amga45", "a35", "a45"]],
    ["c class", ["amgc43", "amgc63", "c250", "c300", "c350", "c400", "c43", "c450", "c63"]],
    ["e class", ["amge53", "amge63", "e300", "e350", "e400", "e450", "e53", "e550", "e63"]],
    ["s class", ["s450", "s500", "s550", "s560", "s580"]],
    ["cla class", ["amgcla35", "amgcla45", "cla35", "cla45"]],
    ["glc", ["glc300", "glc350", "glc43", "glc63"]],
    ["gle", ["gle350", "gle400", "gle450", "gle53", "gle580", "gle63"]],
    ["gls", ["gls450", "gls550", "gls580", "gls63"]],
  ];

  for (const [family, prefixes] of families) {
    if (startsWithAny(modelCompact, prefixes)) return family;
  }

  return null;
}

export function canonicalModelFamily(vehicle: VehicleIdentity) {
  const make = canonicalVehicleMake(vehicle.make);
  const model = normalizeVehicleText(vehicle.model);
  const modelCompact = compactVehicleText(vehicle.model);

  if (!model) return "";

  if (make === "audi") {
    return canonicalAudiFamily(modelCompact) || model;
  }

  if (make === "bmw") {
    return canonicalBmwFamily(model, modelCompact) || model;
  }

  if (make === "mercedes benz") {
    return canonicalMercedesFamily(model, modelCompact) || model;
  }

  if (make === "toyota") {
    // MarketCheck commonly reports RAV4 Prime/PHEV listings under the base
    // "RAV4" model and carries the electrified derivative in fuel/build data.
    // Keep RAV4 as the family; the equivalence taxonomy below decides whether
    // a listing is Prime/PHEV, Hybrid, gasoline, or unresolved.
    if (startsWithAny(modelCompact, ["rav4prime", "rav4phev", "rav4hybrid", "rav4"])) {
      return "rav4";
    }
  }

  if (make === "chevrolet") {
    // Provider and VIN feeds interchange "Silverado", "Silverado 1500",
    // and "Silverado Trail Boss" for the light-duty pickup family.
    // Keep 2500/3500 heavy-duty trucks and the Silverado EV separate.
    if (modelCompact.startsWith("silveradoev")) return "silverado ev";
    if (modelCompact.startsWith("silverado3500")) return "silverado 3500";
    if (modelCompact.startsWith("silverado2500")) return "silverado 2500";
    if (modelCompact.startsWith("silverado4500")) return "silverado 4500";
    if (modelCompact.startsWith("silverado5500")) return "silverado 5500";
    if (modelCompact.startsWith("silverado6500")) return "silverado 6500";
    if (modelCompact.startsWith("silverado")) return "silverado 1500";
  }

  if (make === "ford") {
    // Bronco providers commonly move the door count between model and body
    // fields ("Bronco", "Bronco 4-Door", "Bronco 2-Door"). Those are one
    // model family; Bronco Sport is a separate vehicle and must stay separate.
    if (startsWithAny(modelCompact, ["broncosport"])) {
      return "bronco sport";
    }
    if (
      startsWithAny(modelCompact, [
        "bronco4door",
        "bronco2door",
        "bronco",
      ])
    ) {
      return "bronco";
    }

    if (
      startsWithAny(modelCompact, [
        "f150raptorr",
        "f150raptor",
        "f150",
        "raptor",
      ])
    ) {
      return "f 150";
    }
  }

  if (make === "honda" && startsWithAny(modelCompact, ["civictyper", "civic"])) {
    return "civic";
  }

  if (
    make === "cadillac" &&
    startsWithAny(modelCompact, ["ct5vblackwing", "ct5blackwing", "ct5"])
  ) {
    return "ct5";
  }

  if (make === "lexus" && startsWithAny(modelCompact, ["rcf", "rc"])) {
    return "rc";
  }

  if (
    make === "volkswagen" &&
    startsWithAny(modelCompact, ["golfr", "golfgti", "gti", "golf"])
  ) {
    return "golf";
  }

  if (make === "subaru" && startsWithAny(modelCompact, ["wrxsti", "wrx", "sti"])) {
    return "wrx";
  }

  if (
    make === "hyundai" &&
    startsWithAny(modelCompact, ["elantran", "elantra"])
  ) {
    return "elantra";
  }

  if (make === "jeep" && model.startsWith("wrangler unlimited")) {
    return "wrangler";
  }

  if (make === "porsche") {
    if (modelCompact.startsWith("911")) return "911";
    if (modelCompact.startsWith("718cayman")) return "cayman";
    if (modelCompact.startsWith("718boxster")) return "boxster";
  }

  return model;
}

const BRONCO_MARKETING_TRIMS = [
  "heritage limited",
  "black diamond",
  "outer banks",
  "big bend",
  "wildtrak",
  "everglades",
  "badlands",
  "heritage",
  "raptor",
  "base",
];

export function isLikelyVariantEnumeration({
  make,
  model,
  trim,
}: {
  make?: unknown;
  model?: unknown;
  trim?: unknown;
}) {
  const normalizedTrim = normalizeVehicleText(trim);
  if (!normalizedTrim) return false;

  const family = canonicalModelFamily({
    year: 0,
    make: String(make || ""),
    model: String(model || ""),
    trim: String(trim || ""),
  });

  if (canonicalVehicleMake(make) === "ford" && family === "bronco") {
    const matches = BRONCO_MARKETING_TRIMS.filter((candidate) =>
      ` ${normalizedTrim} `.includes(` ${candidate} `),
    ).filter(
      (candidate, _index, allMatches) =>
        !allMatches.some(
          (other) =>
            other !== candidate &&
            other.length > candidate.length &&
            other.includes(candidate),
        ),
    );
    if (new Set(matches).size > 1) return true;
  }

  // Some decoders put a list of possible series/trims in one field. Do not
  // pretend that an option list is one literal trim.
  return String(trim || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean).length >= 3;
}

function stripDrivetrainBranding(value: unknown) {
  return String(value || "")
    .replace(/\b(?:xdrive|sdrive|quattro|4matic|4motion|awd|4wd|fwd|rwd|4x4)\b/gi, " ")
    .replace(/\b(?:all[-\s]?wheel drive|four[-\s]?wheel drive|rear[-\s]?wheel drive|front[-\s]?wheel drive)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function canonicalVehicleVariant(vehicle: VehicleIdentity) {
  const modelFamily = canonicalModelFamily(vehicle);
  const normalizedFamily = normalizeVehicleText(modelFamily);
  const normalizedModel = normalizeVehicleText(vehicle.model);

  const ambiguousTrim = isLikelyVariantEnumeration(vehicle);
  if (ambiguousTrim) {
    return "";
  }

  const cleanedTrim = stripDrivetrainBranding(vehicle.trim);
  const normalizedTrim = normalizeVehicleText(cleanedTrim);

  // A decoder may place a model-family label in the trim field. If the model
  // already identifies a derivative, do not let a family label replace it.
  const trimFamily = canonicalModelFamily({...vehicle, model: cleanedTrim, trim: ""});
  if (normalizedModel && normalizedFamily && normalizedModel !== normalizedFamily &&
      normalizedTrim && normalizedTrim === normalizeVehicleText(trimFamily) &&
      /\b(series|class)\b/.test(normalizedTrim)) return normalizedModel;

  // Prefer a substantive trim/derivative once drivetrain branding is removed.
  // Examples: "EQE350 4MATIC" -> "EQE350", "760i xDrive" -> "760i".
  if (
    cleanedTrim &&
    normalizedTrim &&
    normalizedTrim !== normalizedFamily
  ) {
    return normalizedTrim;
  }

  // Some VIN decoders place the derivative in model and drivetrain branding
  // in trim. Example: BMW model "760i", trim "xDrive", family "7 Series".
  if (
    normalizedModel &&
    normalizedFamily &&
    normalizedModel !== normalizedFamily
  ) {
    return normalizedModel;
  }

  // BMW commonly combines drivetrain + derivative in a single trim token.
  // Preserve the derivative portion for comparison.
  if (canonicalVehicleMake(vehicle.make) === "bmw" && vehicle.trim) {
    const compactTrim = String(vehicle.trim)
      .replace(/^(?:xdrive|sdrive)/i, "")
      .trim();
    if (compactTrim) return normalizeVehicleText(compactTrim);
  }

  // If model already collapsed to the same family and no trim remains, there
  // is no variant evidence. Returning the model family here would make a
  // missing trim look like a real trim and could auto-include an incomplete
  // comp.
  return normalizedTrim || (normalizedModel !== normalizedFamily ? normalizedModel : "");
}

function classifyBodyText(value: unknown) {
  const text = normalizeVehicleText(value);
  if (!text) return null;

  if (
    ["convertible", "cabriolet", "cabrio", "roadster", "spyder"].some((term) =>
      text.includes(term),
    )
  ) {
    return "convertible";
  }

  if (text.includes("wagon") || text.includes("estate") || text.includes("avant") || text.includes("touring")) {
    return "wagon";
  }

  if (
    text.includes("hatchback") ||
    text.includes("hatch") ||
    text.includes("sportback") ||
    text.includes("liftback") ||
    text.includes("gran coupe")
  ) {
    return "hatchback";
  }

  if (text.includes("coupe")) return "coupe";
  if (text.includes("pickup") || text.includes("truck")) return "pickup";
  if (text.includes("sedan") || text.includes("saloon")) return "sedan";
  if (text.includes("suv") || text.includes("sport utility") || text.includes("crossover")) return "suv";
  if (text.includes("van") || text.includes("minivan")) return "van";

  return null;
}

export function canonicalBodyClass(vehicle: VehicleIdentity) {
  // Trust an explicit body field first. Only infer from model/configuration when
  // a source omitted a useful body classification.
  const explicitBody = classifyBodyText(vehicle.bodyType);
  if (explicitBody) return explicitBody;

  return classifyBodyText(
    [vehicle.configuration, vehicle.model, vehicle.trim]
      .filter(Boolean)
      .join(" "),
  );
}

export function canonicalDrivetrain(value: unknown) {
  const text = normalizeVehicleText(value);
  if (!text) return null;

  // Preserve broad source labels rather than inferring a specific driven axle.
  const four = /\b(?:4wd|4x4|4 wheel|four wheel)\b/.test(text);
  const all = /\b(?:awd|all wheel|quattro|4matic|xdrive)\b/.test(text);
  const front = /\b(?:fwd|front wheel|fronttrak)\b/.test(text);
  const rear = /\b(?:rwd|rear wheel)\b/.test(text);
  const two = /\b(?:2wd|4x2|2 wheel|two wheel)\b/.test(text);
  // A source can return an option list rather than a confirmed configuration.
  if ((four || all) && (front || rear || two) || front && rear) return null;
  if (four) return "4wd";
  if (all) return "awd";
  if (front) return "fwd";
  if (rear) return "rwd";
  if (two) return "2wd";

  return text;
}

export function canonicalTractionClass(value: unknown) {
  const drive = canonicalDrivetrain(value);
  if (!drive) return null;
  if (drive === "awd" || drive === "4wd") return "all-wheel";
  if (drive === "fwd" || drive === "rwd" || drive === "2wd") return "two-wheel";
  return drive;
}

/** A shared comparison of reported traction, not a claim of mechanical equivalence.
 * A generic 2WD label cannot verify FWD or RWD; explicit axle differences remain conflicts.
 * AWD/4WD are compatible source labels only after the separate vehicle identity gates pass.
 */
export type DrivetrainRelation = "exact" | "compatible" | "partial" | "conflict" | "unknown";
export function compareDrivetrain(left: unknown, right: unknown): DrivetrainRelation {
  const a = canonicalDrivetrain(left), b = canonicalDrivetrain(right);
  const known = ["awd", "4wd", "fwd", "rwd", "2wd"];
  if (!a || !b || !known.includes(a) || !known.includes(b)) return "unknown";
  if (a === b) return a === "2wd" ? "partial" : "exact";
  if (canonicalTractionClass(a) !== canonicalTractionClass(b)) return "conflict";
  if (a === "2wd" || b === "2wd") return "partial";
  if (canonicalTractionClass(a) === "two-wheel") return "conflict";
  return "compatible";
}

/** Propulsion, not merely the fuel consumed by the combustion engine. */
export function canonicalFuelType(value: unknown) {
  const text = normalizeVehicleText(value);
  if (!text) return "";
  if (/\b(conflicting|unverified|not applicable)\b/.test(text) || ["unknown","unspecified"].includes(text)) return "";
  if (/\b(phev|plug in hybrid|plug in electric)\b/.test(text)) return "plug-in hybrid";
  if (/\b(mhev|mild hybrid)\b/.test(text)) return "mild hybrid";
  if (/\b(fcev|fuel cell|hydrogen)\b/.test(text)) return "fuel cell";
  if (/\b(hev|hybrid)\b/.test(text)) return "hybrid";
  if (/\b(electric|ev|bev|battery)\b/.test(text) && /\b(gasoline|gas|petrol|diesel)\b/.test(text)) return "";
  if (/\b(electric|ev|bev|battery)\b/.test(text)) return "electric";
  if (/\b(diesel|tdi)\b/.test(text)) return "diesel";
  if (/\b(gasoline|gas|petrol|unleaded)\b/.test(text) || ["regular fuel","premium fuel","regular","premium"].includes(text)) return "gasoline";
  return text;
}

export type PowertrainEvidence = {make?:unknown;model?:unknown;trim?:unknown;fuelType?:unknown;secondaryFuel?:unknown;electrificationLevel?:unknown;heading?:unknown;aiFuelType?:unknown};
export const electrifiedPowertrain=(fuel:string)=>["hybrid","plug-in hybrid","mild hybrid","electric","fuel cell"].includes(fuel);
function namedPowertrain(v:PowertrainEvidence, value:unknown) {
  const t=normalizeVehicleText(value);
  if (/\b(phev|plug in hybrid)\b/.test(t)) return "plug-in hybrid";
  if (/\b(mhev|mild hybrid)\b/.test(t)) return "mild hybrid";
  if (/\b(hev|hybrid)\b/.test(t) || (["toyota","lexus"].includes(canonicalVehicleMake(v.make)) && /\bhv\b/.test(t))) return "hybrid";
  if (canonicalVehicleMake(v.make)==="toyota" && /\b(rav4|prius)\b/.test(normalizeVehicleText(v.model)) && /\bprime\b/.test(t)) return "plug-in hybrid";
  if (/\b(bev|electric|ev)\b/.test(t)) return "electric";
  if (/\b(fcev|fuel cell)\b/.test(t)) return "fuel cell";
  if (/\b(diesel|tdi)\b/.test(t)) return "diesel";
  return "";
}
export function resolvePowertrain(v:PowertrainEvidence):{fuel:string;source:string;unverified:boolean} {
  const raw=canonicalFuelType(v.fuelType), secondary=canonicalFuelType(v.secondaryFuel);
  const level=canonicalFuelType(v.electrificationLevel);
  const named=namedPowertrain(v,[v.model,v.trim].filter(Boolean).join(" "));
  const heading=namedPowertrain(v,v.heading);
  const explicit=[electrifiedPowertrain(level)?level:"",electrifiedPowertrain(raw)?raw:"",named].filter(Boolean);
  const fail=(source:string)=>({fuel:"",source,unverified:true});
  if(/unverified|conflicting/i.test(String(v.fuelType||"")))return fail("Provider propulsion unresolved");
  if(new Set(explicit).size>1) return fail("Conflicting structured propulsion and model/trim evidence");
  const known=explicit[0]||raw;
  if(known && heading && heading!==known) return fail("Listing title conflicts with reported propulsion");
  if((raw==="gasoline"||raw==="diesel")&&["electric","fuel cell"].includes(known))return fail("Combustion fuel conflicts with zero-emission propulsion");
  if(known && raw==="diesel" && known!=="diesel" && !["hybrid","mild hybrid","plug-in hybrid"].includes(known))return fail("Conflicting primary fuel");
  if(!explicit.length && /\b(electric|ev)\b/.test(normalizeVehicleText(v.fuelType)) && /\b(gasoline|gas|petrol|diesel)\b/.test(normalizeVehicleText(v.fuelType)))return fail("Combined combustion and electric fuel; propulsion subtype unverified");
  if(!explicit.length && secondary==="electric" && raw!=="electric") return fail("Electric secondary fuel; hybrid subtype unverified");
  if(!known && heading) return fail("Listing title alone does not verify propulsion");
  if(!known && /unverified|conflicting/i.test(String(v.fuelType||"")))return fail("Provider propulsion unresolved");
  return {fuel:known,source:level&&electrifiedPowertrain(level)?"VIN electrification level":named?"Model/trim designation":raw?"Reported fuel":"No propulsion evidence",unverified:false};
}
export function resolveSemanticFuelType(v:PowertrainEvidence) {
  const result=resolvePowertrain(v);
  return result.unverified?"Powertrain unverified":result.fuel;
}
/** Strip only confirmed propulsion descriptors; preserve actual equipment grade and ambiguous enumerations. */
export function corePowertrainTrim(trim:unknown,fuel:string,make?:unknown) {
  let t=normalizeVehicleText(trim);
  if(!electrifiedPowertrain(fuel)||/[\/,]/.test(String(trim||"")))return t;
  t=t.replace(/\b(plug in hybrid|mild hybrid|phev|mhev|hev|hybrid|bev|electric)\b/g," ");
  if(["toyota","lexus"].includes(canonicalVehicleMake(make)))t=t.replace(/\bhv\b/g," ");
  return t.replace(/\s+/g," ").trim();
}

export function canonicalTransmission(value: unknown) {
  const text = normalizeVehicleText(value);
  if (!text) return null;
  if (text.includes("manual") || text.includes("stick")) return "manual";
  if (
    text.includes("automatic") ||
    text.includes("auto") ||
    text.includes("dct") ||
    text.includes("cvt")
  ) {
    return "automatic";
  }
  return null;
}

export function canonicalIdentitySnapshot(vehicle: VehicleIdentity) {
  return {
    make: canonicalVehicleMake(vehicle.make),
    modelFamily: canonicalModelFamily(vehicle),
    variant: canonicalVehicleVariant(vehicle),
    bodyClass: canonicalBodyClass(vehicle),
    drivetrain: canonicalDrivetrain(vehicle.drivetrain),
    tractionClass: canonicalTractionClass(vehicle.drivetrain),
    fuelType: canonicalFuelType(vehicle.fuelType),
    transmission: canonicalTransmission(vehicle.transmission),
  };
}
