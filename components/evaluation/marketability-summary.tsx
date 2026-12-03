import type { Marketability } from "@/lib/decision-engine/marketability";
export function MarketabilitySummary({marketability:m}:{marketability:Marketability}) {
  const historical=m.historicalTypicalDays!=null;
  const days=historical?m.historicalTypicalDays:m.activeMedian??m.broadActiveAverage;
  const label=historical?"Historical typical time to sell":m.activeMedian!=null?"Median active listing age":"Average active listing age";
  return <section className="rounded-xl bg-slate-50 p-3 text-xs">
    <div className="flex items-center justify-between"><p className="font-bold">Marketability</p><span className="rounded-full bg-slate-200 px-2 py-1 text-[10px] font-semibold">{historical?"Historical":days==null?"No timing evidence":"Active listings only"}</span></div>
    <div className="mt-3 flex items-baseline gap-2"><strong className="text-2xl">{days==null?"—":days+" days"}</strong><span className="text-slate-500">{days==null?"Insufficient timing evidence":label}</span></div>
    {days!=null&&<div className="mt-3" role="img" aria-label={label+": "+days+" days"}><div className="h-2 rounded-full bg-slate-200"><div className="h-2 rounded-full bg-slate-500" style={{width:Math.min(100,Math.max(0,days/120*100))+"%"}}/></div><div className="mt-1 flex justify-between text-[10px] text-slate-500">{[0,30,60,90,"120+"].map(d=><span key={d}>{d}</span>)}</div></div>}
    {m.activeMedian!=null&&m.activeMedian>=75&&<details className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900"><summary className="cursor-pointer font-bold">⚠ Aged inventory signal ⓘ</summary><p className="mt-1">{m.activeMedian} days median active listing age across {m.activeCount} listings. This is not a prediction of time to sell.</p><p>{m.nextAction}</p></details>}
    {!historical&&<p className="mt-2 font-semibold text-slate-600">Time to sell: insufficient evidence</p>}
    <details className="mt-2 text-slate-600"><summary className="cursor-pointer font-bold text-blue-700">Timing evidence ⓘ</summary><p className="mt-1">{m.caution}</p><p>{m.cohort} · {m.activeCount} active listings{m.historicalCount!=null?" · "+m.historicalCount+" historical listings":""}</p>{m.activeMedian!=null&&historical&&<p>Median active listing age: {m.activeMedian} days</p>}{m.nextAction&&<p>{m.nextAction}</p>}</details>
  </section>;
}
