-- Lot Logic 2.0 only: one transaction for a verified completion and any gift debit.
-- Private, transaction-scoped authorization for the legacy-writer fence.
-- Managed Supabase rejects the custom function SET parameter used in the
-- first candidate. A marker cannot be forged by the service-role caller;
-- its scope is both the database transaction and the precise company/subject.
create schema lot_logic_internal;
revoke all on schema lot_logic_internal from public, anon, authenticated, service_role;
create table lot_logic_internal.completion_write_scope (
  transaction_id xid8 not null,
  backend_pid integer not null,
  company_id uuid not null,
  subject_key text not null,
  primary key(transaction_id, backend_pid, company_id, subject_key)
);
alter table lot_logic_internal.completion_write_scope enable row level security;
revoke all on lot_logic_internal.completion_write_scope from public, anon, authenticated, service_role;

-- The service route evaluates the existing allowance policy, then compares its
-- preflight snapshot under a per-company lock. A stale preflight must be retried.
create or replace function public.commit_lot_logic_evaluation_completion(
  p_company_id uuid,
  p_user_id uuid,
  p_subject_key text,
  p_expected_used bigint,
  p_expected_billing_updated_at timestamptz,
  p_expected_gift_balance integer,
  p_valid_until timestamptz,
  p_use_gift boolean,
  p_recovery_only boolean,
  p_comp_count integer,
  p_vehicle_identity text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used bigint;
  v_billing_updated_at timestamptz;
  v_gift_balance integer;
  v_recover boolean;
  v_subject text := nullif(btrim(p_subject_key), '');
begin
  if v_subject is null or length(v_subject)>140 or p_comp_count is null or p_comp_count<1
    or p_vehicle_identity is null or p_vehicle_identity !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid completion evidence';
  end if;

  -- Serialize distinct as well as identical evaluation subjects for this company.
  perform 1 from public.companies c where c.id=p_company_id and c.status='active' for no key update;
  if not found or not exists (
    select 1 from public.company_memberships m where m.company_id=p_company_id and m.user_id=p_user_id and m.status='active'
  ) then return 'forbidden'; end if;

  if exists (
    select 1 from public.company_usage_events e
    where e.company_id=p_company_id and e.event_type='evaluation_completed' and e.subject_key=v_subject and e.units>0
  ) then
    -- Never allow a second vehicle to spend an already completed session.
    -- Pre-authority receipts lack a binding; claim one atomically on first reuse.
    if exists (
      select 1 from public.company_usage_events e
      where e.company_id=p_company_id and e.event_type='evaluation_completed' and e.subject_key=v_subject
        and e.units>0 and e.metadata->>'vehicleIdentity' is not null
        and e.metadata->>'vehicleIdentity'<>p_vehicle_identity
    ) then return 'subject_changed'; end if;
    insert into lot_logic_internal.completion_write_scope
      values(pg_current_xact_id(),pg_backend_pid(),p_company_id,v_subject);
    update public.company_usage_events e
      set metadata=e.metadata||jsonb_build_object('vehicleIdentity',p_vehicle_identity)
      where e.company_id=p_company_id and e.event_type='evaluation_completed' and e.subject_key=v_subject
        and e.units>0 and e.metadata->>'vehicleIdentity' is null;
    delete from lot_logic_internal.completion_write_scope
      where transaction_id=pg_current_xact_id() and backend_pid=pg_backend_pid()
        and company_id=p_company_id and subject_key=v_subject;
    return 'already_recorded';
  end if;

  select b.updated_at into v_billing_updated_at from public.company_billing_accounts b where b.company_id=p_company_id for update;
  select e.gifted_evaluations into v_gift_balance from public.company_entitlements e where e.company_id=p_company_id for update;
  v_gift_balance := coalesce(v_gift_balance,0);

  -- Recover an older interrupted gift redemption without spending twice.
  select exists (
    select 1 from public.company_evaluation_credit_ledger l where l.company_id=p_company_id and l.subject_key=v_subject and l.delta<0
  ) into v_recover;

  if not v_recover then
    if p_recovery_only then return 'not_recoverable'; end if;
    select count(*) into v_used from public.company_usage_events e
      where e.company_id=p_company_id and e.event_type='evaluation_completed';
    if v_used is distinct from p_expected_used or v_billing_updated_at is distinct from p_expected_billing_updated_at
      or v_gift_balance is distinct from p_expected_gift_balance
      or (p_valid_until is not null and clock_timestamp()>=p_valid_until) then
      return 'retry';
    end if;
    if p_use_gift and v_gift_balance<=0 then return 'retry'; end if;
  end if;

  insert into lot_logic_internal.completion_write_scope
    values(pg_current_xact_id(),pg_backend_pid(),p_company_id,v_subject);
  if not v_recover and p_use_gift then
    update public.company_entitlements
      set gifted_evaluations=gifted_evaluations-1,updated_at=now()
      where company_id=p_company_id;
    insert into public.company_evaluation_credit_ledger(company_id,delta,reason,subject_key,metadata)
      values(p_company_id,-1,'evaluation_consumed',v_subject,jsonb_build_object('balance_after',v_gift_balance-1));
  end if;

  -- No exception is swallowed: if this insert fails, any gift deduction rolls back.
  insert into public.company_usage_events(company_id,user_id,event_type,subject_key,units,idempotency_key,metadata)
    values(p_company_id,p_user_id,'evaluation_completed',v_subject,1,'evaluation_completed:'||v_subject,
      jsonb_build_object('valuationCompCount',p_comp_count,'giftedEvaluation',v_recover or p_use_gift,'recoveredGift',v_recover,'vehicleIdentity',p_vehicle_identity));
  delete from lot_logic_internal.completion_write_scope
    where transaction_id=pg_current_xact_id() and backend_pid=pg_backend_pid()
      and company_id=p_company_id and subject_key=v_subject;
  return 'recorded';
end;
$$;

revoke all on function public.commit_lot_logic_evaluation_completion(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text) from public, anon, authenticated;
grant execute on function public.commit_lot_logic_evaluation_completion(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text) to service_role;

lock table public.auction_evaluations in share row exclusive mode;

-- This is the first authority rollout. Existing canonical-looking payloads
-- from a formerly writable table cannot be trusted; stop for manual review
-- rather than deleting or silently accepting them.
do $$
begin
  if exists(select 1 from public.auction_evaluations
            where payload ? 'authoritativeDecision' or payload ? 'authorityCompletion' or payload ? 'authorityEvidence') then
    raise exception 'Pre-existing authority payloads require review before Lot Logic 2.0 activation';
  end if;
end;
$$;

-- Authority fields must not be writable through the authenticated Data API.
-- Existing status changes and RLS reads remain available; the scoped server
-- save route is the sole normal writer of valuation/payload fields.
revoke all on public.auction_evaluations from public, anon, authenticated;
grant select on public.auction_evaluations to authenticated;
grant update(status, updated_by) on public.auction_evaluations to authenticated;
grant select, insert, update on public.auction_evaluations to service_role;

-- Freeze the one-time legacy exemption at migration, not each save. This
-- preserves historical priced records without trusting a newly edited JSON flag.
create table public.lot_logic_legacy_completion_exemptions (
  evaluation_id uuid primary key references public.auction_evaluations(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  subject_key text not null
);
alter table public.lot_logic_legacy_completion_exemptions enable row level security;
revoke all on public.lot_logic_legacy_completion_exemptions from public, anon, authenticated, service_role;
grant select on public.lot_logic_legacy_completion_exemptions to service_role;

insert into public.lot_logic_legacy_completion_exemptions(evaluation_id,company_id,subject_key)
select e.id,e.company_id,
  case when s.subject_key like 'evaluation:%' then s.subject_key else 'evaluation:'||s.subject_key end
from public.auction_evaluations e
cross join lateral (
  select coalesce(nullif(btrim(e.payload->>'evaluationUsageId'),''),'saved-'||e.id::text) as subject_key
) s
where e.target_resale_used>0
  and not (e.payload ? 'authoritativeDecision' or e.payload ? 'authorityCompletion')
  and s.subject_key ~ '^[a-zA-Z0-9:_-]{1,120}$'
  and case
    when (e.payload#>>'{compSummary,includedCount}') ~ '^[0-9]{1,9}$'
      then (e.payload#>>'{compSummary,includedCount}')::integer>0
    when jsonb_typeof(e.payload->'comps')='array'
      then exists(select 1 from jsonb_array_elements(e.payload->'comps') c where c->'included'='true'::jsonb)
    else false
  end
on conflict(evaluation_id) do nothing;

-- Immutable deploy URLs can keep executing old server code with service_role.
-- Fail closed at the database boundary, not only at the new application's flag.
-- The private marker is removed before a successful return; transaction failure
-- rolls it back. Old handlers cannot write it. This is a version fence, not a
-- substitute for key security.
create function public.guard_lot_logic_completion_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (case when TG_TABLE_NAME='company_usage_events'
           then to_jsonb(NEW)->>'event_type'='evaluation_completed'
           else (to_jsonb(NEW)->>'delta')::integer<0 end)
    and not exists (
      select 1 from lot_logic_internal.completion_write_scope s
      where s.transaction_id=pg_current_xact_id() and s.backend_pid=pg_backend_pid()
        and s.company_id=(to_jsonb(NEW)->>'company_id')::uuid
        and s.subject_key=to_jsonb(NEW)->>'subject_key'
    ) then
    raise exception 'Lot Logic has been upgraded. Refresh before completing an evaluation.' using errcode='55000';
  end if;
  return NEW;
end;
$$;
revoke all on function public.guard_lot_logic_completion_write() from public, anon, authenticated, service_role;
create trigger lot_logic_completion_write_guard
before insert or update on public.company_usage_events for each row execute function public.guard_lot_logic_completion_write();
create trigger lot_logic_gift_debit_guard
before insert or update on public.company_evaluation_credit_ledger for each row execute function public.guard_lot_logic_completion_write();

-- Reject the old non-atomic debit endpoint. The negative ledger trigger also
-- rolls back an old debit transaction if it was already in flight.
revoke execute on function public.consume_company_evaluation_credit(uuid,text) from public, anon, authenticated, service_role;

-- The matching flag-on save route always supplies these three server-owned
-- objects, including for an unpriced result. Legacy and flag-off writers
-- cannot save or overwrite them. Status-only updates and reads are unaffected.
create function public.guard_lot_logic_authority_save() returns trigger
language plpgsql set search_path = '' as $$
begin
  if NEW.payload#>>'{authoritativeDecision,schema}' is distinct from 'lot-logic-authoritative-decision/v1'
    or jsonb_typeof(NEW.payload->'authorityEvidence') is distinct from 'object'
    or jsonb_typeof(NEW.payload->'authorityCompletion') is distinct from 'object'
    or coalesce(NEW.payload#>>'{authorityCompletion,status}','') not in ('recorded','historical','unpriced') then
    raise exception 'Lot Logic has been upgraded. Refresh before saving an evaluation.' using errcode='55000';
  end if;
  return NEW;
end;
$$;
revoke all on function public.guard_lot_logic_authority_save() from public, anon, authenticated, service_role;
create trigger lot_logic_authority_save_guard
before insert or update of payload on public.auction_evaluations for each row execute function public.guard_lot_logic_authority_save();
