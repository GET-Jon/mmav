import type { SupabaseClient } from "@supabase/supabase-js";

import { getCurrentCompanyForUser } from "@/lib/supabase/company";
import { calendarMonthWindow, resolvePaidUsageWindow } from "@/lib/billing/billing-period";
import { remainingTrialRollover, trialRolloverForPeriod } from "@/lib/billing/trial-rollover";
import { allowsPaidEvaluationAccess } from "@/lib/billing/payment-status";
import { cancellationWindow } from "@/lib/billing/post-cancel";

export type UsageKind =
  | "evaluation_completed"
  | "market_search"
  | "auto_dev_discovery"
  | "condition_analysis"
  | "evaluation_summary"
  | "provider_api_call";

export type PlanKey = "starter" | "dealer" | "dealer_pro";

type PlanLimits = {
  evaluationsPerMonth: number;
  seats: number;
  marketSearchesPerEvaluation: number;
  autoDevPerEvaluation: number;
  conditionAnalysesPerEvaluation: number;
  evaluationSummariesPerEvaluation: number;
  providerCallsPerMonth: number;
};

export const PLAN_LIMITS: Record<PlanKey, PlanLimits> = {
  starter: {
    evaluationsPerMonth: 20,
    seats: 1,
    marketSearchesPerEvaluation: 6,
    autoDevPerEvaluation: 2,
    conditionAnalysesPerEvaluation: 5,
    evaluationSummariesPerEvaluation: 5,
    providerCallsPerMonth: 250,
  },
  dealer: {
    evaluationsPerMonth: 75,
    seats: 3,
    marketSearchesPerEvaluation: 8,
    autoDevPerEvaluation: 3,
    conditionAnalysesPerEvaluation: 8,
    evaluationSummariesPerEvaluation: 8,
    providerCallsPerMonth: 900,
  },
  dealer_pro: {
    evaluationsPerMonth: 200,
    seats: 5,
    marketSearchesPerEvaluation: 12,
    autoDevPerEvaluation: 4,
    conditionAnalysesPerEvaluation: 12,
    evaluationSummariesPerEvaluation: 12,
    providerCallsPerMonth: 2500,
  },
};

export const TRIAL_LIMITS = {
  evaluationsTotal: 5,
  trialDays: 14,
  marketSearchesPerEvaluation: 3,
  autoDevPerEvaluation: 1,
  conditionAnalysesPerEvaluation: 3,
  evaluationSummariesPerEvaluation: 3,
  // Per-evaluation feature limits are the user-facing trial guardrails.
  // Keep this workspace-wide provider ceiling high enough that a user can
  // actually use all 5 trial evaluations without normal MarketCheck/VIN/AI
  // calls unexpectedly blocking a later evaluation.
  providerCallsTotal: 150,
};

function normalizePlanKey(value: unknown): PlanKey {
  const plan = String(value || "").trim().toLowerCase();
  if (plan === "dealer" || plan === "dealer_pro") return plan;
  return "starter";
}

export function evaluationUsageSubject(input: {
  evaluationUsageId?: unknown;
  vin?: unknown;
  year?: unknown;
  make?: unknown;
  model?: unknown;
  trim?: unknown;
}) {
  const rawId = String(input.evaluationUsageId || "").trim();
  const safeId = rawId.replace(/[^a-zA-Z0-9:_-]+/g, "").slice(0, 120);

  if (safeId) {
    return safeId.startsWith("evaluation:")
      ? safeId
      : `evaluation:${safeId}`;
  }

  // Backwards compatibility for older clients/saved evaluations. New evaluator
  // sessions should always send evaluationUsageId so per-evaluation limits are
  // never accidentally accumulated forever against one VIN.
  return vehicleUsageSubject(input);
}

export function vehicleUsageSubject(input: {
  vin?: unknown;
  year?: unknown;
  make?: unknown;
  model?: unknown;
  trim?: unknown;
}) {
  const vin = String(input.vin || "").trim().toUpperCase();
  if (vin.length === 17) return `vin:${vin}`;

  const clean = (value: unknown) =>
    String(value || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

  return [
    "vehicle",
    clean(input.year),
    clean(input.make),
    clean(input.model),
    clean(input.trim),
  ]
    .filter(Boolean)
    .join(":");
}

async function countUsage(
  supabase: SupabaseClient,
  companyId: string,
  eventType: UsageKind,
  options: { subjectKey?: string | null; since?: string | null; before?: string | null } = {},
) {
  let query = supabase
    .from("company_usage_events")
    .select("units")
    .eq("company_id", companyId)
    .eq("event_type", eventType);

  if (options.subjectKey) query = query.eq("subject_key", options.subjectKey);
  if (options.since) query = query.gte("created_at", options.since);
  if (options.before) query = query.lt("created_at", options.before);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  return (data || []).reduce((sum, row) => sum + Number(row.units || 0), 0);
}

export async function getCompanyUsageContext(
  supabase: SupabaseClient,
  userId: string,
) {
  const company = await getCurrentCompanyForUser(supabase, userId);
  const [
    { data: billing, error: billingError },
    { data: entitlements, error: entitlementError },
  ] = await Promise.all([
    supabase
      .from("company_billing_accounts")
      .select("status,plan_key,trial_ends_at,stripe_subscription_id,current_period_start,current_period_end,cancel_at_period_end,trial_rollover_evaluations,trial_rollover_period_start,post_cancel_evaluations,post_cancel_starts_at,post_cancel_expires_at,updated_at")
      .eq("company_id", company.companyId)
      .maybeSingle(),
    supabase
      .from("company_entitlements")
      .select("gifted_evaluations")
      .eq("company_id", company.companyId)
      .maybeSingle(),
  ]);

  if (billingError) throw new Error(billingError.message);
  if (entitlementError) throw new Error(entitlementError.message);

  const status = String(billing?.status || "not_configured");
  const planKey = normalizePlanKey(billing?.plan_key);
  const giftedEvaluations = Math.max(
    0,
    Number(entitlements?.gifted_evaluations || 0),
  );
  const internalUnlimited = company.companySlug === "mindful-motor-co";
  const trialEndsAt = billing?.trial_ends_at ? new Date(billing.trial_ends_at) : null;
  const trialActive =
    !internalUnlimited &&
    status === "trialing" &&
    Boolean(trialEndsAt && trialEndsAt.getTime() > Date.now());
  // A Stripe test clock can cancel a subscription before the application clock
  // reaches the original paid-through date. Keep that paid period accessible.
  const now = Date.now();
  const periodStart = Date.parse(billing?.current_period_start || "");
  const periodEnd = Date.parse(billing?.current_period_end || "");
  const creditStart = Date.parse(billing?.post_cancel_starts_at || "");
  const paidThroughCancellation =
    status === "canceled" &&
    Boolean(billing?.stripe_subscription_id) &&
    Number.isFinite(periodStart) && Number.isFinite(periodEnd) &&
    Number.isFinite(creditStart) &&
    periodStart <= now && now < periodEnd && creditStart === periodEnd &&
    Number(billing?.post_cancel_evaluations || 0) > 0;
  const paidActive = internalUnlimited || allowsPaidEvaluationAccess(status) || paidThroughCancellation;
  const cancelCredits = cancellationWindow({
    status,
    startsAt: billing?.post_cancel_starts_at,
    expiresAt: billing?.post_cancel_expires_at,
    initialEvaluations: billing?.post_cancel_evaluations,
    usedDuringWindow: 0,
  });
  const paidUsageWindow = paidActive
    ? resolvePaidUsageWindow({
        stripeSubscriptionId: billing?.stripe_subscription_id,
        currentPeriodStart: billing?.current_period_start,
        currentPeriodEnd: billing?.current_period_end,
      })
    : calendarMonthWindow(new Date());

  const paidBillingPeriodReady =
    !paidActive || paidUsageWindow.kind !== "unsynchronized";
  const trialRolloverEvaluations =
    paidActive && paidBillingPeriodReady && !internalUnlimited
      ? trialRolloverForPeriod({
          firstPeriodStart: billing?.trial_rollover_period_start,
          currentPeriodStart: billing?.current_period_start,
          carryoverEvaluations: billing?.trial_rollover_evaluations,
        })
      : 0;

  return {
    company,
    status,
    billingRevision: billing?.updated_at ?? null,
    planKey,
    cancelAtPeriodEnd: Boolean(billing?.cancel_at_period_end),
    currentPeriodStart: billing?.current_period_start || null,
    currentPeriodEnd: billing?.current_period_end || null,
    trialRolloverEvaluations,
    cancelCredits,
    internalUnlimited,
    trialEndsAt: trialEndsAt?.toISOString() || null,
    trialActive,
    giftedEvaluations,
    paidActive,
    paidThroughCancellation,
    paidUsageWindow,
    // A Stripe subscription without an authoritative, current period must
    // not get a calendar-reset paid allowance (even on November 1).
    paidBillingPeriodReady,
  };
}

export async function getUsageSummary(
  supabase: SupabaseClient,
  userId: string,
) {
  const context = await getCompanyUsageContext(supabase, userId);
  const {
    company,
    planKey,
    internalUnlimited,
    trialActive,
    paidActive,
    giftedEvaluations,
    paidUsageWindow,
    paidBillingPeriodReady,
    trialRolloverEvaluations,
    cancelCredits,
  } = context;

  // Paid quotas (both evaluations and third-party API calls) follow the same
  // Stripe period. Trial activity predating that period never consumes it.
  const usageWindow = paidActive ? paidUsageWindow : cancelCredits.valid && cancelCredits.startsAt && cancelCredits.expiresAt
    ? { start: cancelCredits.startsAt, end: cancelCredits.expiresAt } : calendarMonthWindow(new Date());
  const windowFilter = {
    since: usageWindow.start,
    before: usageWindow.end,
  };
  const [trialEvaluationsUsed, countedEvaluations, countedProviderCalls, finalPaidPeriodUsage] =
    await Promise.all([
      countUsage(supabase, company.companyId, "evaluation_completed"),
      (paidActive ? paidBillingPeriodReady : cancelCredits.valid)
        ? countUsage(supabase, company.companyId, "evaluation_completed", windowFilter)
        : Promise.resolve(0),
      (paidActive ? paidBillingPeriodReady : cancelCredits.valid)
        ? countUsage(supabase, company.companyId, "provider_api_call", windowFilter)
        : Promise.resolve(0),
      cancelCredits.valid && !paidActive && context.currentPeriodStart && cancelCredits.startsAt
        ? countUsage(supabase, company.companyId, "evaluation_completed", {
            since: context.currentPeriodStart,
            before: cancelCredits.startsAt,
          })
        : Promise.resolve(0),
    ]);
  const monthlyEvaluationsUsed = countedEvaluations;
  const monthlyProviderCalls = countedProviderCalls;

  // An early cancellation event may have snapshot the balance before the
  // dealer finished spending the paid period. Reconcile, never double-grant.
  const remainingFinalPaid = Math.max(0, PLAN_LIMITS[planKey].evaluationsPerMonth - finalPaidPeriodUsage);
  const grace = cancellationWindow({
    status: context.status,
    startsAt: cancelCredits.startsAt,
    expiresAt: cancelCredits.expiresAt,
    initialEvaluations: Math.min(cancelCredits.initial, remainingFinalPaid),
    usedDuringWindow: paidActive ? 0 : countedEvaluations,
  });
  const limits = PLAN_LIMITS[planKey];
  const firstCycleAllowance = limits.evaluationsPerMonth + trialRolloverEvaluations;
  const trialRolloverEvaluationsRemaining =
    paidActive && paidBillingPeriodReady
      ? remainingTrialRollover({
          monthlyAllowance: limits.evaluationsPerMonth,
          carryover: trialRolloverEvaluations,
          periodEvaluationsUsed: monthlyEvaluationsUsed,
        })
      : 0;

  return {
    ...context,
    firstCycleAllowance,
    trialRolloverEvaluationsRemaining,
    postCancelActive: grace.active,
    postCancelBalance: grace.initial,
    postCancelUsed: paidActive ? 0 : countedEvaluations,
    postCancelRemaining: grace.remaining,
    postCancelStartsAt: grace.startsAt,
    postCancelExpiresAt: grace.expiresAt,
    trialEvaluationsUsed,
    trialEvaluationsRemaining: internalUnlimited
      ? null
      : Math.max(0, TRIAL_LIMITS.evaluationsTotal - trialEvaluationsUsed),
    monthlyEvaluationsUsed,
    monthlyEvaluationsRemaining: internalUnlimited
      ? null
      : !paidBillingPeriodReady
        ? 0
        : Math.max(0, limits.evaluationsPerMonth - monthlyEvaluationsUsed),
    giftedEvaluationsRemaining: internalUnlimited ? null : giftedEvaluations,
    effectiveEvaluationsRemaining: internalUnlimited
      ? null
      : paidActive
        ? (paidBillingPeriodReady
          ? Math.max(0, firstCycleAllowance - monthlyEvaluationsUsed)
          : 0) + giftedEvaluations
        : grace.remaining +
          (trialActive ? Math.max(0, TRIAL_LIMITS.evaluationsTotal - trialEvaluationsUsed) : 0) +
          giftedEvaluations,
    monthlyProviderCalls,
    limits,
    trialLimits: TRIAL_LIMITS,
    canUsePaidProviders:
      internalUnlimited ||
      (paidActive && paidBillingPeriodReady) ||
      (grace.active && grace.remaining > 0) ||
      giftedEvaluations > 0 ||
      (trialActive && trialEvaluationsUsed < TRIAL_LIMITS.evaluationsTotal),
  };
}

export async function checkUsageAllowance(args: {
  supabase: SupabaseClient;
  userId: string;
  kind: UsageKind;
  subjectKey?: string | null;
  expectedUnits?: number;
}) {
  const { supabase, userId, kind, subjectKey = null } = args;
  const expectedUnits = Math.max(1, Math.round(args.expectedUnits || 1));
  const summary = await getUsageSummary(supabase, userId);

  if (summary.internalUnlimited) {
    return { allowed: true as const, summary };
  }

  const giftedCreditsAvailable =
    Number(summary.giftedEvaluationsRemaining || 0) > 0;

  // Reopening or re-saving a completion must be idempotent, including after
  // the dealership has spent its final gifted credit. This subject already
  // counted; charging or paywalling it again would be incorrect.
  if (
    kind === "evaluation_completed" &&
    subjectKey &&
    (await countUsage(
      supabase,
      summary.company.companyId,
      "evaluation_completed",
      { subjectKey },
    )) > 0
  ) {
    return { allowed: true as const, summary, consumesGiftedEvaluation: false };
  }

  // Exhausting a trial prevents starting another evaluation; it should not
  // lock the dealer out of work they already completed. A subject with a
  // recorded completion may continue using review/refinement tools, while a
  // fresh evaluationUsageId still hits the paywall below.
  const existingCompletedEvaluation =
    Boolean(subjectKey) &&
    kind !== "evaluation_completed" &&
    (await countUsage(
      supabase,
      summary.company.companyId,
      "evaluation_completed",
      { subjectKey },
    )) > 0;

  if (
    ["past_due", "unpaid", "paused"].includes(summary.status) &&
    !giftedCreditsAvailable &&
    !existingCompletedEvaluation
  ) {
    return {
      allowed: false as const,
      code: "PAYMENT_REQUIRED",
      status: 402,
      message: "Your subscription payment is due. Update your payment details in Billing to start new evaluations.",
      summary,
    };
  }

  if (
    summary.status === "canceled" &&
    !summary.paidThroughCancellation &&
    !summary.postCancelActive &&
    !giftedCreditsAvailable &&
    !existingCompletedEvaluation
  ) {
    const startsAt = Date.parse(summary.postCancelStartsAt || "");
    const scheduled = Number.isFinite(startsAt) &&
      startsAt > Date.now() &&
      summary.postCancelBalance > 0;
    return {
      allowed: false as const,
      code: scheduled ? "CANCELLATION_CREDITS_SCHEDULED" : "CANCELLATION_CREDITS_UNAVAILABLE",
      status: 402,
      message: scheduled
        ? `Your ${summary.postCancelBalance} unused paid evaluations are preserved. They become available when your paid subscription period ends. The 30-day window and exact expiration date are shown in Billing.`
        : "Your subscription has ended and no paid evaluations remain available. Choose a plan to continue.",
      summary,
    };
  }

  if (
    summary.status === "canceled" &&
    summary.postCancelActive &&
    summary.postCancelRemaining === 0 &&
    !giftedCreditsAvailable &&
    !existingCompletedEvaluation
  ) {
    return {
      allowed: false as const,
      code: "CANCELLATION_CREDITS_EXHAUSTED",
      status: 402,
      message: "You have used all evaluations from your canceled plan. Choose a plan to continue.",
      summary,
    };
  }

  if (
    !summary.paidActive &&
    !summary.postCancelActive &&
    !summary.trialActive &&
    !giftedCreditsAvailable &&
    !existingCompletedEvaluation
  ) {
    return {
      allowed: false as const,
      code: "TRIAL_EXPIRED",
      status: 402,
      message: "Your free trial has ended. Choose a plan to continue evaluating vehicles.",
      summary,
    };
  }

  if (
    !summary.paidActive &&
    !summary.postCancelActive &&
    summary.trialEvaluationsUsed >= TRIAL_LIMITS.evaluationsTotal &&
    !giftedCreditsAvailable &&
    !existingCompletedEvaluation
  ) {
    return {
      allowed: false as const,
      code: "TRIAL_EVALUATIONS_USED",
      status: 402,
      message: "You’ve used your 5 free evaluations. Choose a plan to continue.",
      summary,
    };
  }

  if (
    summary.paidActive &&
    !summary.paidBillingPeriodReady &&
    !giftedCreditsAvailable &&
    !existingCompletedEvaluation
  ) {
    return {
      allowed: false as const,
      code: "BILLING_PERIOD_UNAVAILABLE",
      status: 503,
      message: "Subscription billing period is awaiting synchronization. Please try again shortly.",
      summary,
    };
  }

  if (
    kind === "evaluation_completed" &&
    summary.paidActive &&
    summary.monthlyEvaluationsUsed >= summary.firstCycleAllowance &&
    !giftedCreditsAvailable
  ) {
    return {
      allowed: false as const,
      code: "EVALUATION_LIMIT_REACHED",
      status: 402,
      message: "You’ve reached this month’s evaluation allowance. Upgrade your plan to continue.",
      summary,
    };
  }

  if (subjectKey && kind !== "evaluation_completed" && kind !== "provider_api_call") {
    const usedForVehicle = await countUsage(
      supabase,
      summary.company.companyId,
      kind,
      { subjectKey },
    );

    const perVehicleLimit = !(summary.paidActive || summary.postCancelActive)
      ? kind === "market_search"
        ? TRIAL_LIMITS.marketSearchesPerEvaluation
        : kind === "auto_dev_discovery"
          ? TRIAL_LIMITS.autoDevPerEvaluation
          : kind === "evaluation_summary"
            ? TRIAL_LIMITS.evaluationSummariesPerEvaluation
            : TRIAL_LIMITS.conditionAnalysesPerEvaluation
      : kind === "market_search"
        ? summary.limits.marketSearchesPerEvaluation
        : kind === "auto_dev_discovery"
          ? summary.limits.autoDevPerEvaluation
          : kind === "evaluation_summary"
            ? summary.limits.evaluationSummariesPerEvaluation
            : summary.limits.conditionAnalysesPerEvaluation;

    if (usedForVehicle + expectedUnits > perVehicleLimit) {
      return {
        allowed: false as const,
        code: "PER_EVALUATION_USAGE_LIMIT",
        status: 429,
        message:
          kind === "market_search"
            ? "This evaluation has reached its extended market-search allowance."
            : kind === "auto_dev_discovery"
              ? "This evaluation has reached its national-discovery allowance."
              : kind === "evaluation_summary"
                ? "This evaluation has reached its AI summary allowance."
                : "This evaluation has reached its AI condition-analysis allowance.",
        summary,
      };
    }
  }

  if (kind === "provider_api_call") {
    const providerLimit =
      !(summary.paidActive || summary.postCancelActive)
        ? TRIAL_LIMITS.providerCallsTotal
        : summary.limits.providerCallsPerMonth;

    if (summary.monthlyProviderCalls + expectedUnits > providerLimit) {
      return {
        allowed: false as const,
        code: "PROVIDER_SAFETY_LIMIT",
        status: 429,
        message:
          "This workspace has reached an internal provider safety limit. Existing evaluations remain available.",
        summary,
      };
    }
  }

  const consumesGiftedEvaluation =
    kind === "evaluation_completed" &&
    !summary.internalUnlimited &&
    giftedCreditsAvailable &&
    (summary.paidActive
      ? !summary.paidBillingPeriodReady ||
        summary.monthlyEvaluationsUsed >= summary.firstCycleAllowance
      : summary.postCancelActive
        ? summary.postCancelRemaining <= 0
        : !summary.trialActive ||
          summary.trialEvaluationsUsed >= TRIAL_LIMITS.evaluationsTotal);

  return {
    allowed: true as const,
    summary,
    consumesGiftedEvaluation,
  };
}

export async function recordUsageEvent(args: {
  supabase: SupabaseClient;
  companyId: string;
  userId?: string | null;
  kind: UsageKind;
  subjectKey?: string | null;
  units?: number;
  idempotencyKey?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const { error } = await args.supabase.from("company_usage_events").insert({
    company_id: args.companyId,
    user_id: args.userId || null,
    event_type: args.kind,
    subject_key: args.subjectKey || null,
    units: Math.max(0, Math.round(args.units || 1)),
    idempotency_key: args.idempotencyKey || null,
    metadata: args.metadata || {},
  });

  if (error && error.code !== "23505") throw new Error(error.message);
}
