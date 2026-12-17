"use client";

import {
  ColumnDef,
  SortingState,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  calculateAdjustedCompPrice,
  calculateMileageAdjustment,
} from "@/lib/comps";
import type { Assumptions } from "@/types/assumptions";
import { resolvePowertrain } from "@/lib/marketcheck/vehicle-identity";
import type { MarketComp } from "@/types/comps";

function CompPowertrain({comp}:{comp:MarketComp}){
  const d=comp.marketCheckDetails; const v=d?.identityVerification;
  const power=resolvePowertrain({make:v?.make||d?.targetMake,model:comp.model,trim:v?.trim||comp.trim,fuelType:v?.fuelType||d?.fuelType,heading:d?.heading});
  if(!power.fuel&&!power.unverified)return null;
  const label=power.unverified?"Powertrain unverified":({"hybrid":"Hybrid","plug-in hybrid":"Plug-in hybrid","mild hybrid":"Mild hybrid","electric":"Electric","fuel cell":"Fuel cell","gasoline":"Gasoline","diesel":"Diesel"} as Record<string,string>)[power.fuel]||power.fuel;
  return <span title={power.source} className={`inline-flex rounded-full px-2 py-0.5 text-[9px] font-semibold ${power.unverified?"bg-amber-100 text-amber-800":"bg-slate-100 text-slate-600"}`}>{label}</span>;
}

function pricingReason(reason:string){
  const labels:Record<string,string>={not_auto_eligible:"Not eligible under the vehicle qualification rules",identity_not_direct_or_near:"Vehicle identity is not a direct or related pricing match",engine_cylinder_conflict:"Engine cylinder count differs from the subject",material_identity_conflict:"Material vehicle configuration differs",quality_below_minimum:"Listing quality below minimum threshold",drive_conflict:"Drivetrain differs from the subject",fuel_conflict:"Powertrain differs from the subject",powertrain_unverified:"Powertrain could not be verified or provider evidence conflicts",configuration_unverified:"Material configuration not fully confirmed",trim_not_exact:"Trim is not an exact confirmed match",mileage_gap_over_20000:"Mileage differs by more than 20,000 miles",mileage_capped:"Mileage adjustment was capped",mileage_not_normal:"Mileage adjustment has reduced reliability",dealer_excluded:"Excluded by dealer",higher_weight_duplicate_retained:"Duplicate listing; stronger copy retained",higher_weight_or_earlier_duplicate_retained:"Duplicate listing; another copy retained",confirmed_pickup_configuration_conflict:"Confirmed cab or bed configuration differs",confirmed_pickup_configuration_unverified:"Comparable cab or bed configuration could not be verified",year_not_exact:"Different model year",identity_not_direct:"Related rather than direct vehicle identity"};
  return labels[reason]||reason.replaceAll("_"," ");
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
}

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.join("; ");
  return String(value);
}

function DetailItem({ label, value }: { label: string; value: unknown }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5">
      <dt className="text-[9px] font-black uppercase tracking-[0.1em] text-slate-400">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-bold text-slate-800">
        {displayValue(value)}
      </dd>
    </div>
  );
}

function fitLabel(score: number) {
  if (score >= 85) return "High relevance score";
  if (score >= 70) return "Good relevance score";
  if (score >= 60) return "Moderate relevance score";
  return "Low relevance score";
}

function inferredListingConfidence(
  comp: MarketComp,
): "Low" | "Medium" | "High" {
  if (comp.marketCheckDetails?.listingConfidence) {
    return comp.marketCheckDetails.listingConfidence;
  }

  const details = comp.marketCheckDetails;
  const usefulFields = [
    details?.vin,
    comp.trim,
    details?.drivetrain,
    details?.fuelType,
    details?.engine,
    details?.listingUrl,
    details?.dealerName,
    details?.city,
    details?.state,
    details?.listingDate,
  ];
  const present = usefulFields.filter(
    (value) =>
      value !== null &&
      value !== undefined &&
      String(value).trim() !== "",
  ).length;

  if (present >= 8) return "High";
  if (present >= 5) return "Medium";
  return "Low";
}

function tierLabel(comp: MarketComp) {
  const tier = comp.equivalenceTier || "supporting";
  if (tier === "direct") return "Direct";
  if (tier === "near") return "Near";
  if (tier === "reject") return "Reject";
  return "Supporting";
}

function tierTone(comp: MarketComp) {
  const tier = comp.equivalenceTier || "supporting";
  if (tier === "direct") return "bg-emerald-100 text-emerald-800";
  if (tier === "near") return "bg-blue-100 text-blue-800";
  if (tier === "supporting") return "bg-amber-100 text-amber-800";
  return "bg-red-100 text-red-800";
}

function tableRelationshipLabel(comp: MarketComp) {
  if (
    comp.equivalenceTier === "supporting" &&
    String(comp.candidateClassification || "").toLowerCase().includes("unknown")
  ) {
    return "Powertrain unverified";
  }

  if (comp.equivalenceTier === "direct") return "Configuration match";
  if (comp.equivalenceTier === "near") return "Similar configuration";
  if (comp.equivalenceTier === "reject") return "Not equivalent";
  return "Supporting match";
}

function scoreImpactRows(comp: MarketComp) {
  const factors = comp.marketCheckDetails?.compFitFactors;
  if (!factors) return [];

  const rows: Array<{ label: string; detail: string; points: number }> = [];

  const yearPenalty = Number(factors.yearPenalty || 0);
  if (yearPenalty > 0) {
    rows.push({
      label: "Model year",
      detail: factors.yearPreference || "Model year differs from the subject.",
      points: yearPenalty,
    });
  }

  const equivalenceModifier = Number(factors.equivalenceModifier || 0);
  if (equivalenceModifier < 0 && comp.equivalenceTier !== "reject") {
    rows.push({
      label: "Vehicle configuration",
      detail: (comp.equivalenceReasons || ["Configuration is not a direct match."]).join("; "),
      points: Math.abs(equivalenceModifier),
    });
  }

  const sourceReliabilityPenalty = Number(factors.sourceReliabilityPenalty || 0);
  if (sourceReliabilityPenalty > 0) {
    rows.push({
      label: "Retail-source verification",
      detail: "Independent retail source; listing identity/data completeness is less certain than VIN-verified MarketCheck evidence.",
      points: sourceReliabilityPenalty,
    });
  }

  const mileagePenalty = Number(factors.mileagePenalty || 0);
  if (mileagePenalty > 0) {
    rows.push({
      label: "Mileage difference",
      detail:
        factors.mileageDelta === null || factors.mileageDelta === undefined
          ? "Mileage evidence is incomplete."
          : `${formatNumber(factors.mileageDelta)} mi from the subject.`,
      points: mileagePenalty,
    });
  }

  const distancePenalty = Number(factors.distancePenalty || 0);
  if (distancePenalty > 0) {
    rows.push({
      label: "Market distance",
      detail: `${formatNumber(Number(factors.distanceMiles || comp.distance || 0))} mi from the target market.`,
      points: distancePenalty,
    });
  }

  const missingPricePenalty = Number(factors.missingPricePenalty || 0);
  if (missingPricePenalty > 0) {
    rows.push({
      label: "Price data",
      detail: "The source listing did not provide a usable asking price.",
      points: missingPricePenalty,
    });
  }

  return rows;
}

function CompFitExplanation({
  comp,
  targetMileage,
  assumptions, subjectTrim, pricingClose,
}: {
  comp: MarketComp;
  targetMileage: number;
  assumptions: Assumptions;
  subjectTrim?: string; pricingClose?: boolean;
}) {
  const factors = comp.marketCheckDetails?.compFitFactors;
  const targetYear = comp.marketCheckDetails?.targetYear;
  const mileageDelta = factors?.mileageDelta;
  const confidence = inferredListingConfidence(comp);
  const rejected = comp.equivalenceTier === "reject";
  const mileage = calculateMileageAdjustment({
    comp,
    targetMileage,
    assumptions,
  });

  return (
    <section className="mb-6 rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-[10px] font-black uppercase tracking-[0.12em] text-blue-700">
            Why Lot Logic considers this listing
          </div>
          <div className="mt-2 text-xl font-black text-slate-950">
            {rejected ? "Not suitable for pricing" :
              comp.equivalenceTier === "direct" ? (pricingClose===false||subjectTrim===""?"Core vehicle identity aligned — pricing match unverified":"Same vehicle configuration") :
              comp.equivalenceTier === "near" ? "Related vehicle — different trim or configuration" :
              "Supporting market evidence"}
          </div>
          <p className="mt-2 text-xs font-semibold leading-5 text-slate-600">
            {rejected
              ? "This listing failed a vehicle identity requirement."
              : comp.equivalenceTier === "direct"
                ? "Vehicle identity is aligned. Pricing suitability also depends on mileage, year and adjustment reliability."
                : "A high relevance score does not mean this vehicle has the same retail value as your subject."}
          </p>
        </div>

        <div className="rounded-xl border border-blue-100 bg-white px-4 py-3">
          <div className="text-[9px] font-black uppercase tracking-[0.1em] text-slate-400">
            Listing data completeness
          </div>
          <div className="mt-1 text-sm font-black text-slate-900">
            {confidence === "High" ? "Well documented" : confidence === "Medium" ? "Partially documented" : "Limited information"}
          </div>
          <div className="mt-1 max-w-52 text-xs font-medium text-slate-500">
            Data completeness is separate from vehicle equivalence.
          </div>
        </div>
      </div>

      {rejected ? (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <div className="text-[10px] font-black uppercase tracking-[0.1em] text-red-700">
            Why Lot Logic rejected it
          </div>
          <div className="mt-1 text-sm font-bold leading-6 text-red-900">
            {(comp.equivalenceReasons || ["A hard vehicle-identity rule failed."]).join("; ")}
          </div>
        </div>
      ) : (
        <details className="mt-4 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3">
          <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-black uppercase tracking-[0.1em] text-amber-700">
                ▸ What lowered this score
              </div>
              <div className="mt-0.5 text-xs font-semibold text-amber-900">
                Original retrieval relevance score — recorded before current pricing reassessment. Not a pricing-confidence percentage.
              </div>
            </div>
            <div className="rounded-full bg-white px-3 py-1 text-xs font-black text-slate-700">
              Original {comp.qualityScore}/100
            </div>
          </summary>

          {scoreImpactRows(comp).length ? (
            <div className="mt-3 divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white/80">
              {scoreImpactRows(comp).map((item) => (
                <div
                  key={item.label}
                  className="flex items-start justify-between gap-4 px-3 py-2.5"
                >
                  <div>
                    <div className="text-xs font-black text-slate-900">
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold leading-4 text-slate-500">
                      {item.detail}
                    </div>
                  </div>
                  <div className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-black text-amber-800">
                    -{item.points} pts
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-xs font-bold text-emerald-800">
              No material match deductions were identified.
            </div>
          )}

          {Number(factors?.variantPenalty || 0) > 0 &&
          (comp.equivalenceTier === "direct" ||
            comp.equivalenceTier === "near") ? (
            <div className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-[11px] font-semibold leading-4 text-blue-800">
              Provider trim naming initially looked different, but Lot Logic&apos;s
              semantic identity check resolved the vehicles as equivalent. That
              provider-text penalty is not counted in the final score.
            </div>
          ) : null}
        </details>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl bg-white px-3 py-3">
          <div className="text-[9px] font-black uppercase text-slate-400">
            Original equivalence
          </div>
          <div className="mt-1 text-sm font-black text-slate-900">
            {tierLabel(comp)}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            {(comp.equivalenceReasons || ["Vehicle identity aligned"]).join("; ")}
          </div>
        </div>

        <div className="rounded-xl bg-white px-3 py-3">
          <div className="text-[9px] font-black uppercase text-slate-400">
            Model year
          </div>
          <div className="mt-1 text-sm font-black text-slate-900">
            {factors?.yearPreference ||
              (targetYear ? `${comp.year} vs ${targetYear}` : comp.year)}
          </div>
          {targetYear ? (
            <div className="mt-1 text-xs font-semibold text-slate-500">
              Target: {targetYear}
            </div>
          ) : null}
        </div>

        <div className="rounded-xl bg-white px-3 py-3">
          <div className="text-[9px] font-black uppercase text-slate-400">
            Mileage normalization
          </div>
          <div className="mt-1 text-sm font-black text-slate-900">
            {mileage.appliedAdjustment >= 0 ? "+" : ""}
            {formatMoney(mileage.appliedAdjustment)}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            {mileageDelta === null || mileageDelta === undefined
              ? `${formatNumber(Math.abs(comp.mileage - targetMileage))} mi difference`
              : `${formatNumber(mileageDelta)} mi difference`}
            {mileage.capped ? " • capped" : ""}
            {mileage.reliability !== "normal"
              ? ` • ${mileage.reliability} confidence`
              : ""}
          </div>
        </div>

        <div className="rounded-xl bg-white px-3 py-3">
          <div className="text-[9px] font-black uppercase text-slate-400">
            Market distance
          </div>
          <div className="mt-1 text-sm font-black text-slate-900">
            {comp.source === "Auto.dev" ? "Not verified" : `${formatNumber(comp.distance)} mi`}
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            Target mileage: {formatNumber(targetMileage)} mi
          </div>
        </div>
      </div>

      {comp.needsClassificationReview ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
          Classification is incomplete. Lot Logic keeps this as Supporting evidence rather than auto-including it.
        </div>
      ) : null}
    </section>
  );
}

export function MarketCompsTable({
  comps,
  targetMileage,
  targetDrivetrain,
  assumptions,
  onToggleIncluded,
  maxVisibleRows, previewRows,
  primaryCompIds = [],
  reviewPeers, reviewTrace, subjectTrim,
}: {
  comps: MarketComp[];
  targetMileage: number;
  targetDrivetrain?: string | null;
  assumptions: Assumptions;
  onToggleIncluded: (id: string) => void;
  maxVisibleRows?: number;
  previewRows?: number;
  primaryCompIds?: string[];
  reviewTrace?: import("@/lib/decision-engine/market-v2").MarketTrace[];
  subjectTrim?: string;
  reviewPeers?: import("@/lib/decision-engine/market-v2").MarketEstimate["peers"];
}) {
  const [sorting, setSorting] = useState<SortingState>([
    { id: "qualityScore", desc: true },
  ]);
  const [selectedComp, setSelectedComp] = useState<MarketComp | null>(null);
  const [aiTrimReview, setAiTrimReview] = useState<{ summary: string; differences: string[]; aiEnhanced: boolean; note: string } | null>(null);
  const [aiTrimReviewLoading, setAiTrimReviewLoading] = useState(false);
  const [aiTrimReviewError, setAiTrimReviewError] = useState("");
  async function explainTrimDifference(comp: MarketComp) {
    const d = comp.marketCheckDetails;
    if (!d?.targetYear || !d.targetMake || !d.targetModel) {
      setAiTrimReviewError("Target vehicle details are incomplete; AI review is unavailable for this listing.");
      return;
    }
    setAiTrimReview(null);
    setAiTrimReviewError("");
    setAiTrimReviewLoading(true);
    try {
      const response = await fetch("/api/evaluations/comp-trim-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: {year: d.targetYear, make:d.targetMake,model:d.targetModel,trim:d.targetTrim,
            drivetrain: targetDrivetrain || null, fuelType:d.targetFuelType},
          candidate:{year:comp.year,make:d.targetMake,model:comp.model,trim:comp.trim,
            drivetrain:d.drivetrain,fuelType:d.fuelType,engine:d.engine,bodyType:d.bodyType},
        }),
      });
      if (!response.ok) throw new Error("The comparison explanation is temporarily unavailable.");
      const data = await response.json() as {summary:string;differences:string[];aiEnhanced:boolean;note:string};
      setAiTrimReview(data);
    } catch (error) {
      setAiTrimReviewError(error instanceof Error ? error.message : "Unable to review this listing.");
    } finally {
      setAiTrimReviewLoading(false);
    }
  }

  const traceById=useMemo(()=>{const map=new Map<string,string[]>();for(const row of reviewTrace||[]){map.set(row.id,[...(map.get(row.id)||[]),...row.reasons]);}return map;},[reviewTrace]);
  const reviewById = useMemo(()=>new Map(reviewPeers?.map(p=>[p.id,p])),[reviewPeers]);
  const primaryIds = useMemo(() => new Set(primaryCompIds), [primaryCompIds]);

  const columns = useMemo<ColumnDef<MarketComp>[]>(
    () => [
      {
        accessorKey: "included",
        header: "",
        cell: ({ row }) => {
          const rejected = row.original.equivalenceTier === "reject";
          return (
            <input
              type="checkbox"
              checked={reviewPeers ? reviewById.has(row.original.id) : row.original.included}
              title={
                rejected
                  ? "Lot Logic rejected this match automatically. You can still include it as a dealer override; valuation confidence will be reduced."
                  : row.original.equivalenceTier === "supporting"
                    ? "Include this Supporting comp as a dealer selection."
                    : "Include this comp in valuation."
              }
              onClick={(event) => event.stopPropagation()}
              onChange={() => onToggleIncluded(row.original.id)}
              aria-label={`Include ${row.original.year} ${row.original.model}`}
              className="h-4 w-4 rounded border-slate-300 accent-blue-700"
            />
          );
        },
        enableSorting: false,
      },
      {
        id: "vehicle",
        header: "Vehicle",
        accessorFn: (row) => [row.year, row.model].filter(Boolean).join(" "),
        cell: ({ row }) => (
          <div className="min-w-[180px]">
            <div className="font-bold text-slate-950">
              {[row.original.year, row.original.model].filter(Boolean).join(" ")}
            </div>
            {row.original.marketCheckDetails?.compFitFactors?.yearPreference ? (
              <div
                className={`mt-0.5 text-[10px] font-black ${(row.original.marketCheckDetails.compFitFactors.yearDelta ?? 99) <= 2 ? "text-emerald-700" : "text-amber-700"}`}
              >
                {row.original.marketCheckDetails.compFitFactors.yearPreference}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "trim",
        header: "Trim",
        cell: ({ row }) => (
          <div className="min-w-[120px] max-w-[190px]">
            <span className="block truncate font-semibold text-slate-700">
              {reviewById.get(row.original.id)?.resolvedTrim || row.original.trim || "Unavailable"}
            </span>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {reviewPeers && <CompPowertrain comp={row.original}/>}
              {reviewById.get(row.original.id)?.resolvedTrim&&<span title="Resolved from available configuration evidence; provider field retained in details" className="text-[9px] font-semibold text-blue-700">Trim resolved ⓘ</span>}
              {!reviewPeers && <span
                className={`inline-flex rounded-full px-2 py-0.5 text-[9px] font-black ${tierTone(row.original)}`}
              >
                {tableRelationshipLabel(row.original)}
              </span>}
              {!reviewPeers && row.original.included && primaryIds.has(row.original.id) ? (
                <span title="Close year and mileage, direct match, no capped mileage adjustment: used to set the primary price" className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-black text-emerald-800">
                  Primary pricing
                </span>
              ) : !reviewPeers && row.original.included && primaryCompIds.length > 0 ? (
                <span title="Selected supporting-market context; not used to set primary price" className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-600">
                  Market context
                </span>
              ) : null}
              {row.original.dealerDecision === "include" ? (
                <span className="inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-[9px] font-black text-blue-800">
                  Dealer selected
                </span>
              ) : null}
            </div>
          </div>
        ),
      },
      {
        id: "source",
        header: "Source",
        accessorFn: (row) => row.source,
        cell: ({ row }) => (
          <div className="min-w-[120px]">
            <div className="font-semibold text-slate-900">{row.original.source}</div>
            <div className="mt-0.5 text-xs text-slate-500">
              {row.original.region || "Region unavailable"}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "askingPrice",
        header: "Asking",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-bold text-slate-950">
            {formatMoney(row.original.askingPrice)}
          </span>
        ),
      },
      {
        accessorKey: "mileage",
        header: "Mileage",
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{formatNumber(row.original.mileage)}</span>
        ),
      },
      {
        id: "adjustedPrice",
        header: "Adjusted to Subject",
        accessorFn: (row) =>
          reviewPeers ? reviewById.get(row.id)?.price ?? 0 : calculateAdjustedCompPrice({ comp: row, targetMileage, assumptions }),
        cell: ({ row }) => {
          const mileage = calculateMileageAdjustment({
            comp: row.original,
            targetMileage,
            assumptions,
          });
          return (
            <div className="min-w-[100px]">
              <span className="whitespace-nowrap font-extrabold text-blue-700">
                {reviewPeers ? (reviewById.has(row.original.id) ? formatMoney(Math.round(reviewById.get(row.original.id)!.price/100)*100) : "—") : formatMoney(
                  calculateAdjustedCompPrice({
                    comp: row.original,
                    targetMileage,
                    assumptions,
                  }),
                )}
              </span>
              <div className="mt-1 text-[9px] font-semibold text-slate-400">
                to {formatNumber(targetMileage)} mi
              </div>
              {mileage.capped || mileage.reliability !== "normal" ? (
                <div className="mt-1 text-[9px] font-bold text-amber-700">
                  {mileage.capped ? "Mileage cap applied" : "Large mileage gap"}
                </div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "qualityScore",
        accessorFn: comp => {const peer=reviewById.get(comp.id);return reviewPeers?(peer?(peer.close?400:peer.sameConfiguration?300:200)+comp.qualityScore/100:comp.qualityScore/100):comp.qualityScore;},
        header: "Pricing Suitability",
        cell: ({ row }) => {
          const comp = row.original;
          const rejected = comp.equivalenceTier === "reject";
          const primary = primaryIds.has(comp.id);
          const peer = reviewById.get(comp.id);
          const label = reviewPeers ? (peer?.close ? "Close pricing peer" : peer ? (peer.sameConfiguration ? (peer.notes.some(n=>n.includes("not independently verified"))?"Reported configuration match":"Same configuration") : peer.classification) : "Not used in valuation") : rejected
            ? "Not suitable"
            : primary
              ? "Strong pricing peer"
              : comp.equivalenceTier === "direct"
                ? "Pricing context"
                : comp.equivalenceTier === "near"
                  ? "Related configuration"
                  : "Market context";
          const tone = reviewPeers ? (peer?.close ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700") : rejected
            ? "bg-red-100 text-red-800"
            : primary
              ? "bg-emerald-100 text-emerald-800"
              : "bg-slate-100 text-slate-700";
          return (
            <div className="min-w-[140px]">
              <span title="Pricing relevance is based on vehicle equivalence and pricing-peer criteria. Open Details for the numerical match score and reasons." className={`inline-flex rounded-full px-2 py-1 text-[11px] font-black ${tone}`}>
                {label}
              </span>
              <div className="mt-1 text-[9px] font-semibold text-slate-500">{reviewPeers ? (peer ? "Used in weighted estimate" : "See exclusion reason →") : "Details explain why →"}</div>
            </div>
          );
        },
      },
      {
        id: "details",
        header: "",
        enableSorting: false,
        cell: () => (
          <span className="whitespace-nowrap text-xs font-black text-blue-700">
            Why? →
          </span>
        ),
      },
    ],
    [assumptions, onToggleIncluded, targetMileage, primaryCompIds, primaryIds, reviewPeers, reviewById],
  );

  const table = useReactTable({
    data: comps,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  if (!comps.length) {
    return (
      <div className="flex min-h-56 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 text-center">
        <div>
          <div className="text-sm font-extrabold text-slate-800">
            No comparable vehicles loaded
          </div>
          <div className="mt-1 text-sm text-slate-500">
            Run the evaluation to search for a usable comp set.
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        className="overflow-auto rounded-2xl border border-slate-200"
        style={
          maxVisibleRows && comps.length > maxVisibleRows
            ? { maxHeight: `${48 + maxVisibleRows * 62}px` }
            : undefined
        }
      >
        <table className="min-w-[1180px] w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-black uppercase tracking-[0.1em] text-slate-500 shadow-[0_1px_0_rgba(148,163,184,0.25)]">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const canSort = header.column.getCanSort();
                  return (
                    <th
                      key={header.id}
                      className={`whitespace-nowrap px-3 py-3 ${canSort ? "cursor-pointer select-none" : ""}`}
                      onClick={
                        canSort ? header.column.getToggleSortingHandler() : undefined
                      }
                    >
                      <div className="flex items-center gap-1">
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <span className="text-slate-400">
                          {sorted === "asc" ? "↑" : sorted === "desc" ? "↓" : ""}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {table.getRowModel().rows.slice(0,previewRows ?? comps.length).map((row) => (
              <tr
                key={row.id}
                tabIndex={0}
                role="button"
                onClick={() => setSelectedComp(row.original)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedComp(row.original);
                  }
                }}
                className={
                  row.original.included
                    ? "cursor-pointer transition hover:bg-blue-50/50 focus:bg-blue-50/50 focus:outline-none"
                    : "cursor-pointer bg-slate-50/70 text-slate-400 transition hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
                }
              >
                {row.getVisibleCells().map((cell) => (
                  <td key={cell.id} className="px-3 py-3">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedComp && typeof document !== "undefined"
        ? createPortal(
            <div
              className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/55 px-4 py-[5vh] backdrop-blur-sm"
              onClick={() => { setSelectedComp(null); setAiTrimReview(null); setAiTrimReviewError(""); }}
            >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Comparable vehicle details"
            className="max-h-[90vh] w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-20 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-5">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.14em] text-blue-700">
                  {selectedComp.source} Comparable
                </div>
                <h2 className="mt-1 text-xl font-black text-slate-950">
                  {selectedComp.year} {selectedComp.model}
                </h2>
                <p className="mt-1 text-sm font-semibold text-slate-500">
                  {reviewById.get(selectedComp.id)?.resolvedTrim || selectedComp.trim || "Trim unavailable"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedComp(null)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                aria-label="Close comparable details"
              >
                ✕
              </button>
            </div>

            <div className="max-h-[calc(90vh-92px)] overflow-y-auto px-6 py-5">
              {reviewById.get(selectedComp.id)?.resolvedTrim&&<div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs"><strong>2.0: trim resolved from configuration evidence</strong><p>Provider trim: {selectedComp.trim} · Listing: {selectedComp.marketCheckDetails?.heading}</p><p>{reviewById.get(selectedComp.id)?.notes.join(" · ")}</p></div>}
              {reviewTrace&&<section className={`mb-4 rounded-xl border p-4 ${reviewById.has(selectedComp.id)?"border-slate-200 bg-slate-50":"border-red-200 bg-red-50"}`}><div className="text-[10px] font-black uppercase tracking-widest text-slate-500">Actual pricing qualification</div><h3 className="mt-1 font-black">{reviewById.get(selectedComp.id)?.close?"Close pricing peer":reviewById.has(selectedComp.id)?"Directional pricing evidence":"Not used in valuation"}</h3><ul className="mt-2 space-y-1 list-disc pl-5 text-xs text-slate-700">{[...new Set([...(traceById.get(selectedComp.id)||[]),...(selectedComp.equivalenceReasons||[]).filter(r=>r!=="vehicle identity aligned")])].map(r=><li key={r}>{pricingReason(r)}</li>)}</ul></section>}
              <CompFitExplanation
                comp={selectedComp}
                subjectTrim={subjectTrim} pricingClose={reviewPeers?reviewById.get(selectedComp.id)?.close===true:undefined}
                targetMileage={targetMileage}
                assumptions={assumptions}
              />
              <section className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-sm font-black text-slate-950">Understand this trim comparison</div>
                <p className="mt-1 text-xs font-semibold text-slate-600">
                  Ask AI to explain differences using the available listing details. It cannot change the valuation or treat unverified equipment as fact.
                </p>
                <button type="button" disabled={aiTrimReviewLoading}
                  onClick={() => void explainTrimDifference(selectedComp)}
                  className="mt-3 rounded-lg bg-blue-700 px-3 py-2 text-xs font-black text-white disabled:opacity-50">
                  {aiTrimReviewLoading ? "Reviewing listing…" : "Explain Trim Differences"}
                </button>
                {aiTrimReviewError ? <p role="alert" className="mt-2 text-xs text-red-700">{aiTrimReviewError}</p> : null}
                {aiTrimReview ? (
                  <div className="mt-3 text-xs font-semibold leading-5 text-slate-700" aria-live="polite">
                    <p>{aiTrimReview.summary}</p>
                    {aiTrimReview.differences.length ? <ul className="mt-2 list-disc pl-4">{aiTrimReview.differences.map((item,index)=><li key={index}>{item}</li>)}</ul> : null}
                    <p className="mt-2 text-slate-500">{aiTrimReview.aiEnhanced ? "AI-assisted explanation" : "Rules-based explanation"} · {aiTrimReview.note}</p>
                  </div>
                ) : null}
              </section>

              {selectedComp.imageUrl ? (
                <img
                  src={selectedComp.imageUrl}
                  alt={`${selectedComp.year} ${selectedComp.model}`}
                  className="mb-5 h-56 w-full rounded-2xl bg-slate-100 object-cover"
                />
              ) : null}

              <section>
                <h3 className="text-sm font-black text-slate-950">Vehicle and listing</h3>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <DetailItem label="VIN" value={selectedComp.marketCheckDetails?.vin} />
                  <DetailItem label="Trim" value={selectedComp.trim} />
                  <DetailItem label="Body Type" value={selectedComp.marketCheckDetails?.bodyType} />
                  <DetailItem label="Drivetrain" value={selectedComp.marketCheckDetails?.drivetrain} />
                  <DetailItem label="Transmission" value={selectedComp.marketCheckDetails?.transmission} />
                  <DetailItem label="Fuel Type" value={selectedComp.marketCheckDetails?.fuelType} />
                  <DetailItem label="Engine" value={selectedComp.marketCheckDetails?.engine} />
                  <DetailItem label="Cylinders" value={selectedComp.marketCheckDetails?.cylinders} />
                  <DetailItem label="Exterior" value={selectedComp.marketCheckDetails?.exteriorColor} />
                  <DetailItem label="Interior" value={selectedComp.marketCheckDetails?.interiorColor} />
                  <DetailItem label="Mileage" value={`${formatNumber(selectedComp.mileage)} mi`} />
                  <DetailItem label="Asking Price" value={formatMoney(selectedComp.askingPrice)} />
                </dl>
              </section>

              <section className="mt-6">
                <h3 className="text-sm font-black text-slate-950">Seller and location</h3>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <DetailItem label="Dealer" value={selectedComp.marketCheckDetails?.dealerName} />
                  <DetailItem label="Seller Type" value={selectedComp.marketCheckDetails?.sellerType} />
                  <DetailItem label="Phone" value={selectedComp.marketCheckDetails?.dealerPhone} />
                  <DetailItem label="City" value={selectedComp.marketCheckDetails?.city} />
                  <DetailItem label="State" value={selectedComp.marketCheckDetails?.state} />
                  <DetailItem label="ZIP" value={selectedComp.marketCheckDetails?.zip} />
                  <DetailItem label="Distance" value={selectedComp.source === "Auto.dev" ? "Not verified" : `${formatNumber(selectedComp.distance)} mi`} />
                  <DetailItem label="Search Region" value={selectedComp.region} />
                </dl>
                {selectedComp.marketCheckDetails?.listingUrl ? (
                  <a
                    href={selectedComp.marketCheckDetails.listingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex rounded-xl bg-blue-700 px-4 py-2 text-sm font-black text-white hover:bg-blue-800"
                  >
                    Open original listing ↗
                  </a>
                ) : null}
              </section>

              <section className="mt-6">
                <h3 className="text-sm font-black text-slate-950">Market and Lot Logic</h3>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <DetailItem label="Original retrieval relationship" value={tierLabel(selectedComp)} />
                  <DetailItem
                    label="Identity Verification"
                    value={
                      selectedComp.marketCheckDetails?.identityVerification?.source ===
                      "nhtsa-vin"
                        ? "Verified from listing VIN"
                        : selectedComp.needsClassificationReview
                          ? "Needs verification"
                          : "Provider data"
                    }
                  />
                  <DetailItem label="Original equivalence reasons" value={selectedComp.equivalenceReasons} />
                  <DetailItem label="Target Classification" value={selectedComp.targetClassification} />
                  <DetailItem label="Candidate Classification" value={selectedComp.candidateClassification} />
                  <DetailItem label="Dealer Days" value={selectedComp.dealerDays} />
                  <DetailItem label="Market Days" value={selectedComp.marketDays} />
                  <DetailItem label="Listing Date" value={selectedComp.marketCheckDetails?.listingDate} />
                  <DetailItem label="Last Seen" value={selectedComp.marketCheckDetails?.lastSeenDate} />
                  <DetailItem
                    label="Listing relevance score"
                    value={
                      selectedComp.equivalenceTier === "reject"
                        ? "Rejected by vehicle identity"
                        : selectedComp.qualityScore
                    }
                  />
                  <DetailItem label="Listing data completeness" value={inferredListingConfidence(selectedComp) === "High" ? "Well documented" : inferredListingConfidence(selectedComp) === "Medium" ? "Partially documented" : "Limited information"} />
                  <DetailItem label="Included" value={reviewPeers ? reviewById.has(selectedComp.id) : selectedComp.included} />
                  {reviewPeers && <DetailItem label="2.0 pricing notes" value={reviewById.get(selectedComp.id)?.notes.join("; ") || "Not used in weighted valuation"} />}
                  <DetailItem
                    label="Adjusted Value"
                    value={reviewPeers ? (reviewById.has(selectedComp.id) ? formatMoney(reviewById.get(selectedComp.id)!.price) : "—") : formatMoney(
                      calculateAdjustedCompPrice({
                        comp: selectedComp,
                        targetMileage,
                        assumptions,
                      }),
                    )}
                  />
                </dl>
              </section>

              {selectedComp.marketCheckDetails?.raw ? (
                <details className="mt-6 rounded-2xl border border-slate-200 bg-slate-50">
                  <summary className="cursor-pointer px-4 py-3 text-sm font-black text-slate-700">
                    View raw MarketCheck response
                  </summary>
                  <pre className="max-h-96 overflow-auto border-t border-slate-200 p-4 text-xs leading-5 text-slate-600">
                    {JSON.stringify(selectedComp.marketCheckDetails.raw, null, 2)}
                  </pre>
                </details>
              ) : null}
            </div>
          </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
