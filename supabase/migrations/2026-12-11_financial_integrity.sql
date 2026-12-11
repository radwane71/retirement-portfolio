-- Shared issuer data. Only a separately provisioned reviewer may approve candidates.
begin;

create table public.company_dividends (
  ticker text not null check (ticker ~ '^[0-9]{4}$'),
  event_key text not null check (length(btrim(event_key)) > 0),
  kind text not null check (kind in ('payment','forward')),
  status text not null check (status in ('announced','paid','cancelled','estimate')),
  distribution_type text not null check (distribution_type in ('regular','special')),
  dps numeric not null check (dps >= 0 and dps < 'Infinity'::numeric),
  announced_on date not null,
  eligible_on date,
  ex_on date,
  paid_on date,
  share_basis_on date not null,
  period_from date not null,
  period_through date not null check (period_through >= period_from),
  source_url text not null check (source_url ~ '^https://'),
  observed_on date not null,
  source_updated_at timestamptz not null,
  verification text not null default 'pending' check (verification in ('pending','verified','rejected')),
  primary key (ticker, event_key),
  check (announced_on <= observed_on),
  check (share_basis_on <= observed_on),
  check ((kind = 'payment' and status <> 'estimate') or
    (kind = 'forward' and status = 'estimate' and distribution_type = 'regular')),
  check (status <> 'paid' or (paid_on is not null and paid_on <= observed_on)),
  check (paid_on is null or paid_on >= announced_on),
  check (ex_on is null or ex_on >= announced_on)
);

create table public.company_actions (
  ticker text not null check (ticker ~ '^[0-9]{4}$'),
  event_key text not null check (length(btrim(event_key)) > 0),
  action_type text not null check (action_type in ('bonus','split','reverse_split','capital_restatement')),
  effective_date date not null,
  old_shares bigint not null check (old_shares > 0),
  new_shares bigint not null check (new_shares > 0),
  source_url text not null check (source_url ~ '^https://'),
  observed_on date not null,
  source_updated_at timestamptz not null,
  verification text not null default 'pending' check (verification in ('pending','verified','rejected')),
  primary key (ticker, event_key),
  unique (ticker, effective_date)
);

create table public.company_financial_coverage (
  ticker text not null check (ticker ~ '^[0-9]{4}$'),
  kind text not null check (kind in ('payments','actions','announcements')),
  period_from date not null,
  period_through date not null check (period_through >= period_from),
  source_url text not null check (source_url ~ '^https://'),
  observed_on date not null check (observed_on >= period_through),
  source_updated_at timestamptz not null,
  verification text not null default 'pending' check (verification in ('pending','verified','rejected')),
  primary key (ticker, kind, period_from, period_through)
);

create unique index company_payment_identity
  on public.company_dividends (ticker, distribution_type, period_from, period_through)
  where kind = 'payment' and verification <> 'rejected' and status <> 'cancelled';

alter table public.company_dividends enable row level security;
alter table public.company_actions enable row level security;
alter table public.company_financial_coverage enable row level security;

-- A reviewer records the outcome after checking valuation inputs and the constitution.
create table public.company_financial_reviews (
  ticker text not null check (ticker ~ '^[0-9]{4}$'),
  period_from date not null,
  period_through date not null check (period_through >= period_from),
  observed_on date not null check (observed_on >= period_through),
  valid_until date not null check (valid_until >= observed_on),
  source_url text not null check (source_url ~ '^https://'),
  source_updated_at timestamptz not null,
  sustainability text not null check (sustainability in ('pass','watch','fail','incomplete')),
  valuation text not null check (valuation in ('verified','incomplete')),
  verification text not null default 'pending' check (verification in ('pending','verified','rejected')),
  primary key (ticker, period_through)
);
alter table public.company_financial_reviews enable row level security;
revoke all on public.company_financial_reviews from public, anon, authenticated;
grant select on public.company_financial_reviews to authenticated;
grant select, insert, update on public.company_financial_reviews to service_role;
create policy company_reviews_read on public.company_financial_reviews for select to authenticated using (true);

revoke all on public.company_dividends, public.company_actions, public.company_financial_coverage from public, anon, authenticated;
grant select on public.company_dividends, public.company_actions, public.company_financial_coverage to authenticated;
grant select, insert, update on public.company_dividends, public.company_actions, public.company_financial_coverage to service_role;

create policy company_dividends_read on public.company_dividends for select to authenticated using (true);
create policy company_actions_read on public.company_actions for select to authenticated using (true);
create policy company_coverage_read on public.company_financial_coverage for select to authenticated using (true);
commit;
