import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getCurrentCompanyForUser } from "../supabase/company";
import { checkUsageAllowance, evaluationUsageSubject, getUsageSummary } from "./usage";

export class CompletionError extends Error {
  constructor(message:string, public status:number, public code:string){super(message);}
}
type Evidence = {hasUsableValuation:boolean;valuationCompCount:number};
type Body = Record<string,unknown>;
const asRecord=(value:unknown):Body=>value && typeof value==="object" && !Array.isArray(value)?value as Body:{};
// Bind a paid session to its vehicle, not to editable mileage, bid or cost inputs.
// VIN-less evaluations can only bind to the declared basic vehicle configuration;
// this is not authentication of the vehicle or upstream listing evidence.
function vehicleIdentity(body:Body):string|null {
  const decoded=asRecord(body.decodedVehicle),manual=asRecord(body.manualVehicle);
  const normalize=(value:unknown)=>typeof value==="string"||typeof value==="number"?String(value).trim().toUpperCase().replace(/\s+/g," "):"";
  const decodedVin=normalize(decoded.vin),enteredVin=normalize(body.vin);
  if(decodedVin&&enteredVin&&decodedVin!==enteredVin) throw new CompletionError("Vehicle VIN changed. Start a new evaluation.",409,"VEHICLE_CHANGED");
  const vin=decodedVin||enteredVin;
  const basics=[normalize(decoded.year||manual.year),normalize(decoded.make||manual.make),normalize(decoded.model||manual.model)];
  const trim=normalize(decoded.trim||manual.trim);
  if(!vin&&!basics.every(Boolean)) return null;
  const identity=vin?["vin",vin]:["manual",...basics,trim];
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

/** The server derives evidence before invoking this function. The company and
 * existing saved record are resolved from authenticated membership, never body.companyId. */
export async function completeAuthorityEvaluation(admin:SupabaseClient,userId:string,body:Body,evidence:Evidence,expectedCompanyId?:string) {
  const company=await getCurrentCompanyForUser(admin,userId);
  if(expectedCompanyId && expectedCompanyId!==company.companyId) throw new CompletionError("Company context changed.",409,"COMPANY_CHANGED");
  const rawId=typeof body.evaluationUsageId==="string"?body.evaluationUsageId.trim():"";
  if(!/^[a-zA-Z0-9:_-]{1,120}$/.test(rawId)) throw new CompletionError("Evaluation session is missing. Reopen and retry.",422,"INVALID_SUBJECT");
  const subjectKey=evaluationUsageSubject({evaluationUsageId:rawId});
  const identity=vehicleIdentity(body);
  if(!identity) throw new CompletionError("Vehicle identity is missing. Reopen and retry.",422,"INVALID_VEHICLE");
  // Protect existing priced evaluations created before the new metering contract,
  // while never grandfathering an unpriced saved result.
  if(body.id){
    const {data,error}=await admin.from("auction_evaluations").select("id,payload,target_resale_used").eq("id",String(body.id)).eq("company_id",company.companyId).maybeSingle();
    if(error) throw new Error(error.message);
    if(!data) throw new CompletionError("Evaluation not found.",404,"EVALUATION_NOT_FOUND");
    const prior=asRecord(data.payload);
    const priorIdentity=vehicleIdentity(prior);
    if(priorIdentity&&priorIdentity!==identity) throw new CompletionError("Vehicle changed. Start a new evaluation.",409,"VEHICLE_CHANGED");
    const priorId=typeof prior.evaluationUsageId==="string"&&prior.evaluationUsageId.trim()?prior.evaluationUsageId:`saved-${data.id}`;
    if(evaluationUsageSubject({evaluationUsageId:priorId})!==subjectKey)
      throw new CompletionError("Evaluation session changed. Reopen and retry.",409,"SUBJECT_CHANGED");
    // Legacy payloads were editable by authenticated dealers. Never derive
    // grandfathering from a mutable receipt or comp count at request time.
    const {data:exemption,error:exemptionError}=await admin.from("lot_logic_legacy_completion_exemptions")
      .select("evaluation_id").eq("evaluation_id",String(data.id)).eq("company_id",company.companyId).eq("subject_key",subjectKey).maybeSingle();
    if(exemptionError) throw new Error(exemptionError.message);
    if(exemption) return {status:"historical" as const,subjectKey};
  }
  if(!evidence.hasUsableValuation) return {status:"unpriced" as const,subjectKey};
  // Snapshot total event rows before policy calculation. Even if another subject
  // spends the last plan credit before our RPC, the CAS forces re-evaluation.
  for(let attempt=0;attempt<3;attempt++){
    const {count,error}=await admin.from("company_usage_events").select("id",{count:"exact",head:true})
      .eq("company_id",company.companyId).eq("event_type","evaluation_completed");
    if(error || count===null) throw new Error(error?.message||"Usage count unavailable.");
    const checkedAt=Date.now();
    const allowance=await checkUsageAllowance({supabase:admin,userId,kind:"evaluation_completed",subjectKey});
    if(allowance.summary.company.companyId!==company.companyId) throw new CompletionError("Company context changed.",409,"COMPANY_CHANGED");
    const deadlines=[allowance.summary.trialEndsAt,allowance.summary.paidUsageWindow.end,
      allowance.summary.postCancelStartsAt,allowance.summary.postCancelExpiresAt]
      .map(v=>v?Date.parse(v):NaN).filter(v=>Number.isFinite(v)&&v>checkedAt);
    const {data,error:commitError}=await admin.rpc("commit_lot_logic_evaluation_completion",{
      p_company_id:company.companyId,p_user_id:userId,p_subject_key:subjectKey,
      p_expected_used:count,p_expected_billing_updated_at:allowance.summary.billingRevision,
      p_expected_gift_balance:allowance.summary.giftedEvaluations,
      p_valid_until:deadlines.length?new Date(Math.min(...deadlines)).toISOString():null,
      p_use_gift:allowance.allowed&&"consumesGiftedEvaluation" in allowance&&allowance.consumesGiftedEvaluation===true,
      p_recovery_only:!allowance.allowed,p_comp_count:evidence.valuationCompCount,p_vehicle_identity:identity,
    });
    if(commitError) throw new Error(commitError.message);
    if(data==="recorded"||data==="already_recorded") return {status:"recorded" as const,subjectKey};
    if(data==="subject_changed") throw new CompletionError("Vehicle changed. Start a new evaluation.",409,"VEHICLE_CHANGED");
    if(data==="forbidden") throw new CompletionError("Evaluation access unavailable.",403,"FORBIDDEN");
    if(data==="not_recoverable"&&!allowance.allowed) throw new CompletionError(allowance.message,allowance.status,allowance.code);
    if(data!=="retry") throw new Error("Unexpected completion response.");
  }
  throw new CompletionError("Usage changed while confirming this evaluation. Please retry.",409,"USAGE_CHANGED");
}
export {getUsageSummary};
