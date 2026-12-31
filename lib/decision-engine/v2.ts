/** Experimental shadow engine. Pure, deterministic and never used to save or bill an evaluation. */
import type { DealerFitVehicleInput } from "../dealer-fit/types";
import type { DealerPurchasingProfile } from "../dealer-fit/calculate-profile-fit";
import type { ValuationInput, RiskGrade } from "../../types/evaluation";

export type Evidence = "High" | "Medium" | "Low" | "None";
export type Condition = "clear" | "unknown" | "unreviewed" | "issues";
export type EngineInput = {
  valuation: ValuationInput;
  market: { count: number; closeCount?: number; confidence: Evidence; low?: number; high?: number; median?: number; provisional?: boolean; manualOverride?: boolean; variability?: "Insufficient" | "Low" | "Moderate" | "High"; minimumResaleStress?: number };
  condition: { status: Condition; reviewed: boolean; materialRisk: boolean; riskGrade: RiskGrade; lowCost?: number; highCost?: number };
  dealerFit?: number;
  /** Vehicle attributes for dealer fit. Historical exports without a purchasingProfile use the old policy. */
  purchasingProfile?: DealerPurchasingProfile | null;
  dealerFitVehicle?: DealerFitVehicleInput;
  searching?: boolean;
  minimumProfit?: number;
};
type Scenario = { name: string; resale: number; additionalCosts: number; profit: number | null; requiredProfit: number; maxBuy: number | null };
export type DecisionResult = {
  verdict: string; opportunity: string; confidence: Evidence; reasons: string[]; nextActions: string[];
  scenarios: Scenario[]; expectedCeiling: number | null; adverseCeiling: number | null;
  cushion: number | null; assumptions: string[]; conditional: boolean;
};
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const nonnegative = (n: unknown): n is number => finite(n) && n >= 0;
const positive = (n: unknown): n is number => finite(n) && n > 0;
const money=(n:number)=>n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
const roundDown = (n: number) => Math.floor(n / 100) * 100;
const roundUp = (n: number) => Math.ceil(n / 100) * 100;

export function evaluateV2(input: EngineInput): DecisionResult {
  const { valuation: v, market, condition } = input;
  const reasons: string[] = [], nextActions: string[] = [], assumptions: string[] = [];
  const result: DecisionResult = { verdict: "Incomplete evaluation", opportunity: "Unpriced", confidence: "None", reasons, nextActions, scenarios: [], expectedCeiling: null, adverseCeiling: null, cushion: null, assumptions, conditional: true };
  const validCosts = Object.values(v.costs).every(nonnegative);
  const validPrice = positive(v.currentBid);
  const hasMarket = market.count > 0 && positive(v.targetResaleUsed);
  const manual = !!market.manualOverride && positive(v.targetResaleUsed);
  const hardAvoid = v.hasAvoidFlag || condition.riskGrade === "High/Avoid";
  const material = condition.materialRisk || condition.riskGrade === "High";
  const unknown = condition.status === "unknown" || condition.status === "unreviewed" || !condition.reviewed;
  const confidence: Evidence = !hasMarket ? "None" : market.provisional || manual ? "Low" : market.confidence === "High" && market.count >= 8 ? "High" : market.confidence !== "Low" && market.confidence !== "None" && market.count >= 4 ? "Medium" : "Low";
  result.confidence = unknown && confidence === "High" ? "Medium" : material && confidence === "High" ? "Medium" : confidence;
  if (hardAvoid) { result.verdict = "Pass — unacceptable risk"; reasons.push("Explicit avoid flag or avoid-grade risk."); nextActions.push("Do not commit capital while the avoid-grade risk remains."); }
  if (!validCosts || !nonnegative(v.targetProfit) || !nonnegative(v.currentBid)) {
    reasons.push("Prices, profit target and costs must be finite and nonnegative."); nextActions.push("Correct invalid deal inputs."); return result;
  }
  if (input.searching) { if (!hardAvoid) result.verdict = "Market search in progress"; if(!hardAvoid)nextActions.push("Wait for current search results."); return result; }
  if (!hasMarket && !manual) {
    if (!hardAvoid) result.verdict = "More market evidence needed";
    reasons.push("No verified resale basis; no acquisition ceiling can be supported.");
    if(!hardAvoid)nextActions.push("Find relevant comps or supply an explicitly provisional resale estimate.");
    return result;
  }
  const c = v.costs;
  const recon = c.recon + c.conditionRiskAdd + c.titleHistoryRiskAdd;
  const costs = Object.values(c).reduce((a,b)=>a+b,0);
  const preRecon = c.auctionFee+c.transport+c.detailAdmin+c.generalRiskReserve+c.brandRiskAdd;
  const floor = Math.max(2500, nonnegative(input.minimumProfit) ? input.minimumProfit : 0, v.targetProfit);
  const resale = v.targetResaleUsed;
  const confidenceStress = confidence === "High" ? .05 : confidence === "Medium" ? .10 : .15;
  const spread = Math.max(confidenceStress, nonnegative(market.minimumResaleStress)&&market.minimumResaleStress<=1?market.minimumResaleStress:0);
  // Stress bounds are illustrative policy assumptions until calibrated against completed deals.
  const observedLow = positive(market.low) && positive(market.median) ? resale * market.low / market.median : resale;
  const observedHigh = positive(market.high) && positive(market.median) ? resale * market.high / market.median : resale;
  const adverseResale = Math.max(0, Math.min(resale*(1-spread),observedLow));
  const favorableResale = Math.max(resale*(1+spread),observedHigh);
  const conditionLow = nonnegative(condition.lowCost) ? Math.min(recon,condition.lowCost) : recon;
  const conditionHigh = nonnegative(condition.highCost) ? Math.max(recon,condition.highCost) : recon;
  const stress = unknown || material ? Math.max(2000, resale*.05) : Math.max(500,recon*.25);
  const adverseCost = costs + Math.max(conditionHigh-recon,stress);
  const favorableCost = Math.max(0,costs-recon+conditionLow);
  assumptions.push("Resale stress: ±"+Math.round(spread*100)+"% minimum, widened by observed comp range when available (not probabilities).");
  assumptions.push("Adverse recon stress: greater of available condition range or $"+Math.round(stress).toLocaleString("en-US")+"; ordinary costs unchanged.");
  assumptions.push("Profit floor: max of $2,500, configured floor and dealer target; automatic 20% pre-recon acquisition-basis target.");
  if (manual) assumptions.push("Dealer resale override is provisional; it is not independent market evidence.");
  const scenario = (name: string, sale: number, add: number): Scenario => {
    sale = Math.round(sale); add = Math.round(add);
    // Closed-form equivalent to the original fixed-point target, with conservative rounding.
    const autoTarget = Math.max(.2*preRecon, (sale-add+preRecon)/6);
    const requiredProfit = roundUp(Math.max(floor,autoTarget));
    const raw = sale-add-requiredProfit;
    return {name,resale:sale,additionalCosts:add,profit:validPrice?sale-add-v.currentBid:null,requiredProfit,maxBuy:raw>=100?roundDown(raw):null};
  };
  const f = scenario("Favorable",favorableResale,favorableCost), e = scenario("Expected",resale,costs), a = scenario("Adverse",adverseResale,adverseCost);
  result.scenarios=[f,e,a]; result.expectedCeiling=e.maxBuy; result.adverseCeiling=a.maxBuy;
  result.cushion=e.profit===null?null:e.profit-e.requiredProfit;
  if (validPrice) {
    const within=(s:Scenario)=>s.maxBuy!==null&&v.currentBid<=s.maxBuy;
    result.opportunity=within(a)?"Resilient":within(e)?"Promising / sensitive":within(f)?"Speculative upside":"Economically unattractive";
  } else result.opportunity="Price-dependent";
  if(hardAvoid) return result;
  if (validPrice && e.maxBuy!==null && v.currentBid<=e.maxBuy && (a.maxBuy===null||v.currentBid>a.maxBuy)) {
    reasons.push("The entered bid meets the expected acquisition limit but not the conservative limit.");
    nextActions.push(a.maxBuy!==null ? `Negotiate toward ${money(a.maxBuy)} for downside protection (${money(v.currentBid-a.maxBuy)} below your bid). In the adverse scenario, profit is estimated at ${money(a.profit??0)} against a ${money(a.requiredProfit)} target.` : "No conservative buying limit is supported; verify the downside before committing capital.");
  }
  if (!hasMarket || confidence==="Low") { reasons.push("Resale evidence is provisional or limited."); nextActions.push((market.closeCount ?? 0) >= 4 ? "Review low- and high-priced close peers for condition, title, equipment and listing quality; verify the resale assumption." : "Improve comparable evidence; verify the resale assumption."); }
  if (market.variability==="High") { reasons.push("Broader adjusted asking prices disagree substantially; valuation evidence and broader market variability are separate."); nextActions.push("Verify the source of broad market price disagreement."); }
  if (material) { reasons.push("Material vehicle risk needs independent verification."); nextActions.unshift("Resolve the material risk before committing capital."); }
  else if (unknown) { reasons.push("Condition is incomplete; adverse costs include an uncalibrated stress allowance."); nextActions.unshift("Confirm major mechanical, structural and title issues."); }
  if (finite(input.dealerFit) && input.dealerFit<55) { reasons.push("Limited dealer fit; economics alone may not reflect inventory strategy."); nextActions.push("Confirm fit with dealership purchasing strategy."); }
  if (!validPrice) { nextActions.push("Enter the acquisition price to assess attractiveness."); if(!hardAvoid)result.verdict="Price needed — indicative ceiling only"; return result; }
  if(material) { result.verdict="Review material risk"; return result; }
  if(e.maxBuy===null) { result.verdict=f.maxBuy===null?"No viable bid in tested range":"Speculative only — no expected viable bid"; return result; }
  if(v.currentBid>e.maxBuy) { result.verdict=f.maxBuy!==null && v.currentBid<=f.maxBuy?"Above buy target — speculative upside":"Above buy target"; nextActions[unknown?"push":"unshift"](`Your bid is ${money(v.currentBid-e.maxBuy)} above the expected acquisition limit of ${money(e.maxBuy)}. Negotiate below that limit or pass if the economics cannot be improved.`);
    if(a.maxBuy!==null)nextActions.push(`For downside protection, target ${money(a.maxBuy)} or less.`); return result; }
  if(!hasMarket || confidence==="Low") { result.verdict="Worth investigating — verify market evidence"; return result; }
  if(unknown || (finite(input.dealerFit)&&input.dealerFit<55)) { result.verdict=result.opportunity==="Resilient"?"Worth investigating — verify key unknowns":"Worth investigating"; return result; }
  if(a.maxBuy===null||v.currentBid>a.maxBuy) { result.verdict="Worth investigating — sensitive to downside"; return result; }
  if(market.variability==="High"){ result.verdict="Worth investigating — verify market variability"; return result; }
  result.verdict="Worth pursuing"; result.conditional=false; return result;
}
