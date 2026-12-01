import { useState } from "react";
import { buildClarifications, type ClarificationContext } from "@/lib/decision-engine/clarifications";
import { createReviewSnapshot, type ReviewInput } from "@/lib/decision-engine/review-snapshot";
import { type MarketInput } from "@/lib/decision-engine/market-v2";
import type { EngineInput } from "@/lib/decision-engine/v2";
import { acquisitionReview } from "@/lib/decision-engine/acquisition-review";
import type { TimingEvidence } from "@/lib/decision-engine/marketability";
import type { ValuationOutput } from "@/types/evaluation";

const money = (n: number | null) => n === null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", {style:"currency",currency:"USD",maximumFractionDigits:0});
type Value = number | string | null;
type Kind = "money" | "score" | "days" | "text";
type Row = { label:string; a:Value; b:Value; kind:Kind; note:string; shared?:boolean };
const show = (n:Value,k:Kind) => n === null ? "—" : typeof n === "string" ? n : k === "money" ? money(n) : k === "score" ? n+"/100" : k === "days" ? Math.round(n)+"d" : String(n);
function difference(r:Row) {
  if (r.a === null || r.b === null) return "Not comparable";
  if (r.shared) return "Shared";
  if (r.a === r.b) return "Same";
  if(typeof r.a === "number" && typeof r.b === "number") {
    const d=r.b-r.a;
    return (d>0?"+":"−")+(r.kind==="money"?money(Math.abs(d)):Math.abs(d)+(r.kind==="score"?" pts":""));
  }
  return "Different";
}
export function EngineComparison({input,legacy,legacyLabel,legacyScore,marketEvidence,primaryCount,activeAge,soldMedian,marketInput,legacyMarketInput,clarificationContext,timing}: {
  timing?:TimingEvidence;
  input:EngineInput;legacy:ValuationOutput;legacyLabel:string;legacyScore:number|null;
  clarificationContext?:ClarificationContext;marketInput:MarketInput;legacyMarketInput:ReviewInput["legacyMarket"];marketEvidence:string;primaryCount:number;activeAge:number|null;soldMedian:number|null;
}) {
  const review=acquisitionReview(marketInput,input,legacy,legacyScore,timing??{activeAge,soldMedian});
  const {marketV2,marketability}=review;
  const d=marketV2.diagnostics;
  const pct=(n:number|null)=>n===null?"—":Math.round(n*100)+"%";
  const questions=buildClarifications(marketInput,marketV2,input,clarificationContext);
  const scope=JSON.stringify([marketInput.make,marketInput.model,marketInput.year,marketInput.mileage,marketInput.trim,marketInput.fuel,marketInput.drive,input.valuation.currentBid,input.condition.status,questions]);
  const [answers,setAnswers]=useState<{scope:string;values:Record<string,string>}>({scope:"",values:{}});
  const responses=answers.scope===scope?answers.values:{};
  const answer=(id:string,value:string)=>setAnswers({scope,values:{...responses,[id]:value}});
  const unanswered=questions.find(q=>!responses[q.id]);
  const {result:v2,expected,allIn,profit,comparableScore,policyScore}=review.comparison;
  function downloadReview() {
    const snapshot=createReviewSnapshot({market:marketInput,legacyMarket:legacyMarketInput,decision:input,timing,clarificationContext,clarificationResponses:responses,
      display:{legacyLabel,legacyScore,marketEvidence,primaryCount,activeAge,soldMedian}},legacy);
    const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download="lot-logic-engine-review.json";document.body.appendChild(a);a.click();a.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const priced=(input.market.count>0 || input.market.manualOverride) && input.valuation.targetResaleUsed>0 && !input.searching;
  const hasBid=input.valuation.currentBid>0;
  const fit=input.dealerFit??null;
  const rows:Row[]=[
    {label:"Acquisition price",a:hasBid?input.valuation.currentBid:null,b:hasBid?input.valuation.currentBid:null,kind:"money",shared:true,note:"Same entered bid / ask."},
    {label:"Expected sale estimate",a:priced?input.valuation.targetResaleUsed:null,b:expected?.resale??null,kind:"money",note:"2.0 independently weights the available asking prices; dealer overrides are honored by both."},
    {label:"All-in cost",a:hasBid?legacy.allInCost:null,b:allIn,kind:"money",note:"Expected scenario uses the same entered acquisition and cost inputs."},
    {label:"Expected gross profit",a:priced&&hasBid?legacy.expectedGrossProfit:null,b:profit,kind:"money",note:"Sale less all-in cost; provisional when the sale estimate is provisional."},
    {label:"Deal Economics / 100",a:legacyScore,b:comparableScore,kind:"score",note:"Identical legacy scoring formula and 1.0 profit target (80% target attainment, 20% return on capital). Not a confidence or risk score."},
    {label:"Required gross profit",a:priced?legacy.desiredProfitTarget:null,b:expected?.requiredProfit??null,kind:"money",note:"Each engine’s own policy target; 2.0 honors the configured floor and rounds conservatively."},
    {label:"Recommended max buy",a:priced?legacy.maxSmartBid:null,b:v2.expectedCeiling,kind:"money",note:"Acquisition price ceiling before other costs; based on each engine’s expected profit policy."},
    {label:"Dealer fit",a:fit,b:fit,kind:"score",shared:true,note:"Existing dealer fit score; 2.0 does not independently calculate it."},
    {label:"Pricing evidence count",a:input.market.count,b:marketV2.count,kind:"text",note:"2.0 includes eligible additional candidates and removes duplicate vehicles."},
    {label:"Close pricing peers",a:primaryCount,b:marketV2.closeCount,kind:"text",note:"2.0 close peers require matching reported configuration, close mileage and uncapped adjustments."},
    {label:"Market pricing evidence",a:marketEvidence,b:marketV2.confidence,kind:"text",note:"2.0 independently assesses pricing evidence. Not overall decision confidence."},
    {label:"Current active market age",a:activeAge,b:activeAge,kind:"days",shared:true,note:"Active listing age; not a prediction of time to sell."},
    {label:"Recent sold median",a:soldMedian,b:soldMedian,kind:"days",shared:true,note:"Historical sold timing when available; otherwise unknown."},
    {label:"Vehicle risk grade",a:legacy.riskGrade,b:input.condition.riskGrade,kind:"text",shared:true,note:"Existing condition/risk assessment."},
    {label:"Evaluator verdict",a:legacyLabel,b:v2.verdict,kind:"text",note:"2.0 considers downside, missing information and dealer fit in its decision."},
  ];
  return <aside className="mt-4 border-2 border-dashed border-violet-500 bg-violet-50 p-4 text-sm text-slate-950" data-testid="engine-comparison">
    <h2 className="font-black">DEVELOPMENT ONLY — Lot Logic 1.0 vs 2.0</h2>
    <p className="mt-1 text-xs">Same vehicle and costs; 2.0 now independently estimates pricing from available candidates. Experimental. The preview can save a separate versioned 2.0 snapshot for pipeline comparison; the current evaluator and 1.0 saved decision remain authoritative.</p>
    <button type="button" disabled={input.searching} onClick={downloadReview} className="mt-2 rounded border border-violet-400 bg-white px-3 py-2 text-xs font-bold disabled:opacity-50">Download benchmark snapshot (JSON)</button>
    <p className="mt-1 text-xs">Frozen inputs, both engine outputs and qualification traces. Includes listing VINs and your evaluation economics; keep private.</p>
    <section className="mt-3 border border-violet-300 bg-white p-3" aria-label="Material information clarification">
      <h3 className="font-bold">Improve this decision — optional clarification</h3>
      <p className="text-xs mt-1">Only questions with observed decision impact or an explicit configuration conflict appear here. Answers are exploratory and do not modify or save the evaluation.</p>
      {questions.length===0?<p className="mt-2 text-xs">No material clarification identified from the available evidence. Existing uncertainty and review guidance still apply.</p>:<>
        {questions.filter(q=>responses[q.id]).map(q=>{const option=q.options.find(o=>o.value===responses[q.id]);return <div key={q.id} className="mt-2 border-t border-violet-100 pt-2 text-xs">
          <strong>{q.question}</strong> · {option?.label}
          <p>{option?.guidance}</p>
          {option?.retail!==undefined&&<p>Indicative retail: {money(option.retail)} · Indicative max buy: {money(option.ceiling??null)} · {option.count} observed peers</p>}
          {option?.adverseCeiling!==undefined&&<p>Hypothetical adverse max buy: {money(option.adverseCeiling)}</p>}
          <button type="button" className="underline text-violet-700" onClick={()=>{const next={...responses};delete next[q.id];setAnswers({scope,values:next});}}>Change answer</button>
        </div>})}
        {unanswered&&<div className="mt-3 border-t border-violet-200 pt-3">
          <strong>{unanswered.question}</strong><p className="mt-1 text-xs">{unanswered.why}</p>
          <div className="mt-2 flex flex-wrap gap-2">{unanswered.options.map(o=><button type="button" key={o.value} onClick={()=>answer(unanswered.id,o.value)} className="rounded border border-violet-300 px-3 py-2 text-xs font-semibold hover:bg-violet-100">{o.label}</button>)}</div>
        </div>}
        {!unanswered&&<p className="mt-2 text-xs font-semibold">Clarification complete for this review. Unknown answers remain unresolved; the original verdict is still in force.</p>}
      </>}
    </section>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[740px] border-collapse bg-white text-left text-xs">
        <thead><tr>{["Metric","1.0 — current","2.0 — shadow","Difference (2.0 − 1.0)"].map(c=><th className="border border-violet-200 bg-violet-100 p-2" key={c}>{c}</th>)}</tr></thead>
        <tbody>{rows.map(r=><tr key={r.label} className={!r.shared&&r.a!==null&&r.b!==null&&r.a!==r.b?"bg-amber-50":""}>
          <th className="border border-violet-200 p-2">{r.label}</th><td className="border border-violet-200 p-2">{show(r.a,r.kind)}</td><td className="border border-violet-200 p-2">{show(r.b,r.kind)}</td><td className="border border-violet-200 p-2"><strong>{difference(r)}</strong><p className="mt-1 text-slate-600">{r.note}</p></td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="mt-2 text-xs">1.0 persisted decision field: <strong>{legacy.decision}</strong> (distinct from evaluator wording). 2.0 is saved separately only in the review environment. “—” means unavailable, not zero.</p>
    <div className="mt-4 border border-violet-300 bg-white p-3">
      <h3 className="font-bold">2.0 market evidence — independent weighted asking-price estimate</h3>
      <p>Retail: <strong>{money(marketV2.retail)}</strong> · Illustrative range: {money(marketV2.low)}–{money(marketV2.high)} · Evidence: {marketV2.confidence}</p>
      <p>{marketV2.count} unique pricing candidates · {marketV2.closeCount} configuration-qualified close peers · {marketV2.adjustedCount} market-adjusted peers · {marketV2.effectiveCount} effective sample size</p>
      {d&&<div className="mt-2 border-t border-violet-100 pt-2 text-xs">
        <p><strong>Close-peer valuation confidence: {marketV2.confidence}</strong> · <strong>Broader market price variability: {d.variability}</strong></p>
        <p>Close-peer effective count: {d.closeEffectiveCount} · Close-peer weight share: {pct(d.closeWeightShare)} · Close-peer central spread: {pct(d.closeCentralSpread)} · Close-peer full spread: {pct(d.closeFullSpread)} · Weighted estimate vs close median: {pct(d.medianDivergence)}</p>
        <p>Full-market central spread: {pct(d.broadCentralSpread)} · Full-market spread: {pct(d.broadFullSpread)} · Minimum downside price stress: {pct(d.minimumResaleStress)}</p>
        <p>Confidence is evidence quality, not probability of sale. Broader disagreement remains part of the range and downside decision.</p>
      </div>}
      {marketV2.rangeDiagnostics && <div className="mt-2 border-t border-violet-100 pt-2 text-xs">
        <p><strong>Planning range basis</strong> — not a calibrated sale-price interval.</p>
        <p>Weighted listing spread: {marketV2.rangeDiagnostics.observedLow===null?"Insufficient effective listings":money(marketV2.rangeDiagnostics.observedLow)+"–"+money(marketV2.rangeDiagnostics.observedHigh)} · Policy stress: {money(marketV2.rangeDiagnostics.stressLow)}–{money(marketV2.rangeDiagnostics.stressHigh)}</p>
        {marketV2.rangeDiagnostics.trimLow!==null&&<p>Unresolved trim scenarios ({marketV2.rangeDiagnostics.trimCohortCount} supported cohorts): {money(marketV2.rangeDiagnostics.trimLow)}–{money(marketV2.rangeDiagnostics.trimHigh)}. Confirm trim to narrow uncertainty; the upper scenario is not a recommended bid.</p>}
      </div>}
      {input.market.manualOverride && <p className="font-bold">Dealer retail override is active; both decisions use it instead of the independent estimate.</p>}
      {marketV2.reasons.map(r=><p key={r} className="text-xs">• {r}</p>)}
      <details className="mt-2"><summary className="cursor-pointer">Inspect pricing influence by listing</summary>
        {marketV2.peers.map(p=><p key={p.id} className="text-xs">{p.label} · {p.classification} · {money(p.price)} subject-equivalent asking price · {Math.round(p.weight/marketV2.peers.reduce((s,q)=>s+q.weight,0)*100)}% weight · {p.notes.join("; ")}</p>)}
      </details>
    </div>
    <div className="mt-4 border border-violet-300 bg-white p-3">
      <h3 className="font-bold">2.0 marketability — {marketability.label}</h3>
      <p>{marketability.activeMedian===null?"No sufficiently sampled qualified listing age":`Median active age: ${marketability.activeMedian} days · ${marketability.activeCount} unique listings · ${marketability.cohort}`}</p>
      {marketability.broadActiveAverage!==null&&<p className="text-xs">Broader search average age: {marketability.broadActiveAverage} days (context only, not a sell-through estimate).</p>}
      <p>Historical provider timing: {marketability.historicalTypicalDays===null?"Unavailable / insufficient":`${marketability.historicalTypicalDays} days · ${marketability.historicalCount} observations`}</p>
      <p className="text-xs">{marketability.caution}</p>
    </div>
    <div className="mt-4 border border-violet-300 bg-white p-3">
      <h3 className="font-bold">2.0 only — downside resilience &amp; decision guidance</h3>
      <p className="mt-1">Opportunity: <strong>{v2.opportunity}</strong> · Overall evidence confidence: <strong>{v2.confidence}</strong> · {v2.conditional?"Conditional":"Evidence and tested economics support pursuit"}</p>
      <p>Economics score using 2.0’s own target: <strong>{show(policyScore,"score")}</strong> · Expected profit headroom: <strong>{money(v2.cushion)}</strong> · Adverse max buy: <strong>{money(v2.adverseCeiling)}</strong></p>
      {v2.reasons.map(r=><p key={r} className="text-xs">• {r}</p>)}
      <p className="mt-2 text-xs">Scenarios are illustrative stress tests, not calibrated probabilities.</p>
      <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[550px] border-collapse text-left text-xs">
        <thead><tr>{["Scenario","Sale","Other costs","Gross profit","Required profit","Max buy"].map(c=><th className="border border-violet-200 p-2" key={c}>{c}</th>)}</tr></thead>
        <tbody>{v2.scenarios.map(s=><tr key={s.name}><th className="border border-violet-200 p-2">{s.name}</th>{[s.resale,s.additionalCosts,s.profit,s.requiredProfit,s.maxBuy].map((n,i)=><td key={i} className="border border-violet-200 p-2">{money(n)}</td>)}</tr>)}</tbody>
      </table></div>
      {v2.nextActions.length>0&&<div className="mt-3"><strong>Next best actions</strong><ol className="list-decimal pl-5">{v2.nextActions.map(a=><li key={a}>{a}</li>)}</ol></div>}
      <details className="mt-3 text-xs"><summary className="cursor-pointer">Scenario assumptions &amp; limitations</summary>{v2.assumptions.map(a=><p key={a}>{a}</p>)}</details>
    </div>
  </aside>;
}
