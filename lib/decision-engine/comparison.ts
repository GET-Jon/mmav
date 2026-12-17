import { calculateDealEconomicsScore } from "../valuation";
import type { ValuationOutput } from "../../types/evaluation";
import { evaluateV2, type EngineInput } from "./v2";

export function compareEconomics(input: EngineInput, legacy: ValuationOutput, legacyScore: number | null) {
  const result = evaluateV2(input);
  const expected = result.scenarios.find(s => s.name === "Expected");
  const allIn = expected && input.valuation.currentBid > 0
    ? input.valuation.currentBid + expected.additionalCosts : null;
  const profit = expected?.profit ?? null;
  const comparableScore = legacyScore !== null && profit !== null && allIn !== null
    && legacy.desiredProfitTarget > 0
    ? calculateDealEconomicsScore(profit, allIn, legacy.desiredProfitTarget) : null;
  const policyScore = profit !== null && allIn !== null && expected
    ? calculateDealEconomicsScore(profit, allIn, expected.requiredProfit) : null;
  // Keep expected projection intact; score the case against the existing
  // downside scenario when resale is uncertain. No dealer-fit or condition score
  // multiplier, and no invented probability of a sale.
  const adverse = result.scenarios.find(s=>s.name==="Adverse");
  const downsideScore = adverse?.profit != null && input.valuation.currentBid > 0
    ? calculateDealEconomicsScore(adverse.profit,input.valuation.currentBid+adverse.additionalCosts,adverse.requiredProfit) : null;
  const evidence = input.market.manualOverride || input.market.provisional ? "Low" : input.market.confidence;
  const supportedScore = policyScore===null || downsideScore===null ? null :
    evidence==="High" ? policyScore :
    evidence==="Medium" ? Math.round((policyScore+Math.min(policyScore,downsideScore))/2) :
    Math.min(policyScore,downsideScore);
  return { result, expected, allIn, profit, comparableScore, policyScore, downsideScore, supportedScore, economicsEvidence:evidence };
}
