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
  return { result, expected, allIn, profit, comparableScore, policyScore };
}
