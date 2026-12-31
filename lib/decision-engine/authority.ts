import type { Assumptions } from "../../types/assumptions";
import type { EvaluationCosts, ValuationInput } from "../../types/evaluation";
import type { MarketComp } from "../../types/comps";
import { excludeSubjectVinComps } from "../autodev/qualified-comps";
import { calculateValuation } from "../valuation";
import { acquisitionReview, readSavedReview, type AcquisitionSnapshot } from "./acquisition-review";
import type { MarketInput } from "./market-v2";
import type { EngineInput } from "./v2";
import type { TimingEvidence } from "./marketability";
import type { ClarificationContext, ClarificationResponses } from "./clarifications";

// Separate from review mode: the default deployment remains unchanged.
export const authorityEnabled = () => process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY === "1";
export const engineV2Enabled = () => authorityEnabled() || process.env.NEXT_PUBLIC_LL_ENGINE_REVIEW === "1";
export const AUTHORITY_SCHEMA = "lot-logic-authoritative-decision/v1";

export type AuthorityRequest = {
  market: Omit<MarketInput, "comps" | "assumptions">;
  decision: Omit<EngineInput, "valuation">;
  timing: TimingEvidence;
  context?: ClarificationContext;
  responses?: ClarificationResponses;
  expected: AcquisitionSnapshot;
};
export type AuthorityRecord = { schema: typeof AUTHORITY_SCHEMA; snapshot: AcquisitionSnapshot };
const record = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const nonnegative = (v: unknown) => finite(v) && v >= 0;
const costKeys: (keyof EvaluationCosts)[] = ["auctionFee","transport","recon","detailAdmin","generalRiskReserve","brandRiskAdd","titleHistoryRiskAdd","conditionRiskAdd"];

// JSONB may reorder object properties. Do not let property order invalidate parity.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));
  return value;
}
export const sameAcquisitionSnapshot = (a: unknown,b: unknown) => JSON.stringify(canonical(a))===JSON.stringify(canonical(b));

export function readAuthorityRecord(value: unknown): AuthorityRecord | null {
  const candidate = record(value);
  if(candidate.schema!==AUTHORITY_SCHEMA) return null;
  const snapshot=readSavedReview(candidate.snapshot);
  if(!snapshot || !Array.isArray(snapshot.decision.nextActions) || !snapshot.decision.nextActions.every(a=>typeof a==="string") ||
      !Array.isArray(snapshot.decision.scenarios) || !Array.isArray(snapshot.decision.reasons) ||
      !Array.isArray(snapshot.decision.assumptions) || !snapshot.economics) return null;
  return {schema:AUTHORITY_SCHEMA,snapshot};
}

/** Recompute from submitted evidence and frozen dealer assumptions, never from
 * the client's derived recommendation. This does not authenticate listing or
 * condition evidence against providers. A mismatch blocks persistence. */
export function recomputeAuthority(body: Record<string, unknown>) {
  const request=record(body.decisionAuthorityInput) as unknown as AuthorityRequest;
  const valuation=record(body.valuationInput) as unknown as ValuationInput;
  const assumptions=record(body.assumptionsSnapshot) as unknown as Assumptions;
  const costs=record(valuation.costs);
  if(!request.market || !request.decision || !request.expected || request.decision.searching!==false ||
      !finite(valuation.currentBid) || valuation.currentBid<=0 || !nonnegative(valuation.targetResaleUsed) ||
      !nonnegative(valuation.targetProfit) || !nonnegative(valuation.totalRiskPoints) ||
      !costKeys.every(k=>nonnegative(costs[k])) || Object.keys(costs).length!==costKeys.length ||
      !assumptions.bidSettings || !assumptions.compSettings || !Array.isArray(body.comps) || body.comps.length>2000 ||
      !finite(request.market.mileage) || request.market.mileage<=0 || request.market.mileage!==body.targetMileage ||
      !finite(request.market.year) || request.market.year<1886 || !request.market.make || !request.market.model ||
      !request.decision.condition || !["clear","unknown","unreviewed","issues"].includes(request.decision.condition.status) ||
      typeof request.decision.condition.reviewed!=="boolean" || typeof request.decision.condition.materialRisk!=="boolean" ||
      !request.decision.market || typeof request.decision.market.manualOverride!=="boolean")
    throw new Error("Incomplete or invalid 2.0 decision inputs. Reopen the evaluation and try again.");
  const decoded=record(body.decodedVehicle), manual=record(body.manualVehicle);
  const subjectYear=Number(decoded.year || manual.year);
  const normalizeIdentity=(value:unknown)=>typeof value==="string"?value.trim().toUpperCase().replace(/\s+/g," "):"";
  if(subjectYear!==request.market.year ||
      normalizeIdentity(decoded.make||manual.make)!==normalizeIdentity(request.market.make) ||
      normalizeIdentity(decoded.model||manual.model)!==normalizeIdentity(request.market.model))
    throw new Error("Vehicle identity changed. Review the evaluation before saving.");
  const manualOverride=finite(body.finalTargetOverride)&&body.finalTargetOverride>0;
  if(request.decision.market.manualOverride!==manualOverride ||
      (manualOverride && valuation.targetResaleUsed!==body.finalTargetOverride))
    throw new Error("Resale override changed. Review the evaluation before saving.");
  const legacy=calculateValuation(valuation,assumptions);
  if(request.decision.condition.riskGrade!==legacy.riskGrade) throw new Error("Risk assessment changed. Review before saving.");
  const subjectVin=String(decoded.vin || body.vin || "");
  const comps=excludeSubjectVinComps(body.comps as MarketComp[],subjectVin);
  const market:MarketInput={...request.market,comps,assumptions};
  const decision:EngineInput={...request.decision,valuation,minimumProfit:assumptions.bidSettings.minimumTargetProfit,
    purchasingProfile:assumptions.purchasingProfile??null};
  const review=acquisitionReview(market,decision,legacy,null,request.timing,undefined,{context:request.context,responses:request.responses});
  const snapshot=review.snapshot;
  if(!readAuthorityRecord({schema:AUTHORITY_SCHEMA,snapshot}) || !sameAcquisitionSnapshot(snapshot,request.expected))
    throw new Error("The server decision differs from the displayed decision. Refresh and review before saving.");
  const authoritativeDecision:AuthorityRecord={schema:AUTHORITY_SCHEMA,snapshot};
  // Persist the actual replay context, without duplicating comps, assumptions,
  // the raw valuation or the client-provided expected result.
  const {comps:_comps,assumptions:_assumptions,...marketEvidence}=market;
  const {valuation:_valuation,...decisionEvidence}=decision;
  const authorityEvidence={market:marketEvidence,decision:decisionEvidence,timing:request.timing,context:request.context,responses:request.responses};
  return {authoritativeDecision,legacy,authorityEvidence,completionEvidence:authorityCompletionEvidence(review)};
}

export function authorityFields(snapshot: AcquisitionSnapshot) {
  return {target_resale_used:snapshot.retail,expected_gross_profit:snapshot.profit,decision:snapshot.decision.verdict,
    safe_bid:snapshot.decision.adverseCeiling,max_smart_bid:snapshot.decision.expectedCeiling,stretch_bid:null};
}

/** Never manufacture a 2.0 decision from a 1.0 record or an old shadow review.
 * The legacy columns are deliberately retained to support rollback and unrelated
 * consumers. An invalid canonical record fails closed, not back to legacy prices. */
export function projectAuthority<T extends object>(row:T,raw:unknown,enabled=authorityEnabled()) {
  if(!enabled || raw==null) return {...row,decision_version:"legacy" as const,canonical_review:null};
  const authority=readAuthorityRecord(raw);
  return authority ? {...row,...authorityFields(authority.snapshot),decision_version:"v2" as const,canonical_review:authority.snapshot}
    : {...row,target_resale_used:null,expected_gross_profit:null,decision:"Decision unavailable — reopen evaluation",safe_bid:null,max_smart_bid:null,stretch_bid:null,decision_version:"invalid" as const,canonical_review:null};
}

/** Completion requires a priced result AND independent market evidence, not
 * merely a dealer-entered resale amount or a legacy included-listing count. */
export function authorityCompletionEvidence(review: ReturnType<typeof acquisitionReview> | null | undefined) {
  const count=review?.marketV2.count??0;
  const hasUsableValuation=count>0 && finite(review?.marketV2.retail) && review.marketV2.retail>0 &&
    finite(review?.snapshot.retail) && review.snapshot.retail>0;
  return {hasUsableValuation,valuationCompCount:hasUsableValuation?count:0};
}
