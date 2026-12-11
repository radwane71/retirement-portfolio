begin;
insert into public.company_dividends(ticker,event_key,official_announcement_id,kind,status,distribution_type,dps,announced_on,
  paid_on,share_basis_on,period_from,period_through,source_url,observed_on,source_updated_at)
values ('1010','payment-1','fixture-1','payment','announced','regular',1,'2026-11-01','2026-12-20',
        '2026-11-01','2026-01-01','2026-06-30','https://www.saudiexchange.sa/fixture-1','2026-12-11','2026-12-11'),
       ('1010','payment-2','fixture-2','payment','announced','regular',2,'2026-11-05','2026-12-24',
        '2026-11-05','2026-01-01','2026-06-30','https://www.saudiexchange.sa/fixture-2','2026-12-11','2026-12-11');
do $$
begin
  begin
    update public.company_dividends set dps=20 where event_key='payment-1';
    raise exception 'Untracked change was allowed';
  exception when raise_exception then
    if sqlerrm <> 'Each revision requires a new documented reason' then raise; end if;
  end;
  begin
    insert into public.company_dividends(ticker,event_key,official_announcement_id,kind,status,distribution_type,dps,
      announced_on,paid_on,share_basis_on,period_from,period_through,source_url,observed_on,source_updated_at)
    values ('1010','different-local-key','fixture-1','payment','announced','regular',1,'2026-11-01','2026-12-20',
      '2026-11-01','2026-01-01','2026-06-30','https://www.saudiexchange.sa/fixture-1','2026-12-11','2026-12-11');
    raise exception 'Duplicate official ID was allowed';
  exception when unique_violation then null;
  end;
end $$;
update public.company_dividends set paid_on='2026-12-24', revision_reason='official postponement'
  where event_key='payment-1';
update public.company_dividends set status='cancelled', revision_reason='official cancellation'
  where event_key='payment-1';
insert into public.company_dividends(ticker,event_key,kind,status,distribution_type,dps,announced_on,share_basis_on,
  period_from,period_through,source_url,observed_on,source_updated_at)
values ('1010','policy-1','forward','estimate','regular',4,'2026-11-01','2026-11-01',
  '2026-11-01','2027-10-31','https://www.saudiexchange.sa/fixture-policy','2026-12-11','2026-12-11');
update public.company_dividends set dps=3, revision_reason='official revised guidance' where event_key='policy-1';
do $$
begin
  assert (select count(*) from public.company_dividend_revisions where ticker='1010')=3, 'missing revisions';
  assert (select before_record->>'paid_on' from public.company_dividend_revisions where reason='official postponement')='2026-12-20';
  assert (select before_record->>'status' from public.company_dividend_revisions where reason='official cancellation')='announced';
  assert (select before_record->>'dps' from public.company_dividend_revisions where reason='official revised guidance')='4';
  assert not has_table_privilege('service_role','public.company_dividend_revisions','UPDATE');
end $$;
rollback;
