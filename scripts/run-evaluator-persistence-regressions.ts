/** Actual route and allowance code against synthetic in-memory PostgREST fixtures.
 * This does not simulate RLS, provider calls, SQL transactions or concurrent writes.
 */
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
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
};
let sequence = 0;
class Query {
  private filters: ((row: Row) => boolean)[] = [];
  private updateRow?: Row;
  private insertRow?: Row;
  private max = Infinity;
  private countOnly=false;
  constructor(private table: string) { assert.ok(rows[table], "Unexpected table " + table); }
  select(_fields: string,options?:{count?:string;head?:boolean}) { this.countOnly=options?.count==="exact"&&options.head===true; return this; }
  in(key:string,values:unknown[]) {this.filters.push(row=>values.includes(row[key]));return this;}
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
  if(events.some(e=>e.subject_key===subject)) return {data:"already_recorded",error:null};
  if(retryOnce){retryOnce=false;return {data:"retry",error:null};}
  const gift=rows.company_entitlements.find(e=>e.company_id===company)!;
  const recover=rows.company_evaluation_credit_ledger.some(e=>e.company_id===company&&e.subject_key===subject&&e.delta<0);
  if(!recover){
    if(p.p_recovery_only) return {data:"not_recoverable",error:null};
    if(events.length!==p.p_expected_used||gift.gifted_evaluations!==p.p_expected_gift_balance) return {data:"retry",error:null};
    if(p.p_use_gift){gift.gifted_evaluations--;rows.company_evaluation_credit_ledger.push({company_id:company,subject_key:subject,delta:-1});}
  }
  rows.company_usage_events.push({company_id:company,subject_key:subject,event_type:"evaluation_completed",units:1,idempotency_key:"evaluation_completed:"+subject,created_at:new Date().toISOString()});
  return {data:"recorded",error:null};
}} as unknown as SupabaseClient;
let user: {id:string;email:string}|null = {id:"user-a",email:"a@example.invalid"};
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
stub("../lib/billing/stripe",{getBillingSiteUrl:realStripe.getBillingSiteUrl,
  stripePost:async(path:string,params:URLSearchParams)=>{stripeCalls.push({path,params:new URLSearchParams(params)});return path==="/customers"?{id:"cus_fixture_a"}:{url:"https://fixture.invalid/stripe-session"};},
  stripeGet:async(path:string)=>path.startsWith("/subscriptions/")?{schedule:"sub_sched_fixture"}:{status:"active",phases:[{start_date:Math.floor(Date.now()/1000)+86400,items:[{price:"price_fixture_starter"}]}]}
});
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
  process.env.NEXT_PUBLIC_LL_ENGINE_AUTHORITY="1";
  const historicalBody={...refined,id:historicalId,evaluationUsageId:"historical-fixture"};
  const historicalComplete=await completeRoute(request(historicalBody));
  assert.equal(historicalComplete.status,200,await historicalComplete.clone().text());
  assert.equal((await historicalComplete.json()).status,"historical");
  assert.equal((await save(request(historicalBody))).status,200);
  assert.equal(rows.company_usage_events.length,historicalCount);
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
  console.log("Evaluator route, completion/refinement, retry, tenant scope, trial/gift idempotency, checkout and billing portal fixtures passed.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
