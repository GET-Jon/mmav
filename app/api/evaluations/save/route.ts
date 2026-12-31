import { completeAuthorityEvaluation, CompletionError } from "@/lib/billing/authority-completion";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { authorityEnabled, authorityFields, recomputeAuthority, type AuthorityRecord } from "@/lib/decision-engine/authority";
import { NextResponse } from "next/server";
import { createTraceId, recordSystemEvent } from "@/lib/observability/telemetry";
import { recordPrediction } from "@/lib/lot-logic-intelligence";
import { getCurrentCompanyForUser } from "@/lib/supabase/company";
import {
  createSupabaseServerAuthClient,
  getCurrentUser,
} from "@/lib/supabase/server-auth";

type JsonRecord = Record<string, unknown>;

function toRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function toNumber(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function toInteger(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

function toStringOrNull(value: unknown) {
  const clean = String(value || "").trim();
  return clean || null;
}

function evaluationSubjectKey(prefix: string, make: string | null, model: string | null) {
  return [prefix, make || "unknown_make", model || "unknown_model"].join("_");
}

async function recordEvaluationPredictions(args: {
  supabase: Awaited<ReturnType<typeof createSupabaseServerAuthClient>>;
  companyId: string;
  userId: string;
  evaluationId: string;
  body: JsonRecord;
  row: JsonRecord;
}) {
  const { supabase, companyId, userId, evaluationId, body, row } = args;
  const valuation = toRecord(body.valuation);
  const canonical = body.authoritativeDecision as AuthorityRecord | undefined;
  const decisionFields = canonical ? authorityFields(canonical.snapshot) : null;
  const valuationInput = toRecord(body.valuationInput);
  const conditionAnalysis = toRecord(body.conditionAnalysis);
  const modelName = (process.env.AI_MODEL ?? "gemini-3.1-flash-lite")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^models\//, "");

  const make = toStringOrNull(row.make);
  const model = toStringOrNull(row.model);
  const contextSnapshot = {
    source: "evaluator_save",
    vehicle: {
      year: row.year,
      make: row.make,
      model: row.model,
      trim: row.trim,
      mileage: row.mileage,
      vin: row.vin,
    },
    auctionSite: row.auction_site,
    currentBid: toNumber(valuationInput.currentBid),
    targetRetail: decisionFields ? decisionFields.target_resale_used : toNumber(valuationInput.targetResaleUsed),
    riskGrade: row.risk_grade,
  };

  const writes: Promise<unknown>[] = [];

  if (
    canonical || toNumber(valuation.safeBid) !== null ||
    toNumber(valuation.maxSmartBid) !== null ||
    toNumber(valuation.stretchBid) !== null
  ) {
    writes.push(
      recordPrediction(supabase, {
        companyId,
        evaluationId,
        predictionType: "bid",
        subjectKey: evaluationSubjectKey("bid", make, model),
        predictedValue: {
          safeBid: decisionFields ? decisionFields.safe_bid : toNumber(valuation.safeBid),
          maxSmartBid: decisionFields ? decisionFields.max_smart_bid : toNumber(valuation.maxSmartBid),
          stretchBid: decisionFields ? null : toNumber(valuation.stretchBid),
          expectedGrossProfit: decisionFields ? decisionFields.expected_gross_profit : toNumber(valuation.expectedGrossProfit),
          decision: decisionFields ? decisionFields.decision : toStringOrNull(valuation.decision),
          ...(canonical ? {decisionSchema:canonical.schema} : {}),
          riskGrade: toStringOrNull(valuation.riskGrade),
          finalRetailTarget: decisionFields ? decisionFields.target_resale_used : toNumber(
            body.finalRetailTarget ?? valuationInput.targetResaleUsed,
          ),
        },
        modelProvider: process.env.AI_PROVIDER ?? "google",
        modelName,
        promptVersion: canonical ? "lot-logic-authoritative-decision/v1" : "evaluator-v15-intelligence-1",
        contextSnapshot,
        createdBy: userId,
      }),
    );
  }

  const reconPlanning = toNumber(
    conditionAnalysis.planningEstimate ??
      body.conditionAnalysisPlanningEstimate ??
      body.reconditioningCost,
  );
  const reconLow = toNumber(conditionAnalysis.estimatedCostLow);
  const reconHigh = toNumber(conditionAnalysis.estimatedCostHigh);

  if (reconPlanning !== null || reconLow !== null || reconHigh !== null) {
    writes.push(
      recordPrediction(supabase, {
        companyId,
        evaluationId,
        predictionType: "recon_total",
        subjectKey: evaluationSubjectKey("recon", make, model),
        predictedCostLow: reconLow ?? reconPlanning,
        predictedCostHigh: reconHigh ?? reconPlanning,
        predictedElapsedMinutes:
          toNumber(conditionAnalysis.estimatedReadyDaysHigh) !== null
            ? Math.round(Number(conditionAnalysis.estimatedReadyDaysHigh) * 24 * 60)
            : null,
        predictedValue: {
          planningEstimate: reconPlanning,
          readyDaysLow: toNumber(conditionAnalysis.estimatedReadyDaysLow),
          readyDaysHigh: toNumber(conditionAnalysis.estimatedReadyDaysHigh),
          applied: body.conditionAnalysisApplied === true,
        },
        modelProvider: process.env.AI_PROVIDER ?? "google",
        modelName,
        promptVersion: "condition-analysis-v15-intelligence-1",
        contextSnapshot,
        createdBy: userId,
      }),
    );
  }

  if (writes.length) await Promise.all(writes);
}

export async function POST(request: Request) {
  const traceId = request.headers.get("x-lot-logic-trace-id") || createTraceId("evaluation");
  const startedAt = Date.now();

  try {
    const user = await getCurrentUser();

    if (!user) {
      await recordSystemEvent({
        traceId,
        subsystem: "evaluator",
        eventName: "evaluation_save",
        status: "error",
        durationMs: Date.now() - startedAt,
        message: "Unauthorized save attempt.",
      });
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = toRecord(await request.json());

    const supabase = await createSupabaseServerAuthClient();
    const company = await getCurrentCompanyForUser(supabase, user.id);
    // This route is the trusted writer for the saved evaluation payload.
    // Keep the authenticated tenant lookup and explicit company filters; only
    // the table write uses the service role, not the caller-supplied company.
    const evaluationWriter = createSupabaseAdminClient();

    // The server owns this field. Reject stale/mixed clients, rather than
    // silently saving 1.0 while the browser displayed 2.0.
    delete body.authoritativeDecision;
    delete body.authorityEvidence;
    delete body.authorityCompletion;
    if (authorityEnabled()) {
      let result;
      try {
        result = recomputeAuthority(body);
        body.authoritativeDecision = result.authoritativeDecision;
        body.authorityEvidence = result.authorityEvidence;
        body.valuation = result.legacy;
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid decision inputs." }, { status: 422 });
      }
      // Enforce the same completion gate even when a priced result was refined
      // from an unpriced Verdict or the browser skipped the transition.
      body.authorityCompletion=await completeAuthorityEvaluation(evaluationWriter,user.id,body,result.completionEvidence,company.companyId);
    } else if (body.decisionAuthorityInput) {
      return NextResponse.json({ error: "Decision engine version changed. Refresh before saving." }, { status: 409 });
    }
    delete body.decisionAuthorityInput;
    const id = toStringOrNull(body.id);

    const decodedVehicle = toRecord(body.decodedVehicle);
    const manualVehicle = toRecord(body.manualVehicle);
    const valuationInput = toRecord(body.valuationInput);
    const valuation = toRecord(body.valuation);

    const row: JsonRecord = {
      company_id: company.companyId,
      // Pipeline status has its own endpoint; a routine re-save must not reset it.
      ...(!id ? { status: "watching" } : {}),

      vin: toStringOrNull(decodedVehicle.vin ?? body.vin),
      vehicle_title: toStringOrNull(body.vehicleTitle),

      year: toInteger(decodedVehicle.year ?? manualVehicle.year),
      make: toStringOrNull(decodedVehicle.make ?? manualVehicle.make),
      model: toStringOrNull(decodedVehicle.model ?? manualVehicle.model),
      trim: toStringOrNull(decodedVehicle.trim ?? manualVehicle.trim),
      mileage: toInteger(body.targetMileage),

      auction_site: toStringOrNull(body.auctionSite),
      auction_url: toStringOrNull(body.auctionUrl),
      auction_ends_at: body.auctionEndsAt ?? null,

      current_bid: toNumber(valuationInput.currentBid),
      target_resale_used: toNumber(valuationInput.targetResaleUsed),

      safe_bid: toNumber(valuation.safeBid),
      max_smart_bid: toNumber(valuation.maxSmartBid),
      stretch_bid: toNumber(valuation.stretchBid),
      expected_gross_profit: toNumber(valuation.expectedGrossProfit),

      decision: toStringOrNull(valuation.decision),
      risk_grade: toStringOrNull(valuation.riskGrade),

      updated_by: user.id,

      payload: body,
    };

    if (id) {
      const { data, error } = await evaluationWriter
        .from("auction_evaluations")
        .update(row)
        .eq("id", id)
        .eq("company_id", company.companyId)
        .select("id, updated_at")
        .single();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      try {
        await recordEvaluationPredictions({
          supabase,
          companyId: company.companyId,
          userId: user.id,
          evaluationId: data.id,
          body,
          row,
        });
      } catch (error) {
        console.warn("Evaluation saved but intelligence snapshot failed:", error);
      }

      await recordSystemEvent({
        companyId: company.companyId,
        userId: user.id,
        traceId,
        subsystem: "evaluator",
        eventName: "evaluation_saved",
        status: "ok",
        durationMs: Date.now() - startedAt,
        evaluationId: data.id,
        metadata: { mode: "updated" },
      });

      return NextResponse.json({
        id: data.id,
        savedAt: data.updated_at,
        mode: "updated",
        ...(body.authoritativeDecision ? {authoritativeDecision:body.authoritativeDecision,authorityCompletion:body.authorityCompletion} : {}),
        traceId,
      });
    }

    const { data, error } = await evaluationWriter
      .from("auction_evaluations")
      .insert({
        ...row,
        created_by: user.id,
      })
      .select("id, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    try {
      await recordEvaluationPredictions({
        supabase,
        companyId: company.companyId,
        userId: user.id,
        evaluationId: data.id,
        body,
        row,
      });
    } catch (error) {
      console.warn("Evaluation saved but intelligence snapshot failed:", error);
    }

    await recordSystemEvent({
      companyId: company.companyId,
      userId: user.id,
      traceId,
      subsystem: "evaluator",
      eventName: "evaluation_saved",
      status: "ok",
      durationMs: Date.now() - startedAt,
      evaluationId: data.id,
      metadata: { mode: "created" },
    });

    return NextResponse.json({
      id: data.id,
      savedAt: data.created_at,
      mode: "created",
      ...(body.authoritativeDecision ? {authoritativeDecision:body.authoritativeDecision,authorityCompletion:body.authorityCompletion} : {}),
      traceId,
    });
  } catch (error) {
    if(error instanceof CompletionError) return NextResponse.json({error:error.message,code:error.code},{status:error.status});
    await recordSystemEvent({
      traceId,
      subsystem: "evaluator",
      eventName: "evaluation_save",
      status: "error",
      durationMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : "Failed to save evaluation.",
    });
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to save evaluation.",
      },
      { status: 500 },
    );
  }
}
