// Run against an ephemeral embedded PostgreSQL; no Supabase or Stripe credentials.
// Install @electric-sql/pglite@0.3.14 outside the repository and point the
// environment variable to its dist/index.js entry point.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const path=process.env.LOT_LOGIC_PGLITE_PATH;
if(!path) throw new Error("Set LOT_LOGIC_PGLITE_PATH to the pinned external PGlite entry point.");
const {PGlite}=await import(path);
const db=await PGlite.create();
const a="00000000-0000-4000-8000-000000000001",b="00000000-0000-4000-8000-000000000002";
const u="00000000-0000-4000-8000-000000000003",v="00000000-0000-4000-8000-000000000004";
try {
  const w="00000000-0000-4000-8000-000000000005";
  await db.exec(`create role authenticated; create role anon; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth to authenticated, anon, service_role;
    insert into auth.users values ('${u}'),('${v}'),('${w}');`);
  const migration=(file)=>readFileSync(new URL("../supabase/migrations/"+file,import.meta.url),"utf8");
  // Core PostgreSQL already provides gen_random_uuid. PGlite does not ship the
  // Supabase pgcrypto extension; the tenant schema/policies are otherwise real.
  await db.exec(migration("20260629_multi_tenant_foundation.sql").replace("create extension if not exists pgcrypto;",""));
  await db.exec(`insert into companies(id,name,slug,status) values ('${a}','A','fixture-a','active'),('${b}','B','fixture-b','active');
    insert into company_memberships(company_id,user_id,role,status) values ('${a}','${u}','company_admin','active'),('${b}','${v}','company_admin','active'),('${a}','${w}','user','active');`);
  // Install only the evaluator table and grants, not the out-of-scope inventory RPC.
  await db.exec(migration("20260822002000_local_evaluator_pipeline_inventory_chain.sql").split("create or replace function public.purchase_evaluation_and_add_to_inventory(")[0]);
  await db.exec(migration("20260822002100_authenticated_evaluator_pipeline_access.sql").split("-- The purchase function")[0]);
  const legacyId="00000000-0000-4000-8000-000000000006";
  await db.query("insert into auction_evaluations(id,company_id,vehicle_title,target_resale_used,payload) values ($1,$2,'Legacy priced',20000,$3)",[legacyId,a,JSON.stringify({evaluationUsageId:"legacy-fixture",compSummary:{includedCount:4}})]);
  await db.query("insert into auction_evaluations(company_id,vehicle_title,target_resale_used,payload) values ($1,'Legacy unpriced',0,$2)",[a,JSON.stringify({evaluationUsageId:"unpriced-fixture",compSummary:{includedCount:4}})]);
  for(const file of ["20260930000100_billing_foundation.sql","20261001000100_usage_metering.sql","20261008000100_gifted_evaluation_credits.sql"]){
    await db.exec(readFileSync(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  }
  // Simulate pre-cutover legacy artifacts; migration must preserve recovery.
  await db.query("select gift_company_evaluation_credits($1,1,null,null)",[a]);
  await db.query("select consume_company_evaluation_credit($1,$2)",[a,"old-orphan"]);
  await db.query("insert into company_usage_events(company_id,event_type,subject_key,idempotency_key) values ($1,'evaluation_completed','legacy-completion','evaluation_completed:legacy-completion')",[b]);
  await db.query("insert into auction_evaluations(company_id,vehicle_title) values ($1,'A car'),($2,'B car')",[a,b]);
  await db.exec(migration("20261230000100_lot_logic_completion_transaction.sql"));
  const fn="public.commit_lot_logic_evaluation_completion";
  assert.deepEqual((await db.query("select evaluation_id,company_id,subject_key from lot_logic_legacy_completion_exemptions")).rows,[{evaluation_id:legacyId,company_id:a,subject_key:"evaluation:legacy-fixture"}]);
  const get=async(sql,params=[]) => (await db.query(sql,params)).rows[0];
  const revision=async company=>(await get("select updated_at::text as rev from company_billing_accounts where company_id=$1",[company])).rev;
  const balance=async company=>Number((await get("select gifted_evaluations as n from company_entitlements where company_id=$1",[company])).n);
  const used=async company=>Number((await get("select count(*) as n from company_usage_events where company_id=$1 and event_type='evaluation_completed'",[company])).n);
  async function commit(company,user,subject,expected,gifts,{gift=false,recovery=false,deadline=null,rev,identity="a".repeat(64)}={}){
    return (await get(`select ${fn}($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as result`,[company,user,subject,expected,rev??await revision(company),gifts,deadline,gift,recovery,4,identity])).result;
  }
  assert.equal((await get("select has_function_privilege('authenticated',$1,'execute') as allowed",[`${fn}(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text)`])).allowed,false);
  assert.equal((await get("select has_function_privilege('anon',$1,'execute') as allowed",[`${fn}(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text)`])).allowed,false);
  assert.equal((await get("select has_function_privilege('service_role',$1,'execute') as allowed",[`${fn}(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text)`])).allowed,true);
  assert.equal(await commit(a,v,"cross-tenant",0,0),"forbidden");
  assert.equal(await commit(a,u,"trial-a",0,0),"recorded");
  assert.equal(await commit(a,u,"trial-a",0,0),"already_recorded");
  assert.equal(await commit(a,u,"trial-a",0,0,{identity:"b".repeat(64)}),"subject_changed");
  assert.equal(await used(a),1);
  assert.equal((await get("select metadata->>'vehicleIdentity' as identity from company_usage_events where company_id=$1 and subject_key='trial-a'",[a])).identity,"a".repeat(64));
  assert.equal(await commit(a,u,"stale-other-subject",0,0),"retry");
  assert.equal(await commit(a,u,"stale-revision",1,0,{rev:"2000-01-01T00:00:00Z"}),"retry");
  assert.equal(await commit(a,u,"expired-window",1,0,{deadline:"2000-01-01T00:00:00Z"}),"retry");
  assert.equal(await commit(a,u,"denied",1,0,{recovery:true}),"not_recoverable");
  assert.equal(await commit(b,v,"trial-a",1,0),"recorded");
  await db.query("select gift_company_evaluation_credits($1,1,null,null)",[a]);
  assert.equal(await commit(a,u,"final-gift",1,1,{gift:true}),"recorded");
  assert.equal(await balance(a),0);
  assert.equal(await commit(a,u,"final-gift",1,1,{gift:true}),"already_recorded");
  assert.equal(await commit(a,u,"other-gift",1,1,{gift:true}),"retry");
  assert.equal(await balance(a),0);
  assert.equal(await commit(a,u,"old-orphan",2,0,{recovery:true}),"recorded");
  assert.equal(await balance(a),0);
  assert.equal(await commit(a,u,"old-orphan",2,0,{recovery:true}),"already_recorded");
  // Force the downstream usage insert to fail after the gift debit. SQL must roll back both.
  await db.query("select gift_company_evaluation_credits($1,1,null,null)",[a]);
  await db.exec("alter table company_usage_events add constraint synthetic_failure check(subject_key <> 'fail-insert')");
  await assert.rejects(()=>commit(a,u,"fail-insert",3,1,{gift:true}),/synthetic_failure/);
  assert.equal(await balance(a),1);
  assert.equal(await used(a),3);
  assert.equal(Number((await get("select count(*) as n from company_evaluation_credit_ledger where company_id=$1 and subject_key='fail-insert'",[a])).n),0);
  await db.exec("alter table company_usage_events drop constraint synthetic_failure");
  assert.equal(await commit(a,u,"fail-insert",3,1,{gift:true}),"recorded");
  assert.equal(await balance(a),0);
  assert.equal(await used(a),4);
  assert.equal(await used(b),2);
  assert.equal(await commit(b,v,"legacy-completion",2,0,{identity:"b".repeat(64)}),"already_recorded");
  assert.equal(await commit(b,v,"legacy-completion",2,0,{identity:"a".repeat(64)}),"subject_changed");
  assert.equal(await used(b),2);
  await db.query("insert into billing_events(stripe_event_id,company_id,event_type) values ('a-event',$1,'fixture'),('b-event',$2,'fixture')",[a,b]);
  async function asUser(id,role,check){
    await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${id}',false);`);
    try{await check();}finally{await db.exec("reset role; reset request.jwt.claim.sub");}
  }
  const ids=async(table)=> (await db.query("select distinct company_id from "+table+" order by company_id")).rows.map(r=>r.company_id);
  await asUser(u,"service_role",async()=>{
    await assert.rejects(()=>db.query("insert into lot_logic_internal.completion_write_scope values(pg_current_xact_id(),pg_backend_pid(),$1,'forged')",[a]),/permission denied/);
    await assert.rejects(()=>db.query("select * from lot_logic_internal.completion_write_scope"),/permission denied/);
    await assert.rejects(()=>db.query("select consume_company_evaluation_credit($1,'old-debit')",[a]),/permission denied/);
    await assert.rejects(()=>db.query("insert into company_usage_events(company_id,event_type,subject_key) values($1,'evaluation_completed','old-direct')",[a]),/upgraded/);
    await assert.rejects(()=>db.query("insert into company_evaluation_credit_ledger(company_id,delta,reason,subject_key) values($1,-1,'evaluation_consumed','old-direct')",[a]),/upgraded/);
    await db.query("insert into company_usage_events(company_id,event_type,subject_key) values($1,'market_search','ordinary-search')",[a]);
    await assert.rejects(()=>db.query("insert into auction_evaluations(company_id,vehicle_title,payload) values($1,'old-write','{}')",[a]),/upgraded/);
    const canonical=JSON.stringify({authoritativeDecision:{schema:"lot-logic-authoritative-decision/v1"},authorityEvidence:{},authorityCompletion:{status:"historical"}});
    await db.query("update auction_evaluations set payload=$1 where id=$2",[canonical,legacyId]);
    await assert.rejects(()=>db.query("update auction_evaluations set payload='{}' where id=$1",[legacyId]),/upgraded/);
    await db.query("update auction_evaluations set status='watching' where id=$1",[legacyId]);
    await db.query("select gift_company_evaluation_credits($1,1,null,null)",[a]);
    assert.equal(await commit(a,u,"new-rpc-service-role",4,1,{gift:true}),"recorded");
    assert.equal(await commit(a,u,"new-rpc-service-role",4,1,{gift:true}),"already_recorded");
    await assert.rejects(()=>db.query("insert into company_usage_events(company_id,event_type,subject_key) values($1,'evaluation_completed','after-rpc')",[a]),/upgraded/);
  });
  assert.equal(await balance(a),0);
  assert.equal(await used(a),5);
  assert.equal(Number((await get("select count(*) as n from lot_logic_internal.completion_write_scope")).n),0);
  // Within one outer transaction a successful RPC must not authorize another write.
  await db.exec("begin; set local role service_role");
  try {
    assert.equal(await commit(a,u,"transaction-bound",5,0),"recorded");
    await assert.rejects(()=>db.query("insert into company_usage_events(company_id,event_type,subject_key) values($1,'evaluation_completed','transaction-bound')",[a]),/upgraded/);
  } finally { await db.exec("rollback"); }
  assert.equal(await used(a),5);
  assert.equal(Number((await get("select count(*) as n from lot_logic_internal.completion_write_scope")).n),0);
  await asUser(u,"authenticated",async()=>{
    for(const table of ["company_billing_accounts","company_entitlements","company_usage_events","billing_events","company_evaluation_credit_ledger","auction_evaluations"])assert.deepEqual(await ids(table),[a],table+" must enforce tenant RLS");
    await assert.rejects(()=>db.query("update company_entitlements set gifted_evaluations=100 where company_id=$1",[a]),/permission denied/);
    await assert.rejects(()=>db.query("insert into company_usage_events(company_id,event_type) values($1,'evaluation_completed')",[a]),/permission denied/);
    await assert.rejects(()=>db.query("insert into auction_evaluations(company_id,vehicle_title) values($1,'foreign')",[b]),/permission denied/);
    assert.equal((await db.query("update auction_evaluations set status='bid' where company_id=$1 returning id",[b])).rows.length,0);
    assert.ok((await db.query("update auction_evaluations set status='bid' where company_id=$1 returning id",[a])).rows.length>0);
    await assert.rejects(()=>db.query("update auction_evaluations set company_id=$1 where company_id=$2",[b,a]),/permission denied/);
    await assert.rejects(()=>db.query("update auction_evaluations set payload=$1 where company_id=$2",[JSON.stringify({authorityCompletion:{status:"historical"}}),a]),/permission denied/);
    await assert.rejects(()=>db.query("select * from lot_logic_legacy_completion_exemptions"),/permission denied/);
    await assert.rejects(()=>db.query("update lot_logic_legacy_completion_exemptions set subject_key='fake'"),/permission denied/);
  });
  await asUser(w,"authenticated",async()=>{
    for(const table of ["company_billing_accounts","company_entitlements","company_usage_events","auction_evaluations"])assert.deepEqual(await ids(table),[a]);
    assert.deepEqual(await ids("billing_events"),[]);
    assert.deepEqual(await ids("company_evaluation_credit_ledger"),[]);
  });
  await asUser(v,"authenticated",async()=>{assert.deepEqual(await ids("auction_evaluations"),[b]);assert.deepEqual(await ids("company_usage_events"),[b]);});
  await asUser("","anon",async()=>{await assert.rejects(()=>db.query("select * from company_billing_accounts"),/permission denied/);});
  console.log("Embedded PostgreSQL: actual tenant/billing/evaluator RLS, privilege, stale-preflight, duplicate, gift recovery and transaction rollback passed. Server-owned payload, frozen legacy exemptions, stale-deploy write fence and service-role RPC scope passed.");

} finally {await db.close();}
