/** Development-only, local download. No network, persistence or evaluator mutation. */
import { buildClarifications, type ClarificationContext } from "./clarifications";
import { calculateCompSummary, calculateMileageAdjustment } from "../comps";
import type { PrimaryTrace } from "../comps-pricing-cohort";
import { calculateValuation } from "../valuation";
import { compareEconomics } from "./comparison";
import { estimateMarket, withMarketEstimate, type MarketInput, type MarketTrace } from "./market-v2";
import type { EngineInput } from "./v2";
import type { MarketComp } from "../../types/comps";
import type { ValuationOutput } from "../../types/evaluation";

type LegacyMarketInput = Omit<Parameters<typeof calculateCompSummary>[0], "comps" | "assumptions" | "trace">;
export type ReviewInput = {
  market: MarketInput;
  legacyMarket: LegacyMarketInput;
  decision: EngineInput;
  clarificationContext?: ClarificationContext;
  clarificationResponses?: Record<string,string>;
  display: { legacyLabel: string; legacyScore: number | null; marketEvidence: string; primaryCount: number; activeAge: number | null; soldMedian: number | null };
};
function safeComp(c: MarketComp): MarketComp {
  // Preserve all engine inputs, but not arbitrary upstream payloads or seller contact details.
  const { raw: _raw, dealerPhone: _phone, dealerWebsite: _website, dealerName: _name, ...details } = c.marketCheckDetails || {};
  return {...c, marketCheckDetails: c.marketCheckDetails ? details : undefined};
}
export function replayReview(input: ReviewInput) {
  const primaryTrace: PrimaryTrace[] = [], marketTrace: MarketTrace[] = [];
  const {market, legacyMarket, decision, display}=input;
  const legacySummary=calculateCompSummary({...legacyMarket, comps:market.comps, assumptions:market.assumptions, trace:r=>primaryTrace.push(r)});
  const legacy=calculateValuation(decision.valuation,market.assumptions);
  const marketV2=estimateMarket(market,r=>marketTrace.push(r));
  const v2Input=withMarketEstimate(decision,marketV2);
  return {legacySummary, legacy, marketV2, v2Input, comparison:compareEconomics(v2Input,legacy,display.legacyScore),
    clarifications:buildClarifications(market,marketV2,decision,input.clarificationContext),
    primaryTrace, marketTrace, mileage:market.comps.map(comp=>({id:comp.id,...calculateMileageAdjustment({comp,targetMileage:market.mileage,assumptions:market.assumptions})}))};
}
export function createReviewSnapshot(input: ReviewInput, displayedLegacy: ValuationOutput) {
  const frozen: ReviewInput={...input,market:{...input.market,comps:input.market.comps.map(safeComp)}};
  return {schema:"lot-logic-engine-review/v1", capturedAt:new Date().toISOString(), input:frozen, displayedLegacy, output:replayReview(frozen)};
}
