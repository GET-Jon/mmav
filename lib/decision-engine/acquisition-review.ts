import { estimateMarket, withMarketEstimate, type MarketInput, type MarketTrace } from "./market-v2";
import { buildClarifications, applyClarifications, type ClarificationContext, type ClarificationResponses } from "./clarifications";
import { compareEconomics } from "./comparison";
import { assessMarketability, type TimingEvidence } from "./marketability";
import type { EngineInput } from "./v2";
import type { ValuationOutput } from "../../types/evaluation";
/** One versioned result, evaluated once per snapshot; never used to overwrite 1.0 economics. */
export const REVIEW_SCHEMA="lot-logic-acquisition-review/v1";
export function acquisitionReview(market:MarketInput,input:EngineInput,legacy:ValuationOutput,legacyScore:number|null,timing:TimingEvidence={},trace?:(row:MarketTrace)=>void,clarification?:{context?:ClarificationContext;responses?:ClarificationResponses}){
  const baseline=estimateMarket(market);
  const questions=buildClarifications(market,baseline,input,clarification?.context);
  const resolved=applyClarifications(market,baseline,input,questions,clarification?.responses);
  const marketV2=resolved.market===market&&!trace?baseline:estimateMarket(resolved.market,trace);
  const v2Input=withMarketEstimate(resolved.decision,marketV2);
  const comparison=compareEconomics(v2Input,legacy,legacyScore);
  const marketability=assessMarketability(resolved.market,marketV2,timing);
  if(marketability.nextAction&&comparison.result.scenarios.length&& !comparison.result.verdict.startsWith("Pass") && !input.searching)
    comparison.result.nextActions.push(marketability.nextAction);
  const snapshot={schema:REVIEW_SCHEMA,decision:comparison.result,retail:comparison.expected?.resale??null,profit:comparison.profit,marketability};
  return {marketV2,v2Input,comparison,marketability,snapshot,questions,clarificationApplied:resolved.applied,clarificationResponses:resolved.accepted};
}
export type AcquisitionSnapshot=ReturnType<typeof acquisitionReview>["snapshot"];
/** Saved shadow result only: never re-run valuation or guess for a legacy-only record. */
export function readSavedReview(value:unknown):AcquisitionSnapshot|null {
  if(!value||typeof value!=="object")return null;
  const s=value as Partial<AcquisitionSnapshot>;
  if(s.schema!==REVIEW_SCHEMA||typeof s.decision?.verdict!=="string"||!s.marketability||typeof s.marketability.label!=="string")return null;
  if(![s.retail,s.profit,s.decision.expectedCeiling,s.decision.adverseCeiling].every(n=>n===null||(typeof n==="number"&&Number.isFinite(n))))return null;
  return s as AcquisitionSnapshot;
}
