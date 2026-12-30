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
  p_comp_count integer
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
  if v_subject is null or length(v_subject)>140 or p_comp_count is null or p_comp_count<1 then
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
  ) then return 'already_recorded'; end if;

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
      jsonb_build_object('valuationCompCount',p_comp_count,'giftedEvaluation',v_recover or p_use_gift,'recoveredGift',v_recover));
  return 'recorded';
end;
$$;

revoke all on function public.commit_lot_logic_evaluation_completion(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer) from public, anon, authenticated;
grant execute on function public.commit_lot_logic_evaluation_completion(uuid,uuid,text,bigint,timestamptz,integer,timestamptz,boolean,boolean,integer) to service_role;
