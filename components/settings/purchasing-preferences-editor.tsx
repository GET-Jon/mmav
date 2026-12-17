"use client";
import { useState } from "react";
import type { DealerPurchasingProfile } from "@/lib/dealer-fit/calculate-profile-fit";

const listFields = [
  ["preferredMakes", "Preferred manufacturers", "BMW, Audi, Porsche"],
  ["excludedMakes", "Manufacturers generally avoided", "Optional"],
  ["preferredBodyClasses", "Preferred body classes", "Sedan, Coupe, SUV"],
] as const;
const numberFields = [
  ["minYear", "Earliest model year", 1886, 2100],
  ["maxYear", "Latest model year", 1886, 2100],
  ["maxMileage", "Preferred maximum mileage", 0, 2000000],
] as const;
function fields(profile?: DealerPurchasingProfile) {
  return {
    preferredMakes: profile?.preferredMakes?.join(", ") ?? "",
    excludedMakes: profile?.excludedMakes?.join(", ") ?? "",
    preferredBodyClasses: profile?.preferredBodyClasses?.join(", ") ?? "",
    minYear: String(profile?.minYear ?? ""),
    maxYear: String(profile?.maxYear ?? ""),
    maxMileage: String(profile?.maxMileage ?? ""),
  };
}
export function PurchasingPreferencesEditor({ initial, canEdit, onSaved }: { initial?: DealerPurchasingProfile; canEdit: boolean; onSaved?: (profile: DealerPurchasingProfile) => void }) {
  const [draft, setDraft] = useState(() => fields(initial));
  const [saved, setSaved] = useState(() => fields(initial));
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState("");
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const change = (key: keyof typeof draft, value: string) => { setDraft(d => ({...d,[key]:value})); setStatus(""); };
  async function save() {
    setStatus("");
    const profile: DealerPurchasingProfile = {};
    for (const [key] of listFields) profile[key] = draft[key].split(",").map(v => v.trim()).filter(Boolean);
    for (const [key,label,min,max] of numberFields) {
      if (!draft[key].trim()) continue;
      const n = Number(draft[key]);
      if (!Number.isInteger(n) || n < min || n > max) { setStatus(label + " must be a whole number between " + min + " and " + max + "."); return; }
      profile[key] = n;
    }
    if (profile.minYear !== undefined && profile.maxYear !== undefined && profile.minYear > profile.maxYear) { setStatus("Earliest model year must not exceed latest model year."); return; }
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g,"");
    if (profile.preferredMakes?.some(m => profile.excludedMakes?.some(e => norm(e) === norm(m)))) { setStatus("A manufacturer cannot be both preferred and generally avoided."); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/assumptions",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({purchasingProfile:profile})});
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save preferences.");
      const next = fields(data.purchasingProfile);
      setDraft(next); setSaved(next); setStatus("Purchasing preferences saved."); onSaved?.(data.purchasingProfile);
    } catch (e) { setStatus(e instanceof Error ? e.message : "Could not save preferences."); }
    finally { setSaving(false); }
  }
  const questions = ["Which manufacturers do you prefer?", "Which manufacturers do you generally avoid?", "Which vehicle types do you prefer?", "What model years do you typically buy?", "What is your preferred maximum mileage?"];
  const inputClass = "mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50";
  return <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 className="text-xl font-black text-slate-950">What do you typically like to buy?</h2>
    <p className="mt-1 text-sm text-slate-600">Answer any of these questions to personalize Dealer Fit. Leave any field blank if you have no preference.</p>
    <div className="mt-5 flex items-center justify-between gap-3"><span className="text-xs font-bold text-slate-500">Question {step+1} of {questions.length}</span><div className="flex gap-1.5">{questions.map((q,i)=><button key={q} type="button" aria-label={q} aria-current={i===step?"step":undefined} disabled={saving} onClick={()=>setStep(i)} className={`h-2.5 w-2.5 rounded-full ${i===step?"bg-blue-700":"bg-slate-200"}`} />)}</div></div>
    <fieldset disabled={!canEdit || saving} className="mt-4 min-h-[125px] space-y-3">
      <legend className="text-base font-black text-slate-900">{questions[step]}</legend>
      {step<3 ? listFields.filter((_,i)=>i===step).map(([key,label,placeholder])=><label key={key} className="block text-xs font-bold text-slate-700">{label}<input className={inputClass} value={draft[key]} placeholder={placeholder} onChange={e=>change(key,e.target.value)}/><span className="mt-1 block font-normal text-slate-500">Separate entries with commas, or leave blank.</span></label>) : <div className="grid gap-3 sm:grid-cols-2">{numberFields.filter((_,i)=>step===3?i<2:i===2).map(([key,label,min,max])=><label key={key} className="text-xs font-bold text-slate-700">{label}<input className={inputClass} type="number" min={min} max={max} step={1} placeholder="No preference" value={draft[key]} onChange={e=>change(key,e.target.value)}/></label>)}</div>}
    </fieldset>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button type="button" disabled={step===0||saving} onClick={()=>setStep(s=>s-1)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold disabled:opacity-40">Back</button>
      {step<questions.length-1 && <button type="button" disabled={saving} onClick={()=>setStep(s=>s+1)} className="rounded-xl bg-blue-700 px-4 py-2 text-sm font-black text-white">Next →</button>}
      {canEdit ? <button type="button" disabled={!dirty || saving} onClick={()=>void save()} className={`rounded-xl px-4 py-2 text-sm font-black disabled:opacity-40 ${step===questions.length-1?"bg-blue-700 text-white":"text-blue-700"}`}>{saving?"Saving…":step===questions.length-1?"Save Profile":"Save & Finish"}</button>:<p className="text-xs text-slate-500">Only dealership administrators can edit preferences.</p>}
      {canEdit && dirty && <button type="button" disabled={saving} onClick={()=>{setDraft(saved);setStatus("");}} className="text-xs font-bold text-slate-500">Reset changes</button>}
      {status && <p role="status" className="text-sm font-semibold text-slate-700">{status}</p>}
    </div>
  </section>;
}
