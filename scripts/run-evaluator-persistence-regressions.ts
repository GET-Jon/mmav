/** Actual route and allowance code against synthetic in-memory PostgREST fixtures.
 * This does not simulate RLS, provider calls, SQL transactions or concurrent writes.
 */
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkUsageAllowance, evaluationUsageSubject, recordUsageEvent } from "../lib/billing/usage";
import { acquisitionReview } from "../lib/decision-engine/acquisition-review";
import { authorityCompletionEvidence, authorityFields, projectAuthority, readAuthorityRecord } from "../lib/decision-engine/authority";
import { calculateValuation } from "../lib/valuation";
import { defaultAssumptions } from "../lib/assumptions";
import type { EngineInput } from "../lib/decision-engine/v2";
import { readDraftContinuation } from "../lib/evaluation-draft";

type Row = Record<string, any>;
const rows: Record<string, Row[]> = {
  company_memberships: ["a", "b"].map(key => ({
    user_id: "user-" + key, status: "active", company_id: key, role: "owner",
    company: {id: key, slug: "fixture-" + key, name: key, status: "active"},
  })),
  auction_evaluations: [],
  company_billing_accounts: ["a", "b"].map(key => ({
    company_id: key, status: "trialing", trial_ends_at: new Date(Date.now()+86400000).toISOString(),
  })),
  company_entitlements: [{company_id: "a", gifted_evaluations: 0}, {company_id: "b", gifted_evaluations: 1}],
  company_usage_events: [],
};
let sequence = 0;
class Query {
  private filters: ((row: Row) => boolean)[] = [];
  private updateRow?: Row;
  private insertRow?: Row;
  private max = Infinity;
  constructor(private table: string) { assert.ok(rows[table], "Unexpected table " + table); }
  select(_fields: string) { return this; }
  eq(key: string, value: unknown) { this.filters.push(row=>row[key]===value); return this; }
  gte(key: string, value: string) { this.filters.push(row=>row[key]>=value); return this; }
  lt(key: string, value: string) { this.filters.push(row=>row[key]<value); return this; }
  order(_key: string, _options: unknown) { return this; }
  limit(value: number) { this.max=value; return this; }
  update(row: Row) { this.updateRow=row; return this; }
  insert(row: Row) { this.insertRow=row; return this; }
  private run() {
    if (this.insertRow) {
      const row = this.insertRow;
      if (this.table==="company_usage_events" && row.idempotency_key && rows[this.table].some(r=>r.company_id===row.company_id && r.idempotency_key===row.idempotency_key))
        return {data:null, error:{code:"23505",message:"duplicate usage key"}};
      const newRow = {...row, id:"00000000-0000-4000-8000-"+String(++sequence).padStart(12,"0"), created_at:new Date().toISOString(), updated_at:new Date().toISOString()};
      rows[this.table].push(newRow);
      return {data:[newRow],error:null};
    }
    const selected=rows[this.table].filter(row=>this.filters.every(f=>f(row))).slice(0,this.max);
    if(this.updateRow) for(const row of selected) Object.assign(row, this.updateRow);
    return {data:selected,error:null};
  }
  then(resolve: (value: unknown)=>unknown, reject?: (reason: unknown)=>unknown) { return Promise.resolve().then(()=>this.run()).then(resolve,reject); }
  async single() { const result=this.run(); return result.error ? result : result.data?.length===1 ? {data:result.data[0],error:null} : {data:null,error:{code:"PGRST116",message:"Expected one row"}}; }
  async maybeSingle() { const result=this.run(); return result.error ? result : {data:result.data?.[0]??null,error:null}; }
}
const supabase = {from: (table:string)=>new Query(table)} as unknown as SupabaseClient;
let user: {id:string;email:string}|null = {id:"user-a",email:"a@example.invalid"};
// Replace only external boundaries. Route and company/billing rules are real.
function stub(path:string,exports:Record<string, unknown>) {
  const id=require.resolve(path);
  require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;
}
stub("../lib/supabase/server-auth",{getCurrentUser:async()=>user,createSupabaseServerAuthClient:async()=>supabase});
stub("../lib/observability/telemetry",{createTraceId:()=>"fixture-trace",recordSystemEvent:async()=>{}});
stub("../lib/lot-logic-intelligence",{recordPrediction:async()=>{}});
stub("../components/evaluation/evaluation-workspace",{EvaluationWorkspace:()=>null});
const {POST:save}=require("../app/api/evaluations/save/route") as typeof import("../app/api/evaluations/save/route");
const {PATCH:status}=require("../app/api/evaluations/status/route") as typeof import("../app/api/evaluations/status/route");
const {default:reopen}=require("../app/deals/[id]/page") as typeof import("../app/deals/[id]/page");
const request=(body:Row)=>new Request("http://fixture.invalid/api",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
const selectUser=(key:string)=>{user={id:"user-"+key,email:key+"@example.invalid"};};
async function main() {
  const input={evaluationUsageId:"fixture-eval",vehicleTitle:"Synthetic pickup",targetMileage:50000,
    decodedVehicle:{year:"2019",make:"Toyota",model:"Tacoma",trim:"SR"},
    valuationInput:{currentBid:10000},valuation:{safeBid:11000},
    shadowClarification:{scope:"fixture",values:{cab:"regular"}},
    marketCheckApiUsage:{marketLiquidity:{soldMedianDays:35,historicalSoldCount:12}},
    manuallyEditedCosts:true, status:"watching",company_id:"b"};
  let response=await save(request(input));
  assert.equal(response.status,200);
  const created=await response.json();
  assert.equal(created.mode,"created");
  assert.equal(rows.auction_evaluations[0].company_id,"a");
  assert.equal(rows.auction_evaluations[0].status,"watching");
  assert.equal((await status(request({id:created.id,status:"bid"}))).status,200);
  const restored=readDraftContinuation(JSON.parse(JSON.stringify({savedEvaluationId:created.id,...input})));
  response=await save(request({...input,id:restored.savedEvaluationId,valuationInput:{currentBid:10500}}));
  assert.equal((await response.json()).mode,"updated");
  assert.equal(rows.auction_evaluations.length,1);
  assert.equal(rows.auction_evaluations[0].status,"bid");
  assert.equal(rows.auction_evaluations[0].current_bid,10500);
  const page=await reopen({params:Promise.resolve({id:created.id})});
  assert.equal(page.props.initialSavedEvaluationId,created.id);
  assert.equal(page.props.initialSavedPayload.marketCheckApiUsage.marketLiquidity.soldMedianDays,35);
  assert.deepEqual(page.props.initialSavedPayload.shadowClarification,input.shadowClarification);
  selectUser("b");
  assert.notEqual((await save(request({...input,id:created.id}))).status,200);
  assert.notEqual((await status(request({id:created.id,status:"passed"}))).status,200);
  await assert.rejects(()=>reopen({params:Promise.resolve({id:created.id})}), /NEXT_HTTP_ERROR_FALLBACK;404/);
  assert.equal(rows.auction_evaluations[0].status,"bid");
  assert.equal(rows.auction_evaluations[0].current_bid,10500);
  user=null;
  assert.equal((await save(request(input))).status,401);
  assert.equal((await status(request({id:created.id,status:"passed"}))).status,401);
  await assert.rejects(()=>reopen({params:Promise.resolve({id:created.id})}), /NEXT_HTTP_ERROR_FALLBACK;404/);

  selectUser("a");
  const valuation={currentBid:10000,targetResaleUsed:23000,targetProfit:0,totalRiskPoints:0,
    costs:{auctionFee:500,transport:500,recon:500,detailAdmin:500,generalRiskReserve:0,brandRiskAdd:0,titleHistoryRiskAdd:0,conditionRiskAdd:0}};
  const legacy=calculateValuation(valuation,defaultAssumptions);
  const market={year:2019,make:"Toyota",model:"Tacoma",mileage:50000,trim:"SR"};
  const decision:Omit<EngineInput,"valuation">={market:{count:0,confidence:"None",manualOverride:true},
    condition:{status:"clear",reviewed:true,materialRisk:false,riskGrade:legacy.riskGrade},searching:false,
    purchasingProfile:defaultAssumptions.purchasingProfile??null,minimumProfit:defaultAssumptions.bidSettings.minimumTargetProfit};
  const manualReview=acquisitionReview({...market,comps:[],assumptions:defaultAssumptions},{...decision,valuation},legacy,null);
  const expected=manualReview.snapshot;
  assert.deepEqual(authorityCompletionEvidence(manualReview),{hasUsableValuation:false,valuationCompCount:0});
  const v2={...input,id:created.id,valuationInput:valuation,valuation:{...legacy,maxSmartBid:999999},comps:[],
    assumptionsSnapshot:defaultAssumptions,finalTargetOverride:23000,decisionAuthorityInput:{market,decision,timing:{},expected}};
  const previousAuthority=process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY;
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="1";
  assert.equal((await save(request({...input,id:created.id}))).status,422,"stale legacy client fails closed");
  const changed={...v2,decisionAuthorityInput:{...v2.decisionAuthorityInput,expected:{...expected,profit:999999}}};
  assert.equal((await save(request(changed))).status,422);
  assert.equal(rows.auction_evaluations[0].current_bid,10500,"mismatch must not write");
  response=await save(request(v2));
  assert.equal(response.status,200,await response.clone().text());
  const saved=await response.json();
  assert.deepEqual(saved.authoritativeDecision.snapshot,expected);
  assert.deepEqual(rows.auction_evaluations[0].payload.authoritativeDecision,saved.authoritativeDecision);
  assert.equal(rows.auction_evaluations[0].payload.decisionAuthorityInput,undefined);
  assert.ok(rows.auction_evaluations[0].payload.authorityEvidence);
  assert.equal(rows.auction_evaluations[0].max_smart_bid,legacy.maxSmartBid,"rollback projection remains computed legacy");
  assert.equal(rows.auction_evaluations[0].status,"bid");
  const projection=projectAuthority(rows.auction_evaluations[0],saved.authoritativeDecision,true);
  assert.deepEqual(Object.fromEntries(Object.keys(authorityFields(expected)).map(k=>[k,(projection as Row)[k]])),authorityFields(expected));
  const reopened=await reopen({params:Promise.resolve({id:created.id})});
  assert.deepEqual(readAuthorityRecord(reopened.props.initialSavedPayload.authoritativeDecision),saved.authoritativeDecision);
  selectUser("b");
  assert.notEqual((await save(request(v2))).status,200);
  selectUser("a");
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="0";
  assert.equal((await save(request(v2))).status,409,"mixed deployment fails closed");
  assert.equal(projectAuthority(rows.auction_evaluations[0],saved.authoritativeDecision,false).decision,legacy.decision);
  assert.equal(projectAuthority(rows.auction_evaluations[0],null,true).decision_version,"legacy");
  assert.equal(projectAuthority(rows.auction_evaluations[0],{schema:"broken"},true).decision_version,"invalid");
  if(previousAuthority===undefined) delete process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY;
  else process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY=previousAuthority;

  const subject=evaluationUsageSubject(input);
  const complete=(companyId:string,key:string)=>recordUsageEvent({supabase,companyId,userId:"user-"+companyId,kind:"evaluation_completed",subjectKey:key,idempotencyKey:"completed:"+key});
  const allowance=(key:string,subjectKey:string)=>checkUsageAllowance({supabase,userId:"user-"+key,kind:"evaluation_completed",subjectKey});
  for(let i=0;i<4;i++) await complete("a","prior-"+i);
  assert.equal((await allowance("a",subject)).allowed,true);
  await complete("a",subject);
  await complete("a",subject);
  assert.equal(rows.company_usage_events.filter(row=>row.company_id==="a").length,5);
  assert.equal((await allowance("a",subject)).allowed,true);
  assert.equal((await allowance("a","new")).allowed,false);
  assert.equal((await allowance("b",subject)).allowed,true);
  await complete("b",subject);
  assert.equal(rows.company_usage_events.filter(row=>row.company_id==="b").length,1);
  for(let i=0;i<4;i++) await complete("b","prior-"+i);
  const gift=await allowance("b","last-gift");
  assert.equal(gift.allowed,true);
  assert.ok("consumesGiftedEvaluation" in gift && gift.consumesGiftedEvaluation);
  // Simulate the result of the DB redemption; not a test of its SQL atomicity.
  rows.company_entitlements[1].gifted_evaluations=0;
  await complete("b","last-gift");
  const repeat=await allowance("b","last-gift");
  assert.equal(repeat.allowed,true);
  assert.ok("consumesGiftedEvaluation" in repeat && repeat.consumesGiftedEvaluation===false);
  assert.equal((await allowance("b","fresh")).allowed,false);
  await assert.rejects(()=>allowance("unaffiliated","fresh"),/No active company membership/);
  console.log("Evaluator route save/status/reopen, authentication, tenant scope and trial/gift idempotency fixtures passed.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
