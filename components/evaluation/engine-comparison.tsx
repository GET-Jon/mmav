import type { EngineInput } from "@/lib/decision-engine/v2";
import { evaluateV2 } from "@/lib/decision-engine/v2";
import type { ValuationOutput } from "@/types/evaluation";

const money = (n: number | null) => n === null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-US", {style:"currency",currency:"USD",maximumFractionDigits:0});
export function EngineComparison({input,legacy,legacyLabel}: {input:EngineInput;legacy:ValuationOutput;legacyLabel:string}) {
  const v2 = evaluateV2(input);
  return <aside className="mt-4 border-2 border-dashed border-violet-500 bg-violet-50 p-4 text-sm text-slate-950" data-testid="engine-comparison">
    <h2 className="font-black">DEVELOPMENT ONLY — Lot Logic 1.0 vs 2.0</h2>
    <p className="mt-1 text-xs">Same evaluation inputs. 2.0 is experimental and read-only; it never changes the verdict, pipeline, AI summary, billing or saved data. Scenario ranges are illustrative stress tests, not probabilities.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="border border-slate-300 bg-white p-3">
        <h3 className="font-bold">1.0 — current engine</h3>
        <p>Evaluator: <strong>{legacyLabel}</strong></p>
        <p>Saved decision: <strong>{legacy.decision}</strong></p>
        <p>Estimated sale: {money(input.valuation.targetResaleUsed)}</p>
        <p>All-in: {money(legacy.allInCost)}</p>
        <p>Gross profit: {money(legacy.expectedGrossProfit)}</p>
        <p>Required profit: {money(legacy.desiredProfitTarget)}</p>
        <p>Max buy: {money(legacy.maxSmartBid)}</p>
        <p>Risk: {legacy.riskGrade}</p>
        <p>Market confidence: {input.market.confidence}</p>
      </div>
      <div className="border border-violet-300 bg-white p-3">
        <h3 className="font-bold">2.0 — shadow engine</h3>
        <p>Verdict: <strong>{v2.verdict}</strong></p>
        <p>Opportunity: {v2.opportunity}</p>
        <p>Confidence: {v2.confidence}</p>
        <p>Expected ceiling: {money(v2.expectedCeiling)}</p>
        <p>Adverse ceiling: {money(v2.adverseCeiling)}</p>
        <p>Expected profit headroom: {money(v2.cushion)}</p>
        <p>{v2.conditional?"Conditional / not an unconditional endorsement":"Evidence and tested economics support pursuit"}</p>
        {v2.reasons.map(r=><p key={r} className="text-xs">• {r}</p>)}
      </div>
    </div>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[550px] border-collapse text-left text-xs">
        <thead><tr>{["Scenario","Sale","Other costs","Gross profit","Required profit","Max buy"].map(c=><th className="border border-violet-200 p-2" key={c}>{c}</th>)}</tr></thead>
        <tbody>{v2.scenarios.map(s=><tr key={s.name}><th className="border border-violet-200 p-2">{s.name}</th>{[s.resale,s.additionalCosts,s.profit,s.requiredProfit,s.maxBuy].map((n,i)=><td key={i} className="border border-violet-200 p-2">{money(n)}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {v2.nextActions.length>0&&<div className="mt-3"><strong>Next best actions</strong><ol className="list-decimal pl-5">{v2.nextActions.map(a=><li key={a}>{a}</li>)}</ol></div>}
    <details className="mt-3 text-xs"><summary className="cursor-pointer">Scenario assumptions &amp; limitations</summary>{v2.assumptions.map(a=><p key={a}>{a}</p>)}</details>
  </aside>;
}
