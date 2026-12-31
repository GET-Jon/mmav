import type { DealerFitVehicleInput } from "./types";

/** Explicit dealer preferences, never inferred from market economics.
 * Persistence must be scoped to the authenticated dealership by the caller.
 */
export type DealerPurchasingProfile = {
  preferredMakes?: string[];
  excludedMakes?: string[];
  preferredBodyClasses?: string[];
  minYear?: number;
  maxYear?: number;
  maxMileage?: number;
};
export type ProfileFitCriterion = {
  key: string;
  label: string;
  status: "match" | "mismatch" | "unknown";
  weight: number;
};
export type ProfileFitResult = {
  score: number | null;
  label: string;
  reasons: string[];
  cautions: string[];
  criteria: ProfileFitCriterion[];
  status: "unconfigured" | "insufficient-input" | "scored";
};
const normalize = (s: unknown) => typeof s === "string" ? s.trim().toLowerCase().replace(/[^a-z0-9]/g, "") : "";
const values = (a?: string[]) => Array.isArray(a) ? a.map(normalize).filter(Boolean) : [];
const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** Make-first weights are initial, uncalibrated policy, not predictions.
 * Unknown attributes are reported separately and excluded from the denominator.
 * This function deliberately accepts no financial, risk or comparable inputs.
 */
export function calculateProfileFit(vehicle: DealerFitVehicleInput, profile?: DealerPurchasingProfile | null): ProfileFitResult {
  const criteria: ProfileFitCriterion[] = [];
  const add = (key: string, label: string, known: boolean, match: boolean, weight = 1) =>
    criteria.push({key, label, status: !known ? "unknown" : match ? "match" : "mismatch", weight});
  const make = normalize(vehicle.make);
  const body = normalize(vehicle.bodyClass);
  const preferred = values(profile?.preferredMakes);
  const excluded = values(profile?.excludedMakes);
  const bodies = values(profile?.preferredBodyClasses);
  if (preferred.length) add("make-preferred", "Preferred make", !!make, preferred.includes(make), 5);
  if (excluded.length) add("make-excluded", "Not an excluded make", !!make, !excluded.includes(make), 3);
  if (bodies.length) add("body", "Preferred body class", !!body, bodies.includes(body));
  const year = typeof vehicle.year === "string" && vehicle.year.trim() ? Number(vehicle.year) : vehicle.year;
  const min = profile?.minYear, max = profile?.maxYear;
  if (valid(min) || valid(max)) {
    const coherent = !(valid(min) && valid(max) && min > max);
    add("year", "Preferred model-year range", coherent && valid(year) && year > 0,
      valid(year) && (!valid(min) || year >= min) && (!valid(max) || year <= max));
  }
  const mileage = vehicle.mileage;
  if (valid(profile?.maxMileage)) add("mileage", "Within mileage limit", valid(mileage),
    valid(mileage) && mileage <= profile.maxMileage);
  const known = criteria.filter(c => c.status !== "unknown");
  const status = !criteria.length ? "unconfigured" : !known.length ? "insufficient-input" : "scored";
  const score = known.length ? Math.round(100 * known.filter(c => c.status === "match").reduce((sum,c)=>sum+c.weight,0) / known.reduce((sum,c)=>sum+c.weight,0)) : null;
  return {
    score, status, criteria,
    label: score === null ? (status === "unconfigured" ? "Dealer profile developing" : "More vehicle details needed") : score >= 80 ? "Excellent Fit" : score >= 60 ? "Good Fit" : score >= 40 ? "Selective Fit" : "Low Fit",
    reasons: known.filter(c => c.status === "match").map(c => c.label),
    cautions: criteria.filter(c => c.status !== "match").map(c => c.label + (c.status === "unknown" ? ": not enough information" : ": outside preference")),
  };
}
