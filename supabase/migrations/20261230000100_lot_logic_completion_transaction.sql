-- Lot Logic 2.0 only: one transaction for a verified completion and any gift debit.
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
    update public.company_usage_events e
      set metadata=e.metadata||jsonb_build_object('vehicleIdentity',p_vehicle_identity)
      where e.company_id=p_company_id and e.event_type='evaluation_completed' and e.subject_key=v_subject
        and e.units>0 and e.metadata->>'vehicleIdentity' is null;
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
    if p_use_gift then
      if v_gift_balance<=0 then return 'retry'; end if;
      update public.company_entitlements
        set gifted_evaluations=gifted_evaluations-1,updated_at=now()
        where company_id=p_company_id;
      insert into public.company_evaluation_credit_ledger(company_id,delta,reason,subject_key,metadata)
        values(p_company_id,-1,'evaluation_consumed',v_subject,jsonb_build_object('balance_after',v_gift_balance-1));
    end if;
  end if;

  -- No exception is swallowed: if this insert fails, any gift deduction rolls back.
  insert into public.company_usage_events(company_id,user_id,event_type,subject_key,units,idempotency_key,metadata)
    values(p_company_id,p_user_id,'evaluation_completed',v_subject,1,'evaluation_completed:'||v_subject,
      jsonb_build_object('valuationCompCount',p_comp_count,'giftedEvaluation',v_recover or p_use_gift,'recoveredGift',v_recover,'vehicleIdentity',p_vehicle_identity));
  return 'recorded';
end;
$$;

revoke all on function public.commit_lot_logic_evaluation_completion(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text) from public, anon, authenticated;
grant execute on function public.commit_lot_logic_evaluation_completion(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer,text) to service_role;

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
