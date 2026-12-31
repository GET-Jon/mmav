import type { Marketability } from "@/lib/decision-engine/marketability";
export function MarketabilitySummary({marketability:m}:{marketability:Marketability}) {
  const historical=m.historicalTypicalDays!=null;
  const days=historical?m.historicalTypicalDays:m.activeMedian??m.broadActiveAverage;
  const label=historical?"Historical typical time to sell":m.activeMedian!=null?"Median active listing age":"Average active listing age";
  const scaleMax=Math.max(120,Math.ceil((days??0)*1.25/30)*30);
  const position=Math.max(0,Math.min(100,(days??0)/scaleMax*100));
  return <section className="rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-extrabold text-slate-600">Marketability</p><span className="text-[10px] font-bold text-slate-500">{historical?"Historical sales":days==null?"No timing evidence":"Active listings only"}</span></div>
    {days!=null?<><p className="mt-2 font-semibold text-slate-600">{label}</p><div className="mt-2.5" role="img" aria-label={label+": "+days+" days"}>
      <div className="mb-1 flex justify-between text-[9px] font-bold text-slate-500"><span>Fewer days</span><span>More days</span></div>
      <div className="relative pb-1 pt-8"><div className="relative h-4 rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-orange-400 shadow-inner">
        <div className="absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-700 shadow-[0_4px_14px_rgba(37,99,235,0.35)]" style={{left:position+"%"}}/>
        <div className="absolute -top-1 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full bg-blue-700 px-2 py-1 text-[10px] font-black text-white shadow-md" style={{left:position+"%"}}>{Math.round(days)}d</div>
      </div><div className="mt-2 flex justify-between text-[9px] font-bold text-slate-400"><span>0 days</span><span>{scaleMax}+ days</span></div></div>
    </div></>:<p className="mt-3 font-semibold text-slate-500">Insufficient timing evidence</p>}
    {!historical&&<p className="mt-2 text-[10px] font-semibold text-slate-500">Time to sell: insufficient evidence</p>}
    {m.activeMedian!=null&&m.activeMedian>=75&&<p className="mt-2 text-[10px] font-bold text-amber-800">Aged inventory signal</p>}
    <p className="mt-2 text-[10px] font-bold text-blue-700">Timing evidence{m.activeMedian!=null?` · ${m.activeCount} listings`:historical&&m.historicalCount!=null?` · ${m.historicalCount} sales`:""} →</p>
  </section>;
}
