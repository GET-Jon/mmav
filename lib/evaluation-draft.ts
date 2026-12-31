import type { VinDecodeResult } from "../types/vin";

// The legacy global key is intentionally not read: it may belong to another user.
export const evaluationDraftStorageKey = "mmav:evaluationDraft:v1";

export function evaluationDraftStorageKeyForUser(userId: string): string {
  if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
    throw new Error("A valid authenticated user ID is required for evaluation drafts.");
  }
  return `mmav:evaluationDraft:v2:${userId}`;
}

type EvidenceIdentity = {
  evaluationUsageId?: string;
  vin?: string;
  targetMileage?: number;
  decodedVehicle?: Partial<VinDecodeResult> | null;
};

/** Recovery is deliberately limited to the same VIN-based evaluation and mileage.
 * A real vehicle/configuration change or deliberate new evaluation must never
 * inherit evidence from the previous vehicle. */
export function verdictEvidenceScope(value: EvidenceIdentity): string | null {
  const decoded = value.decodedVehicle;
  const normalize = (field?: string) => (field || "").trim().toUpperCase();
  const vin = normalize(decoded?.vin);
  if (!value.evaluationUsageId || !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) ||
      normalize(value.vin) !== vin || !value.targetMileage || !decoded?.year ||
      !decoded.make || !decoded.model) return null;
  return JSON.stringify([value.evaluationUsageId, vin, value.targetMileage,
    normalize(decoded.year), normalize(decoded.make), normalize(decoded.model), normalize(decoded.trim),
    normalize(decoded.driveType), normalize(decoded.fuelType), normalize(decoded.engineCylinders), normalize(decoded.bodyClass),
    normalize(decoded.secondaryFuel), normalize(decoded.electrificationLevel),
    normalize(decoded.dealerConfirmedConfiguration?.trim), normalize(decoded.dealerConfirmedConfiguration?.drivetrain),
    normalize(decoded.dealerConfirmedConfiguration?.cylinders), normalize(decoded.dealerConfirmedConfiguration?.cab),
    normalize(decoded.dealerConfirmedConfiguration?.bed)]);
}

export function shouldRecoverVerdictEvidence(
  checkpointScope: string | null,
  currentScope: string | null,
  candidateCount: number,
  stage: string,
  searching: boolean,
): boolean {
  return stage === "verdict" && !searching && candidateCount === 0 &&
    checkpointScope !== null && checkpointScope === currentScope;
}

/** Optional fields keep pre-existing drafts and saved evaluations readable. */
export function readDraftContinuation(value: unknown) {
  const draft = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const answer = draft.shadowClarification;
  const clarification = answer && typeof answer === "object" ? answer as Record<string, unknown> : {};
  const entries = clarification.values && typeof clarification.values === "object" && !Array.isArray(clarification.values)
    ? Object.entries(clarification.values).filter((entry): entry is [string, string] => typeof entry[1] === "string")
    : [];
  return {
    savedEvaluationId: typeof draft.savedEvaluationId === "string" && /^[0-9a-f-]{36}$/i.test(draft.savedEvaluationId) ? draft.savedEvaluationId : null,
    shadowClarification: { scope: typeof clarification.scope === "string" ? clarification.scope : "", values: Object.fromEntries(entries) },
    manuallyEditedCosts: draft.manuallyEditedCosts === true,
  };
}
