import type { Clarification, ClarificationResponses } from "@/lib/decision-engine/clarifications";
const money=(n:number|null)=>n===null?"—":n.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0});
export function MarketClarification({questions,responses,onAnswer,applied,retail,ceiling,authoritative}:{
  questions:Clarification[];responses:ClarificationResponses;onAnswer:(id:string,value:string)=>void;
  applied:string[];retail:number|null;ceiling:number|null;authoritative:boolean;
}){
  if(!questions.length)return null;
  return <section className="mt-4 rounded-2xl border border-violet-200 bg-white p-4 text-sm" aria-label={authoritative?"Optional market clarification":"Optional 2.0 market clarification"}>
    <h3 className="font-bold text-slate-950">Improve this decision <span className="text-xs text-violet-700">{authoritative?"· Optional":"· Optional · 2.0 preview"}</span></h3>
    <p className="mt-1 text-xs text-slate-600">Answer only if you know. You can continue to the verdict without answering.{!authoritative&&" This does not change the existing 1.0 evaluation."}</p>
    {questions.map(q=><fieldset key={q.id} className="mt-3 border-t border-slate-100 pt-3">
      <legend className="font-semibold">{q.question}</legend><p className="text-xs text-slate-600">{q.why}</p>
      <div className="mt-2 flex flex-wrap gap-2">{q.options.map(o=><button key={o.value} type="button" aria-pressed={responses[q.id]===o.value} onClick={()=>onAnswer(q.id,o.value)} className={"rounded-lg border px-3 py-2 text-xs font-semibold "+(responses[q.id]===o.value?"border-violet-700 bg-violet-100 text-violet-900":"border-slate-300 bg-white text-slate-900 hover:bg-slate-50")}>{o.label}</button>)}</div>
      {responses[q.id]&&<p className="mt-2 text-xs text-slate-700">{q.options.find(o=>o.value===responses[q.id])?.guidance} <button type="button" className="underline" onClick={()=>onAnswer(q.id,"")}>Clear answer</button></p>}
    </fieldset>)}
    {applied.length>0&&<div className="mt-3 rounded-lg bg-violet-50 p-3 text-xs"><strong>{authoritative?"Updated estimate:":"Updated 2.0 estimate:"}</strong> retail {money(retail)} · {authoritative?"suggested max buy":"expected max buy"} {money(ceiling)}{applied.map(a=><p key={a}>{a}</p>)}</div>}
  </section>;
}
