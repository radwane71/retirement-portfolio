-- Run against the disposable phase-two test database after staging the fixture.
do $$
begin
  assert (select count(*) from public.company_actions) = 2, 'expected exactly two staged actions';
  assert (select count(*) from public.company_dividends) = 1, 'expected exactly one staged dividend';
  assert not exists (select from public.company_dividends where verification <> 'pending'), 'automatic approval';
  assert not exists (select from public.company_actions where verification <> 'pending'), 'automatic approval';
  assert has_table_privilege('authenticated','public.company_dividends','SELECT'), 'missing authorized read';
  assert not has_table_privilege('authenticated','public.company_dividends','UPDATE'), 'unexpected write grant';
  assert not has_table_privilege('anon','public.company_actions','SELECT'), 'anonymous read grant';
  assert (select bool_and(relrowsecurity) from pg_class where oid in (
    'public.company_dividends'::regclass, 'public.company_actions'::regclass,
    'public.company_financial_coverage'::regclass, 'public.company_financial_reviews'::regclass)), 'RLS missing';
end $$;
