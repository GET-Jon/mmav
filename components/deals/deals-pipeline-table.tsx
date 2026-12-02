"use client";

import type { AcquisitionSnapshot } from "@/lib/decision-engine/acquisition-review";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DealStatusSelect } from "@/components/deals/deal-status-select";

type SavedEvaluation = {
  id: string;
  created_at: string;
  updated_at: string;
  status: string | null;
  vin: string | null;
  vehicle_title: string | null;
  mileage: number | null;
  current_bid: number | null;
  target_resale_used: number | null;
  safe_bid: number | null;
  max_smart_bid: number | null;
  stretch_bid: number | null;
  expected_gross_profit: number | null;
  decision: string | null;
  shadow_review?: AcquisitionSnapshot | null;
  shadow_legacy_verdict?: string | null;
  risk_grade: string | null;
  auction_site?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_by_email?: string | null;
  updated_by_email?: string | null;
  created_by_label?: string | null;
  updated_by_label?: string | null;
};

type CompanyUserOption = {
  id: string;
  email: string | null;
  label: string;
};

const statusOptions = [
  { value: "all", label: "All statuses" },
  { value: "watching", label: "Watching" },
  { value: "needs_review", label: "Needs Review" },
  { value: "bid", label: "Bid" },
  { value: "passed", label: "Passed" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
  { value: "purchased", label: "Purchased" },
  { value: "archived", label: "Archived" },
];

const sortOptions = [
  { value: "updated", label: "Recently Updated" },
  { value: "profit", label: "Highest Profit" },
  { value: "currentBid", label: "Highest Current Bid" },
  { value: "mileage", label: "Lowest Mileage" },
];

function normalizeStatus(value?: string | null) {
  return String(value || "watching").trim().toLowerCase() || "watching";
}

function money(value: number | null) {
  if (value === null || value === undefined) {
    return "—";
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function number(value: number | null) {
  if (value === null || value === undefined) {
    return "—";
  }

  return new Intl.NumberFormat("en-US").format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  }).format(new Date(value));
}

function decisionClass(decision: string | null) {
  if (decision?.startsWith("Pass") || decision?.startsWith("Above target") || decision?.startsWith("No viable")) {
    return "bg-red-100 text-red-700";
  }

  if (decision === "Watch / Stretch Only" || decision?.startsWith("Worth investigating") || decision?.startsWith("Review") || decision?.startsWith("More") || decision?.startsWith("Incomplete") || decision?.startsWith("Speculative") || decision?.startsWith("Price needed")) {
    return "bg-amber-100 text-amber-700";
  }

  return "bg-emerald-100 text-emerald-700";
}

function compactUserLabel(emailOrName?: string | null) {
  const clean = String(emailOrName || "").trim();

  if (!clean) {
    return "—";
  }

  const beforeAt = clean.includes("@") ? clean.split("@")[0] : clean;
  const firstPart = beforeAt.split(/[._\-\s]+/).filter(Boolean)[0] || beforeAt;

  if (!firstPart) {
    return clean.slice(0, 5);
  }

  const normalized =
    firstPart.charAt(0).toUpperCase() + firstPart.slice(1).toLowerCase();

  return normalized.length <= 10 ? normalized : normalized.slice(0, 5);
}

export function DealsPipelineTable({
  evaluations,
  companyUsers,
}: {
  evaluations: SavedEvaluation[];
  companyUsers: CompanyUserOption[];
}) {
  const [tableEvaluations, setTableEvaluations] = useState<SavedEvaluation[]>(
    evaluations
  );
  const [statusFilter, setStatusFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");
  const [sortBy, setSortBy] = useState("updated");
  const [searchText, setSearchText] = useState("");

  function handleStatusChange(evaluationId: string, nextStatus: string) {
    setTableEvaluations((previous) =>
      previous.map((evaluation) =>
        evaluation.id === evaluationId
          ? {
              ...evaluation,
              status: nextStatus,
              updated_at: new Date().toISOString(),
            }
          : evaluation
      )
    );
  }

  const userOptions = useMemo(() => {
    return [...companyUsers].sort((a, b) => a.label.localeCompare(b.label));
  }, [companyUsers]);

  const filteredEvaluations = useMemo(() => {
    const normalizedSearch = searchText.trim().toLowerCase();

    return tableEvaluations
      .filter((evaluation) => {
        const currentStatus = normalizeStatus(evaluation.status);

        if (statusFilter !== "all" && currentStatus !== statusFilter) {
          return false;
        }

        const rowUserId = evaluation.created_by || evaluation.updated_by || "";

        if (userFilter !== "all" && rowUserId !== userFilter) {
          return false;
        }

        if (normalizedSearch) {
          const haystack = [
            evaluation.vehicle_title,
            evaluation.vin,
            evaluation.auction_site,
            evaluation.risk_grade,
            evaluation.shadow_review?.decision.verdict ?? evaluation.decision,
            evaluation.created_by_email,
            evaluation.updated_by_email,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

          if (!haystack.includes(normalizedSearch)) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === "profit") {
          return (
            ((b.shadow_review ? b.shadow_review.profit : b.expected_gross_profit) ?? 0) - ((a.shadow_review ? a.shadow_review.profit : a.expected_gross_profit) ?? 0)
          );
        }

        if (sortBy === "currentBid") {
          return (b.current_bid || 0) - (a.current_bid || 0);
        }

        if (sortBy === "mileage") {
          return (
            (a.mileage || Number.MAX_SAFE_INTEGER) -
            (b.mileage || Number.MAX_SAFE_INTEGER)
          );
        }

        return (
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        );
      });
  }, [tableEvaluations, statusFilter, userFilter, sortBy, searchText]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <label className="block">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Search
            </div>
            <input
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Vehicle, VIN, user..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 shadow-sm outline-none"
            />
          </label>

          <label className="block">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Status
            </div>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 shadow-sm outline-none"
            >
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              User
            </div>
            <select
              value={userFilter}
              onChange={(event) => setUserFilter(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 shadow-sm outline-none"
            >
              <option value="all">All users</option>
              {userOptions.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Sort
            </div>
            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 shadow-sm outline-none"
            >
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 text-sm font-semibold text-slate-500">
          Showing {filteredEvaluations.length} of {tableEvaluations.length} saved
          evaluations
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[1120px] table-fixed text-left text-sm">
          <colgroup>
            <col className="w-[9%]" />
            <col className="w-[6%]" />
            <col className="w-[12%]" />
            <col className="w-[25%]" />
            <col className="w-[8%]" />
            <col className="w-[9%]" />
            <col className="w-[8%]" />
            <col className="w-[8%]" />
            <col className="w-[6%]" />
            <col className="w-[9%]" />
          </colgroup>
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Saved</th>
              <th className="px-4 py-3">By</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Vehicle</th>
              <th className="px-4 py-3">Mileage</th>
              <th className="whitespace-nowrap px-3 py-3">Current Bid</th>
              <th className="px-4 py-3">Target</th>
              <th className="px-4 py-3">Profit</th>
              <th className="px-4 py-3">Risk</th>
              <th className="whitespace-nowrap px-3 py-3">Decision</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {filteredEvaluations.map((evaluation) => (
              <tr key={evaluation.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 text-slate-500">
                  {formatDate(evaluation.updated_at)}
                </td>

                <td className="px-4 py-3 font-semibold text-slate-700">
                  {evaluation.created_by_label ||
                    evaluation.updated_by_label ||
                    compactUserLabel(
                      evaluation.created_by_email || evaluation.updated_by_email
                    )}
                </td>

                <td className="min-w-[140px] px-4 py-3">
                  <DealStatusSelect
                    evaluationId={evaluation.id}
                    status={evaluation.status}
                    onStatusChange={handleStatusChange}
                  />
                </td>

                <td className="px-3 py-3 font-semibold">
                  <Link
                    href={`/deals/${evaluation.id}`}
                    title={evaluation.vehicle_title || "Untitled Vehicle"}
                    className="block truncate text-blue-700 hover:underline"
                  >
                    {evaluation.vehicle_title || "Untitled Vehicle"}
                  </Link>
                </td>

                <td className="whitespace-nowrap px-3 py-3">
                  {number(evaluation.mileage)}
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  {money(evaluation.current_bid)}
                </td>

                <td className="whitespace-nowrap px-3 py-3">
                  {money(evaluation.shadow_review ? evaluation.shadow_review.retail : evaluation.target_resale_used)}
                </td>

                <td className="whitespace-nowrap px-3 py-3 font-semibold">
                  {money(evaluation.shadow_review ? evaluation.shadow_review.profit : evaluation.expected_gross_profit)}
                </td>

                <td className="whitespace-nowrap px-3 py-3">
                  {evaluation.risk_grade || "—"}
                </td>

                <td className="whitespace-nowrap px-3 py-3">
                  <span
                    className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${decisionClass(
                      evaluation.shadow_review?.decision.verdict ?? evaluation.decision
                    )}`}
                  >
                    {evaluation.shadow_review?.decision.verdict ?? evaluation.decision ?? "—"}
                  </span>
                  {process.env.NEXT_PUBLIC_LL_ENGINE_REVIEW === "1" && (evaluation.shadow_review ? <div className="mt-1 max-w-[250px] whitespace-normal text-xs text-violet-800">
                    <strong>2.0 saved</strong>
                    <p>Max buy {money(evaluation.shadow_review.decision.expectedCeiling)} · conservative {money(evaluation.shadow_review.decision.adverseCeiling)}</p>
                    {evaluation.shadow_review.dealerFit && <p>Dealer fit: {evaluation.shadow_review.dealerFit.score}/100 · {evaluation.shadow_review.dealerFit.label}</p>}
                    <p>1.0 evaluator: {evaluation.shadow_legacy_verdict || "—"}</p>
                  </div> : <p className="mt-1 text-xs text-slate-500">1.0 only — no saved 2.0 review</p>)}

                </td>
              </tr>
            ))}

            {filteredEvaluations.length === 0 ? (
              <tr>
                <td
                  className="px-4 py-8 text-center text-slate-500"
                  colSpan={10}
                >
                  No saved evaluations match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
