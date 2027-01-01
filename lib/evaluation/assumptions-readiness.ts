import type { Assumptions } from "../../types/assumptions";

/** Do not normalize an absent or truncated snapshot into default prices. */
export function readEvaluationAssumptions(value: unknown): Assumptions | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Partial<Assumptions>;
  if (!candidate.bidSettings || !candidate.compSettings ||
      !Number.isFinite(candidate.bidSettings.minimumTargetProfit) ||
      !Number.isFinite(candidate.compSettings.minimumQualityScore) ||
      !Array.isArray(candidate.costDefaults) || !Array.isArray(candidate.conditionRules) ||
      !Array.isArray(candidate.auctionFeeRules) || !Array.isArray(candidate.regionalMarkets)) return null;
  return candidate as Assumptions;
}

/** Both local draft restoration and authenticated settings must settle before
 * exposing financial decisions or initiating an automatic provider request. */
export function evaluatorReady(draftReady: boolean, settings: "loading" | "ready" | "error"): boolean {
  return draftReady && settings === "ready";
}
