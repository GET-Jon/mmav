"use client";
import { useState } from "react";
import type { ConfigurationSources } from "@/lib/decision-engine/confirmed-configuration";
export type ConfigurationValues={trim:string;cylinders:string;drivetrain:string;cab:string;bed:string};
export function ConfirmConfigurationDialog({vehicle,initial,pickup,electric=false,sources,onClose,onApply,preSearch=false,onSkip}:{vehicle:string;initial:ConfigurationValues;pickup:boolean;electric?:boolean;sources?:ConfigurationSources;onClose:()=>void;onApply:(values:ConfigurationValues)=>void;preSearch?:boolean;onSkip?:()=>void}){
  const [values,setValues]=useState(initial);
  const canConfirm=Boolean(values.trim.trim() || (pickup && (values.cab || values.bed)) || JSON.stringify(values)!==JSON.stringify(initial));
  const field=(key:keyof ConfigurationValues,label:string,options?:{value:string;label:string}[])=>{
    const fixed=(key==="cylinders"||key==="drivetrain")&&!!initial[key];
    return <label className="block text-xs font-bold text-slate-700" key={key}>{label}{(fixed||initial[key])&&<span className="ml-2 text-[10px] font-medium text-slate-500">{sources?.[key]==="dealer-confirmed"?"Dealer-confirmed":fixed?"Reported configuration":sources?.[key]==="legacy-unverified"?"Previously entered":"Reported / unconfirmed"}</span>}
      {options&&!fixed?<select value={values[key]} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"><option value="">Unknown / not confirmed</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input value={values[key]} readOnly={fixed} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))} placeholder="Unknown / not confirmed" maxLength={80} className="mt-1 block w-full rounded-lg border border-slate-200 p-2 text-sm read-only:bg-slate-50"/>}
    </label>;
  };
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"><section role="dialog" aria-modal="true" aria-label="Confirm vehicle configuration" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl" onKeyDown={e=>{if(e.key==="Escape")onClose();}}>
    <div className="flex items-start justify-between gap-4"><div><h2 className="text-lg font-black">Confirm vehicle configuration</h2><p className="text-xs text-slate-500">{vehicle}</p></div><button type="button" onClick={onClose} className="rounded-lg border px-3 py-1 text-xs font-bold">Close</button></div>
    <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">By confirming, you take responsibility for the editable details shown, even if you did not change them. These may affect comparable selection, valuation and purchase recommendations. Locked reported details retain their original source. Leave unknown editable information blank.</p>
    <div className="mt-4 space-y-3">{field("trim","Trim")}{!electric&&field("cylinders","Engine cylinders",[4,5,6,8,10,12].map(n=>({value:String(n),label:String(n)})))}{field("drivetrain","Drivetrain",["FWD","RWD","AWD","4WD"].map(v=>({value:v,label:v})))}{pickup&&<>{field("cab","Cab configuration",[{value:"crew",label:"Crew cab"},{value:"extended",label:"Extended cab"},{value:"regular",label:"Regular cab"}])}{field("bed","Bed length (feet)",["5","5.5","6","6.5","6.75","8"].map(v=>({value:v,label:v+" ft"})))}</>}</div>
    <p className="mt-4 text-xs text-slate-500">{preSearch?"Confirm known details before the first market search. Unknown details may reduce pricing confidence.":"Existing listings will be reassessed without purchasing a new search. Condition, mileage, VIN and bid stay unchanged."}</p>
    <button type="button" disabled={!canConfirm} onClick={()=>onApply({...values,trim:values.trim.trim()})} className="mt-3 w-full rounded-xl bg-blue-700 p-3 text-sm font-black text-white disabled:opacity-50">{preSearch?"Confirm & Search":"Confirm & Reassess Market"}</button>{onSkip&&<button type="button" onClick={onSkip} className="mt-2 w-full p-2 text-xs font-bold text-blue-700">Search with available details →</button>}
  </section></div>;
}
