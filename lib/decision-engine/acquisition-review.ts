import { estimateMarket, withMarketEstimate, type MarketInput, type MarketTrace } from "./market-v2";
import { buildClarifications, applyClarifications, type ClarificationContext, type ClarificationResponses } from "./clarifications";
import { compareEconomics } from "./comparison";
import { assessMarketability, type TimingEvidence } from "./marketability";
import { evaluateV2, type EngineInput } from "./v2";
import { calculateDealerFit } from "../dealer-fit/calculate-dealer-fit";
import { calculateProfileFit } from "../dealer-fit/calculate-profile-fit";
import type { ValuationOutput } from "../../types/evaluation";
/** One versioned result, evaluated once per snapshot; never used to overwrite 1.0 economics. */
export const REVIEW_SCHEMA="lot-logic-acquisition-review/v1";
export function acquisitionReview(market:MarketInput,input:EngineInput,legacy:ValuationOutput,legacyScore:number|null,timing:TimingEvidence={},trace?:(row:MarketTrace)=>void,clarification?:{context?:ClarificationContext;responses?:ClarificationResponses}){
  const baseline=estimateMarket(market);
  const questions=buildClarifications(market,baseline,input,clarification?.context);
  const resolved=applyClarifications(market,baseline,input,questions,clarification?.responses);
  const marketV2=resolved.market===market&&!trace?baseline:estimateMarket(resolved.market,trace);
  const marketInput=withMarketEstimate(resolved.decision,marketV2);
  // Compute financial facts first, without strategy feedback, then apply the
  // existing fit policy exactly once. Older frozen captures retain their score.
  const useProfile = input.purchasingProfile !== undefined;
  const economicDecision=!useProfile && input.dealerFitVehicle ? evaluateV2({...marketInput,dealerFit:undefined}) : null;
  const expected=economicDecision?.scenarios.find(s=>s.name==="Expected");
  const fit=!useProfile && input.dealerFitVehicle ? calculateDealerFit({
    vehicle:{...input.dealerFitVehicle,trim:resolved.market.trim??input.dealerFitVehicle.trim},
    financial:{
      expectedGrossProfit:expected?.profit??null,targetProfit:expected?.requiredProfit??null,
      finalRetailTarget:expected?.resale??null,currentBid:marketInput.valuation.currentBid,
      compConfidence:marketInput.market.manualOverride?"Low":marketV2.confidence==="None"?"Low":marketV2.confidence,
      includedCompCount:marketV2.count,riskGrade:marketInput.condition.riskGrade,
      // Don't let an optimistic exceptional-profit override negate material risk or weak evidence.
      decision:economicDecision?.verdict.startsWith("Pass")?"Pass":economicDecision?.conditional?"Watch / Stretch Only":null,
    }
  }):null;
  const legacyFit=fit?{...fit,cautions:fit.cautions.map(c=>c.startsWith("Validate the resale target")&&marketV2.closeCount>=4
    ?"Close matches exist, but pricing evidence needs verification before relying on the bid guidance.":c)}:null;
  const dealerFit = useProfile ? calculateProfileFit(input.dealerFitVehicle ?? {}, input.purchasingProfile) : legacyFit;
  const v2Input = useProfile ? {...marketInput, dealerFit:dealerFit?.score ?? undefined} : dealerFit ? {...marketInput,dealerFit:dealerFit.score ?? undefined} : marketInput;
  const comparison=compareEconomics(v2Input,legacy,legacyScore);
  const marketability=assessMarketability(resolved.market,marketV2,timing);
  if(marketability.nextAction&&comparison.result.scenarios.length&& !comparison.result.verdict.startsWith("Pass") && !input.searching)
    comparison.result.nextActions.push(marketability.nextAction);
  const snapshot={schema:REVIEW_SCHEMA,decision:comparison.result,retail:comparison.expected?.resale??null,profit:comparison.profit,economics:{expected:comparison.policyScore,downside:comparison.downsideScore,supported:comparison.supportedScore,evidence:comparison.economicsEvidence},marketability,...(dealerFit?{dealerFit}: {})};
  return {marketV2,v2Input,comparison,marketability,dealerFit,snapshot,questions,clarificationApplied:resolved.applied,clarificationResponses:resolved.accepted};
}
export type AcquisitionSnapshot=ReturnType<typeof acquisitionReview>["snapshot"];
/** Saved shadow result only: never re-run valuation or guess for a legacy-only record. */
export function readSavedReview(value:unknown):AcquisitionSnapshot|null {
  if(!value||typeof value!=="object")return null;
  const s=value as Partial<AcquisitionSnapshot>;
  if(s.schema!==REVIEW_SCHEMA||typeof s.decision?.verdict!=="string"||!s.marketability||typeof s.marketability.label!=="string")return null;
  if(![s.retail,s.profit,s.decision.expectedCeiling,s.decision.adverseCeiling].every(n=>n===null||(typeof n==="number"&&Number.isFinite(n))))return null;
  if(s.economics && (![s.economics.expected,s.economics.downside,s.economics.supported].every(n=>n===null||(typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=100))||!["None","Low","Medium","High"].includes(s.economics.evidence)))return null;
  if(s.dealerFit && (typeof s.dealerFit.label!=="string" || (s.dealerFit.score===null ? !("status" in s.dealerFit) || !["unconfigured","insufficient-input"].includes(s.dealerFit.status) : typeof s.dealerFit.score!=="number" || !Number.isFinite(s.dealerFit.score) || s.dealerFit.score<0 || s.dealerFit.score>100)))return null;
  return s as AcquisitionSnapshot;
}
