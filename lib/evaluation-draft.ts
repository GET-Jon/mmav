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
  decodedVehicle?: { vin?: string; year?: string; make?: string; model?: string; trim?: string; driveType?: string; fuelType?: string; engineCylinders?: string; bodyClass?: string } | null;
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
    normalize(decoded.driveType), normalize(decoded.fuelType), normalize(decoded.engineCylinders), normalize(decoded.bodyClass)]);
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
