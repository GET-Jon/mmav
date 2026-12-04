import { redactExportCredentials } from "../export-redaction";
/** Development-only, local download. No network, persistence or evaluator mutation. */
import { type ClarificationContext } from "./clarifications";
import { calculateCompSummary, calculateMileageAdjustment } from "../comps";
import type { PrimaryTrace } from "../comps-pricing-cohort";
import { calculateValuation } from "../valuation";
import { acquisitionReview } from "./acquisition-review";
import type { TimingEvidence } from "./marketability";
import { type MarketInput, type MarketTrace } from "./market-v2";
import type { EngineInput } from "./v2";
import type { MarketComp } from "../../types/comps";
import type { ValuationOutput } from "../../types/evaluation";

type LegacyMarketInput = Omit<Parameters<typeof calculateCompSummary>[0], "comps" | "assumptions" | "trace">;
export type ReviewInput = {
  market: MarketInput;
  legacyMarket: LegacyMarketInput;
  decision: EngineInput;
  clarificationContext?: ClarificationContext;
  timing?: TimingEvidence;
  clarificationMode?: "applied-v1";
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
  const review=acquisitionReview(market,decision,legacy,display.legacyScore,input.timing??{activeAge:display.activeAge,soldMedian:display.soldMedian},r=>marketTrace.push(r),{context:input.clarificationContext,responses:input.clarificationMode==="applied-v1"?input.clarificationResponses:undefined});
  const {marketV2}=review;
  return {legacySummary, legacy, ...review,
    clarifications:review.questions,
    primaryTrace, marketTrace, mileage:market.comps.map(comp=>({id:comp.id,...calculateMileageAdjustment({comp,targetMileage:market.mileage,assumptions:market.assumptions})}))};
}
export function createReviewSnapshot(input: ReviewInput, displayedLegacy: ValuationOutput) {
  const frozen: ReviewInput={...input,market:{...input.market,comps:input.market.comps.map(safeComp)}};
  const sanitized=redactExportCredentials(frozen) as ReviewInput;
  return {schema:"lot-logic-engine-review/v1", capturedAt:new Date().toISOString(), input:sanitized, displayedLegacy, output:replayReview(sanitized)};
}
