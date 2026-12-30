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
  await db.exec(`create role authenticated; create role anon; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    create table public.companies(id uuid primary key,status text not null);
    create table public.company_memberships(company_id uuid references public.companies(id),user_id uuid references auth.users(id),status text not null);
    create function public.is_company_member(uuid) returns boolean language sql as $$select false$$;
    create function public.is_company_admin(uuid) returns boolean language sql as $$select false$$;
    insert into auth.users values ('${u}'),('${v}');
    insert into companies values ('${a}','active'),('${b}','active');
    insert into company_memberships values ('${a}','${u}','active'),('${b}','${v}','active');`);
  for(const file of ["20260930000100_billing_foundation.sql","20261001000100_usage_metering.sql","20261008000100_gifted_evaluation_credits.sql","20261230000100_lot_logic_completion_transaction.sql"]){
    await db.exec(readFileSync(new URL("../supabase/migrations/"+file,import.meta.url),"utf8"));
  }
  const fn="public.commit_lot_logic_evaluation_completion";
  const get=async(sql,params=[]) => (await db.query(sql,params)).rows[0];
  const revision=async company=>(await get("select updated_at::text as rev from company_billing_accounts where company_id=$1",[company])).rev;
  const balance=async company=>Number((await get("select gifted_evaluations as n from company_entitlements where company_id=$1",[company])).n);
  const used=async company=>Number((await get("select count(*) as n from company_usage_events where company_id=$1 and event_type='evaluation_completed'",[company])).n);
  async function commit(company,user,subject,expected,gifts,{gift=false,recovery=false,deadline=null,rev}={}){
    return (await get(`select ${fn}($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as result`,[company,user,subject,expected,rev??await revision(company),gifts,deadline,gift,recovery,4])).result;
  }
  assert.equal((await get("select has_function_privilege('authenticated',$1,'execute') as allowed",[`${fn}(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer)`])).allowed,false);
  assert.equal((await get("select has_function_privilege('anon',$1,'execute') as allowed",[`${fn}(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer)`])).allowed,false);
  assert.equal((await get("select has_function_privilege('service_role',$1,'execute') as allowed",[`${fn}(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer)`])).allowed,true);
  assert.equal(await commit(a,v,"cross-tenant",0,0),"forbidden");
  assert.equal(await commit(a,u,"trial-a",0,0),"recorded");
  assert.equal(await commit(a,u,"trial-a",0,0),"already_recorded");
  assert.equal(await commit(a,u,"stale-other-subject",0,0),"retry");
  assert.equal(await commit(a,u,"stale-revision",1,0,{rev:"2000-01-01T00:00:00Z"}),"retry");
  assert.equal(await commit(a,u,"expired-window",1,0,{deadline:"2000-01-01T00:00:00Z"}),"retry");
  assert.equal(await commit(a,u,"denied",1,0,{recovery:true}),"not_recoverable");
  assert.equal(await commit(b,v,"trial-a",0,0),"recorded");
  await db.query("select gift_company_evaluation_credits($1,1,null,null)",[a]);
  assert.equal(await commit(a,u,"final-gift",1,1,{gift:true}),"recorded");
  assert.equal(await balance(a),0);
  assert.equal(await commit(a,u,"final-gift",1,1,{gift:true}),"already_recorded");
  assert.equal(await commit(a,u,"other-gift",1,1,{gift:true}),"retry");
  await db.query("select gift_company_evaluation_credits($1,1,null,null)",[a]);
  await db.query("select consume_company_evaluation_credit($1,$2)",[a,"old-orphan"]);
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
  assert.equal(await used(b),1);
  console.log("Embedded PostgreSQL: privilege, tenant, stale-preflight, duplicate, gift recovery, transaction rollback and retry assertions passed.");
} finally {await db.close();}
