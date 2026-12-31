/** Actual route and allowance code against synthetic in-memory PostgREST fixtures.
 * This does not simulate RLS, provider calls, SQL transactions or concurrent writes.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkUsageAllowance, evaluationUsageSubject, recordUsageEvent, getUsageSummary } from "../lib/billing/usage";
import { acquisitionReview } from "../lib/decision-engine/acquisition-review";
import { authorityCompletionEvidence, authorityFields, projectAuthority, readAuthorityRecord } from "../lib/decision-engine/authority";
import { calculateValuation } from "../lib/valuation";
import { defaultAssumptions } from "../lib/assumptions";
import type { EngineInput } from "../lib/decision-engine/v2";
import { safeAuthDestination } from "../lib/supabase/safe-auth-destination";
import { readDraftContinuation } from "../lib/evaluation-draft";

type Row = Record<string, any>;
const rows: Record<string, Row[]> = {
  company_memberships: ["a", "b"].map(key => ({
    user_id: "user-" + key, status: "active", company_id: key, role: "company_admin",
    company: {id: key, slug: "fixture-" + key, name: key, status: "active"},
  })),
  auction_evaluations: [],
  company_billing_accounts: ["a", "b"].map(key => ({
    company_id: key, status: "trialing", trial_ends_at: new Date(Date.now()+86400000).toISOString(),
  })),
  company_entitlements: [{company_id: "a", gifted_evaluations: 0}, {company_id: "b", gifted_evaluations: 1}],
  company_usage_events: [],
  company_evaluation_credit_ledger: [],
  billing_events: [],
  companies: [],
  company_assumptions: [],
  company_api_settings: [],
  lot_logic_legacy_completion_exemptions: [],
};
let sequence = 0;
class Query {
  private filters: ((row: Row) => boolean)[] = [];
  private updateRow?: Row;
  private insertRow?: Row;
  private max = Infinity;
  private deleteRows = false;
  private upsertOptions?: {onConflict:string;ignoreDuplicates?:boolean};
  private ordered?: {key:string;ascending:boolean};
  private countOnly=false;
  constructor(private table: string) { assert.ok(rows[table], "Unexpected table " + table); }
  select(_fields: string,options?:{count?:string;head?:boolean}) { this.countOnly=options?.count==="exact"&&options.head===true; return this; }
  in(key:string,values:unknown[]) {this.filters.push(row=>values.includes(row[key]));return this;}
  eq(key: string, value: unknown) { this.filters.push(row=>row[key]===value); return this; }
  gte(key: string, value: string) { this.filters.push(row=>row[key]>=value); return this; }
  lt(key: string, value: string) { this.filters.push(row=>row[key]<value); return this; }
  order(key: string, options: {ascending?:boolean}) { this.ordered={key,ascending:options.ascending!==false};return this; }
  is(key:string,value:unknown) {this.filters.push(row=>(row[key]??null)===value);return this;}
  limit(value: number) { this.max=value; return this; }
  update(row: Row) { this.updateRow=row; return this; }
  insert(row: Row) { this.insertRow=row; return this; }
  upsert(row: Row, options:{onConflict:string;ignoreDuplicates?:boolean}) { this.insertRow=row;this.upsertOptions=options;return this;}
  delete(){this.deleteRows=true;return this;}

  private run() {
    if (this.insertRow) {
      const row = this.insertRow;
      if(this.upsertOptions){
        const keys=this.upsertOptions.onConflict.split(",");
        const existing=rows[this.table].find(r=>keys.every(k=>r[k]===row[k]));
        if(existing){
          if(!this.upsertOptions.ignoreDuplicates) Object.assign(existing,row);
          return {data:[existing],error:null};
        }
      }
      if (this.table==="company_usage_events" && row.idempotency_key && rows[this.table].some(r=>r.company_id===row.company_id && r.idempotency_key===row.idempotency_key))
        return {data:null, error:{code:"23505",message:"duplicate usage key"}};
      const newRow:Row = {...row, id:"00000000-0000-4000-8000-"+String(++sequence).padStart(12,"0"), created_at:new Date().toISOString(), updated_at:new Date().toISOString()};
      if(this.table==="company_memberships") newRow.company=rows.companies.find(c=>c.id===row.company_id);
      rows[this.table].push(newRow);
      return {data:[newRow],error:null};
    }
    let selected=rows[this.table].filter(row=>this.filters.every(f=>f(row)));
    if(this.ordered){const {key,ascending}=this.ordered;selected.sort((a,b)=>String(a[key]??"").localeCompare(String(b[key]??""))*(ascending?1:-1));}
    selected=selected.slice(0,this.max);
    if(this.deleteRows)rows[this.table]=rows[this.table].filter(r=>!selected.includes(r));
    if(this.countOnly) return {data:null,error:null,count:selected.length};
    if(this.updateRow) for(const row of selected) Object.assign(row, this.updateRow);
    return {data:selected,error:null};
  }
  then(resolve: (value: unknown)=>unknown, reject?: (reason: unknown)=>unknown) { return Promise.resolve().then(()=>this.run()).then(resolve,reject); }
  async single() { const result=this.run(); return result.error ? result : result.data?.length===1 ? {data:result.data[0],error:null} : {data:null,error:{code:"PGRST116",message:"Expected one row"}}; }
  async maybeSingle() { const result=this.run(); return result.error ? result : {data:result.data?.[0]??null,error:null}; }
}
// RPC behavior is separately tested in actual embedded PostgreSQL; this fixture
// covers the TS caller, status handling, retry and endpoint integration.
let retryOnce=false;
const supabase = {from: (table:string)=>new Query(table),rpc:async(name:string,p:Row)=>{
  assert.equal(name,"commit_lot_logic_evaluation_completion");
  const company=p.p_company_id,subject=p.p_subject_key;
  const events=rows.company_usage_events.filter(e=>e.company_id===company&&e.event_type==="evaluation_completed");
  const existing=events.find(e=>e.subject_key===subject);
  if(existing){
    if(existing.metadata?.vehicleIdentity&&existing.metadata.vehicleIdentity!==p.p_vehicle_identity) return {data:"subject_changed",error:null};
    existing.metadata={...existing.metadata,vehicleIdentity:p.p_vehicle_identity};
    return {data:"already_recorded",error:null};
  }
  if(retryOnce){retryOnce=false;return {data:"retry",error:null};}
  const gift=rows.company_entitlements.find(e=>e.company_id===company)!;
  const recover=rows.company_evaluation_credit_ledger.some(e=>e.company_id===company&&e.subject_key===subject&&e.delta<0);
  if(!recover){
    if(p.p_recovery_only) return {data:"not_recoverable",error:null};
    if(events.length!==p.p_expected_used||gift.gifted_evaluations!==p.p_expected_gift_balance) return {data:"retry",error:null};
    if(p.p_use_gift){gift.gifted_evaluations--;rows.company_evaluation_credit_ledger.push({company_id:company,subject_key:subject,delta:-1});}
  }
  rows.company_usage_events.push({company_id:company,subject_key:subject,event_type:"evaluation_completed",units:1,idempotency_key:"evaluation_completed:"+subject,metadata:{vehicleIdentity:p.p_vehicle_identity},created_at:new Date().toISOString()});
  return {data:"recorded",error:null};
}} as unknown as SupabaseClient;
let user: {id:string;email:string;user_metadata?:Row}|null = {id:"user-a",email:"a@example.invalid"};
// Replace only external boundaries. Route and company/billing rules are real.
function stub(path:string,exports:Record<string, unknown>) {
  const id=require.resolve(path);
  require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;
}
stub("../lib/supabase/server",{createSupabaseAdminClient:()=>supabase});
stub("../lib/supabase/server-auth",{getCurrentUser:async()=>user,createSupabaseServerAuthClient:async()=>supabase});
stub("../lib/observability/telemetry",{createTraceId:()=>"fixture-trace",recordSystemEvent:async()=>{}});
stub("../lib/lot-logic-intelligence",{recordPrediction:async()=>{}});
stub("../components/evaluation/evaluation-workspace",{EvaluationWorkspace:()=>null});
const stripeCalls:{path:string;params:URLSearchParams}[]=[];
const realStripe=require("../lib/billing/stripe") as typeof import("../lib/billing/stripe");
stub("../lib/billing/stripe",{...realStripe,
  stripePost:async(path:string,params:URLSearchParams)=>{stripeCalls.push({path,params:new URLSearchParams(params)});return path==="/customers"?{id:params.get("metadata[company_id]")==="a"?"cus_fixture_a":"cus_fixture_new"}:{url:"https://fixture.invalid/stripe-session"};},
  stripeGet:async(path:string)=>path.startsWith("/subscriptions/")?{schedule:"sub_sched_fixture"}:{status:"active",phases:[{start_date:Math.floor(Date.now()/1000)+86400,items:[{price:"price_fixture_starter"}]}]}
});
const {POST:provision}=require("../app/api/onboarding/provision/route") as typeof import("../app/api/onboarding/provision/route");
const {POST:webhook}=require("../app/api/billing/webhook/route") as typeof import("../app/api/billing/webhook/route");
const {POST:checkout}=require("../app/api/billing/checkout/route") as typeof import("../app/api/billing/checkout/route");
const {POST:portal}=require("../app/api/billing/portal/route") as typeof import("../app/api/billing/portal/route");
const {GET:billingStatus}=require("../app/api/billing/status/route") as typeof import("../app/api/billing/status/route");
const {POST:save}=require("../app/api/evaluations/save/route") as typeof import("../app/api/evaluations/save/route");
const {POST:completeRoute}=require("../app/api/usage/evaluation-complete/route") as typeof import("../app/api/usage/evaluation-complete/route");
const {PATCH:status}=require("../app/api/evaluations/status/route") as typeof import("../app/api/evaluations/status/route");
const {default:reopen}=require("../app/deals/[id]/page") as typeof import("../app/deals/[id]/page");
const request=(body:Row)=>new Request("http://fixture.invalid/api",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
const selectUser=(key:string)=>{user={id:"user-"+key,email:key+"@example.invalid"};};
async function main() {
  for(const unsafe of ["javascript:alert(1)","//external.invalid","/\\external.invalid","/%2fexternal.invalid","/%5cexternal.invalid","/a\n","https://external.invalid",null])assert.equal(safeAuthDestination(unsafe),"/");
  assert.equal(safeAuthDestination("/evaluate?trial=started"),"/evaluate?trial=started");
  assert.equal(safeAuthDestination("/settings?tab=billing"),"/settings?tab=billing");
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
  // A previously unpriced saved evaluation becomes priced while on Verdict.
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="1"; selectUser("a");
  const peers=Array.from({length:5},(_,i)=>({id:"fixture-"+i,year:2019,model:"Tacoma",trim:"SR",mileage:50000+i*100,askingPrice:23000+i*100,qualityScore:95,distance:10,included:true,source:"MarketCheck/API",equivalenceTier:"direct" as const,marketCheckDetails:{fuelType:"Gasoline",drivetrain:"RWD"}}));
  const marketWithFuel={...market,fuel:"Gasoline",drive:"RWD"};
  const pricedDecision={...decision,market:{count:5,confidence:"Medium" as const,manualOverride:false}};
  const priced=acquisitionReview({...marketWithFuel,comps:peers,assumptions:defaultAssumptions},{...pricedDecision,valuation},legacy,null);
  assert.ok(authorityCompletionEvidence(priced).hasUsableValuation);
  const priorUnpriced={...v2,id:null,evaluationUsageId:"refinement-fixture"};
  const unpricedResponse=await save(request(priorUnpriced));assert.equal(unpricedResponse.status,200,await unpricedResponse.clone().text());
  const unpricedId=(await unpricedResponse.json()).id;
  const refined={...priorUnpriced,id:unpricedId,finalTargetOverride:null,comps:peers,decisionAuthorityInput:{market:marketWithFuel,decision:pricedDecision,timing:{},expected:priced.snapshot}};
  const forged={...refined,decisionAuthorityInput:{...refined.decisionAuthorityInput,expected:{...priced.snapshot,profit:999999}}};
  assert.equal((await completeRoute(request(forged))).status,422);
  assert.equal((await completeRoute(request(refined))).status,402,"exhausted trial must not unlock new priced result");
  assert.equal((await save(request(refined))).status,402,"direct save must not bypass billing");
  assert.equal(rows.auction_evaluations.find(r=>r.id===unpricedId)!.payload.authorityCompletion.status,"unpriced");
  rows.company_entitlements[0].gifted_evaluations=1;retryOnce=true;
  const confirmed=await completeRoute(request(refined));assert.equal(confirmed.status,200,await confirmed.clone().text());
  assert.equal((await confirmed.json()).status,"recorded");
  assert.equal(rows.company_entitlements[0].gifted_evaluations,0);
  assert.equal((await save(request(refined))).status,200);
  assert.equal((await completeRoute(request(refined))).status,200);
  assert.equal(rows.company_usage_events.filter(r=>r.company_id==="a"&&r.subject_key==="evaluation:refinement-fixture").length,1);
  assert.equal((await save(request({...refined,evaluationUsageId:"changed-subject"}))).status,409);
  // A newly supplied session ID must not reuse a completed credit for another VIN.
  const alternateVehicle={...refined,id:null,vin:"1ABCDEFGHJKLMNPR2",decodedVehicle:{...refined.decodedVehicle,vin:"1ABCDEFGHJKLMNPR2"}};
  assert.equal((await completeRoute(request(alternateVehicle))).status,409,"different vehicle must not reuse a completed session");
  assert.equal((await completeRoute(request({...refined,decodedVehicle:{...refined.decodedVehicle,model:"Camry"}}))).status,422,"market subject must agree with declared vehicle");
  assert.equal((await completeRoute(request({...refined,decodedVehicle:{...refined.decodedVehicle,make:"TOYOTA"}}))).status,200,"case-only correction is not a different vehicle");
  assert.equal((await save(request(alternateVehicle))).status,409,"direct save must enforce the same vehicle binding");
  assert.equal((await completeRoute(request({...alternateVehicle,id:unpricedId}))).status,409,"saved vehicle cannot be replaced while preserving its receipt");
  selectUser("b");assert.equal((await completeRoute(request(refined))).status,404);
  selectUser("a");
  const orphan={...refined,id:null,evaluationUsageId:"orphan-fixture"};
  rows.company_evaluation_credit_ledger.push({company_id:"a",subject_key:"evaluation:orphan-fixture",delta:-1});
  assert.equal((await completeRoute(request(orphan))).status,200,"legacy orphan recovery works even with zero balance");
  assert.equal(rows.company_entitlements[0].gifted_evaluations,0);
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="0";
  assert.equal((await completeRoute(request(refined))).status,409);
  const historicalResponse=await save(request({...refined,id:null,evaluationUsageId:"historical-fixture",decisionAuthorityInput:undefined,compSummary:{includedCount:5},valuationInput:{...refined.valuationInput,targetResaleUsed:23000}}));
  assert.equal(historicalResponse.status,200,await historicalResponse.clone().text());
  const historicalId=(await historicalResponse.json()).id;
  const historicalCount=rows.company_usage_events.length;
  // Represent the migration's one-time protected legacy backfill.
  rows.lot_logic_legacy_completion_exemptions.push({evaluation_id:historicalId,company_id:"a",subject_key:"evaluation:historical-fixture"});
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="1";
  const historicalBody={...refined,id:historicalId,evaluationUsageId:"historical-fixture"};
  const historicalComplete=await completeRoute(request(historicalBody));
  assert.equal(historicalComplete.status,200,await historicalComplete.clone().text());
  assert.equal((await historicalComplete.json()).status,"historical");
  assert.equal((await save(request(historicalBody))).status,200);
  assert.equal(rows.company_usage_events.length,historicalCount);
  // A legacy-priced row created after the frozen backfill cannot be exempted
  // by editing its client payload or the legacy valuation fields.
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="0";
  const pretendLegacy=await save(request({...refined,id:null,evaluationUsageId:"fake-historical",decisionAuthorityInput:undefined,compSummary:{includedCount:5}}));
  assert.equal(pretendLegacy.status,200);
  const fakeId=(await pretendLegacy.json()).id;
  rows.auction_evaluations.find(r=>r.id===fakeId)!.payload.authorityCompletion={status:"historical",subjectKey:"evaluation:fake-historical"};
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="1";
  assert.equal((await completeRoute(request({...refined,id:fakeId,evaluationUsageId:"fake-historical"}))).status,402);
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="0";
  // Actual checkout/portal/status handlers with the Stripe network boundary stubbed.
  process.env.STRIPE_SECRET_KEY="sk_test_fixture";
  process.env.STRIPE_STARTER_PRICE_ID="price_fixture_starter";
  process.env.STRIPE_DEALER_PRICE_ID="price_fixture_dealer";
  process.env.STRIPE_DEALER_PRO_PRICE_ID="price_fixture_pro";
  const checkoutRequest=(body:Row)=>new NextRequest("https://preview.fixture.invalid/api/billing/checkout",{method:"POST",body:JSON.stringify(body),headers:{"Content-Type":"application/json"}});
  user=null;assert.equal((await checkout(checkoutRequest({planKey:"dealer"}))).status,401);
  selectUser("a"); rows.company_memberships[0].role="user";
  assert.equal((await checkout(checkoutRequest({planKey:"dealer"}))).status,403);
  assert.equal((await portal(checkoutRequest({}))).status,403);
  rows.company_memberships[0].role="company_admin";
  assert.equal((await checkout(checkoutRequest({planKey:"not-a-plan"}))).status,400);
  assert.equal(stripeCalls.length,0);
  const checkoutResult=await checkout(checkoutRequest({planKey:"dealer_pro",returnTo:"/evaluate"}));
  assert.equal(checkoutResult.status,200);
  assert.equal(stripeCalls.length,2);
  assert.equal(stripeCalls[0].params.get("metadata[company_id]"),"a");
  assert.equal(stripeCalls[1].params.get("line_items[0][price]"),"price_fixture_pro");
  assert.equal(stripeCalls[1].params.get("success_url"),"https://preview.fixture.invalid/?checkout=success");
  assert.equal(stripeCalls[1].params.get("cancel_url"),"https://preview.fixture.invalid/?checkout=canceled");
  assert.equal(rows.company_billing_accounts[1].stripe_customer_id,undefined);
  Object.assign(rows.company_billing_accounts[0],{status:"unpaid",stripe_subscription_id:"sub_fixture",plan_key:"dealer"});
  assert.equal((await checkout(checkoutRequest({planKey:"starter"}))).status,409);
  rows.company_billing_accounts[0].status="paused";
  assert.equal((await checkout(checkoutRequest({planKey:"starter"}))).status,409);
  assert.equal(stripeCalls.length,2);
  assert.equal((await portal(checkoutRequest({}))).status,200);
  assert.equal(stripeCalls[2].params.get("customer"),"cus_fixture_a");
  assert.equal(stripeCalls[2].params.get("return_url"),"https://preview.fixture.invalid/settings?tab=billing");
  Object.assign(rows.company_billing_accounts[0],{status:"active",current_period_start:new Date(Date.now()-86400000).toISOString(),current_period_end:new Date(Date.now()+86400000).toISOString()});
  const billing=await billingStatus();assert.equal(billing.status,200);
  const details=await billing.json();assert.equal(details.pendingPlanChange.planKey,"starter");
  assert.equal(details.company.id,"a");
  assert.equal(details.configuredPlans.dealer_pro,true);
  selectUser("b");const otherBilling=await billingStatus();assert.equal(otherBilling.status,200);assert.equal((await otherBilling.json()).company.id,"b");
  // Public signup -> trial -> failed checkout -> active paid plan -> upgrade
  // -> payment failure/recovery -> cancellation. Signature verification is real.
  process.env.STRIPE_WEBHOOK_SECRET="whsec_local_fixture_only";
  user=null;assert.equal((await provision(request({}))).status,401);
  user={id:"new-dealer",email:"new@example.invalid",user_metadata:{company_name:"Fixture Auto",signup_source:"public_try_lot_logic",dealership_zip:"00000"}};
  assert.equal((await provision(request({}))).status,400);
  assert.equal(rows.companies.length,0);
  user.user_metadata!.dealership_zip="29464";
  const provisioned=await provision(request({}));
  assert.equal(provisioned.status,200,await provisioned.clone().text());
  const {company:newCompany,mode}=await provisioned.json();
  assert.equal(mode,"created");
  const newId=newCompany.id;
  const bRow=()=>rows.company_billing_accounts.find(r=>r.company_id===newId)!;
  const eRow=()=>rows.company_entitlements.find(r=>r.company_id===newId)!;
  const settings=()=>rows.company_api_settings.find(r=>r.company_id===newId)!;
  const profile=()=>rows.company_assumptions.find(r=>r.company_id===newId)!.assumptions;
  assert.equal(bRow().status,"trialing");
  assert.equal((await getUsageSummary(supabase,user.id)).effectiveEvaluationsRemaining,5);
  assert.equal(profile().dealershipProfile.zip,"29464");
  assert.equal(profile().regionalMarkets[0].zip,"29464");
  assert.equal(eRow().inventory_enabled,false);
  const trialExpiry=bRow().trial_ends_at;
  settings().max_api_calls_per_search=1;settings().live_lookup_enabled=false;
  user.user_metadata!.dealership_zip="10001";
  assert.equal((await provision(request({zip:"10001"}))).status,200);
  assert.equal(profile().dealershipProfile.zip,"29464");
  assert.equal(settings().max_api_calls_per_search,1);
  assert.equal(settings().live_lookup_enabled,false);
  assert.equal(bRow().trial_ends_at,trialExpiry);
  assert.equal(rows.companies.length,1);
  // Simulate retry after a partial setup: restore only the missing default.
  const settingsRow=settings();rows.company_api_settings=rows.company_api_settings.filter(r=>r!==settingsRow);
  assert.equal((await provision(request({}))).status,200);
  assert.equal(settings().max_api_calls_per_search,3);
  const owner=user;
  user={id:"new-member",email:"member@example.invalid",user_metadata:{}};
  rows.company_memberships.push({company_id:newId,user_id:user.id,role:"user",status:"active",company:rows.companies[0]});
  const beforeMember=JSON.stringify([bRow(),eRow(),settings(),profile()]);
  assert.equal((await provision(request({zip:"10001"}))).status,200);
  assert.equal(JSON.stringify([bRow(),eRow(),settings(),profile()]),beforeMember);
  user=owner;
  // Existing linked user cannot attach a public signup to an unrelated company.
  user={id:"new-member",email:"member@example.invalid",user_metadata:{company_name:"Different Auto",signup_source:"public_try_lot_logic",dealership_zip:"10001"}};
  assert.equal((await provision(request({}))).status,409); user=owner;
  assert.equal((await checkout(checkoutRequest({planKey:"dealer"}))).status,200);
  assert.equal(bRow().stripe_customer_id,"cus_fixture_new");
  const customer=bRow().stripe_customer_id, sub="sub_lifecycle";
  const start=Math.floor(Date.now()/1000)-60,end=start+30*86400;
  // Anchor the synthetic company creation and two trial completions before the paid period.
  rows.companies[0].created_at=new Date((start-86400)*1000).toISOString();
  for(let n=0;n<2;n++)rows.company_usage_events.push({company_id:newId,event_type:"evaluation_completed",units:1,created_at:new Date((start-30+n)*1000).toISOString()});
  let eventNo=0;
  async function send(type:string,object:Row,{id="fixture-event-"+(++eventNo),live=false,badSignature=false}={}){
    const payload=JSON.stringify({id,type,livemode:live,data:{object}});
    const timestamp=Math.floor(Date.now()/1000);
    const hmac=createHmac("sha256",process.env.STRIPE_WEBHOOK_SECRET!).update(timestamp+"."+payload).digest("hex");
    return webhook(new NextRequest("https://preview.fixture.invalid/api/billing/webhook",{method:"POST",body:payload,headers:{"stripe-signature":"t="+timestamp+",v1="+(badSignature?"0".repeat(64):hmac)}}));
  }
  const subscription=(state:string,price="price_fixture_dealer",override:Row={})=>({id:sub,customer,status:state,metadata:{company_id:newId,plan_key:"starter"},items:{data:[{price:{id:price}}]},current_period_start:start,current_period_end:end,...override});
  assert.equal((await send("customer.subscription.created",subscription("active"),{badSignature:true})).status,400);
  assert.equal((await send("customer.subscription.created",subscription("active"),{live:true})).status,400);
  assert.equal((await send("customer.subscription.created",subscription("incomplete"))).status,200);
  assert.equal((await send("invoice.payment_failed",{id:"in_failed",customer,subscription:sub})).status,200);
  assert.equal(bRow().status,"trialing");assert.equal((await getUsageSummary(supabase,user.id)).effectiveEvaluationsRemaining,3);
  assert.equal((await send("checkout.session.completed",{id:"cs_fixture",customer,subscription:sub,metadata:{company_id:newId}})).status,200);
  const active=await send("customer.subscription.updated",subscription("active"),{id:"first-paid"});
  assert.equal(active.status,200,await active.clone().text());
  assert.equal(bRow().status,"active");assert.equal(eRow().evaluations_per_month,75);
  assert.equal(bRow().trial_rollover_evaluations,3);
  assert.equal((await getUsageSummary(supabase,user.id)).effectiveEvaluationsRemaining,78);
  assert.equal((await (await send("customer.subscription.updated",subscription("active"),{id:"first-paid"})).json()).duplicate,true);
  assert.equal((await send("customer.subscription.updated",subscription("active","price_fixture_pro"))).status,200);
  assert.equal(eRow().evaluations_per_month,200);assert.equal(eRow().seats_limit,5);
  // This call used to overwrite Dealer Pro with Starter and reset API settings.
  settings().live_lookup_enabled=false; settings().max_api_calls_per_search=1;
  eRow().gifted_evaluations=2;
  assert.equal((await provision(request({zip:"10001"}))).status,200);
  assert.equal(eRow().evaluations_per_month,200);assert.equal(eRow().gifted_evaluations,2);
  assert.equal(settings().max_api_calls_per_search,1);assert.equal(profile().dealershipProfile.zip,"29464");
  assert.equal((await send("invoice.payment_failed",{id:"in_old",customer,subscription:"sub_old"})).status,200);
  assert.equal(bRow().status,"active");
  assert.equal((await send("invoice.payment_failed",{id:"in_current",customer,subscription:sub})).status,200);
  assert.equal(bRow().status,"past_due");
  assert.equal((await send("invoice.paid",{id:"in_current",customer,subscription:sub})).status,200);
  assert.equal(bRow().status,"active");
  assert.equal((await send("customer.subscription.updated",subscription("active","price_fixture_starter",{current_period_start:start-100,current_period_end:end-100}))).status,200);
  assert.equal(eRow().evaluations_per_month,200);
  const canceled=await send("customer.subscription.deleted",subscription("canceled","price_fixture_pro",{ended_at:Math.floor(Date.now()/1000)}));
  assert.equal(canceled.status,200,await canceled.clone().text());
  assert.equal(bRow().status,"canceled");assert.equal(bRow().post_cancel_evaluations,200);
  assert.equal((await send("customer.subscription.updated",subscription("active","price_fixture_pro"))).status,200);
  assert.equal(bRow().status,"canceled");
  assert.equal(rows.company_billing_accounts[1].stripe_customer_id,undefined);
  console.log("Evaluator, provisioning retry and profile/plan preservation, signed webhook trial-to-paid/upgrade/payment/cancel lifecycle, tenant, credit, checkout and portal fixtures passed.");

}
main().catch(error=>{console.error(error);process.exitCode=1;});
