begin;

alter table public.holdings add column if not exists price_as_of date;
alter table public.transactions
  add column if not exists executed_at timestamptz,
  add column if not exists broker_sequence bigint,
  add column if not exists execution_order_source text;

alter table public.company_financial_reviews
  add column valuation_id text,
  add column valuation_date text,
  add column valuation_inputs text;
alter table public.company_financial_reviews add constraint verified_valuation_version
  check (valuation <> 'verified' or verification <> 'verified' or
    (valuation_id is not null and valuation_date is not null and valuation_inputs is not null)) not valid;

create table public.portfolio_audit_evidence (
  id bigint generated always as identity primary key,
  user_id uuid not null unique references auth.users(id),
  "from" date not null,
  through date not null check (through >= "from"),
  opening_positions_zero boolean not null default false,
  opening_cash numeric,
  verified boolean not null default false,
  source_url text not null check (source_url ~ '^https://'),
  reviewed_at timestamptz not null default now()
);
alter table public.portfolio_audit_evidence enable row level security;
revoke all on public.portfolio_audit_evidence from public, anon, authenticated;
grant select on public.portfolio_audit_evidence to authenticated;
grant select, insert, update on public.portfolio_audit_evidence to service_role;
create policy portfolio_audit_evidence_owner on public.portfolio_audit_evidence for select to authenticated
  using (user_id = auth.uid());

drop index public.company_payment_identity;
alter table public.company_dividends add column official_announcement_id text;
-- Migrate official IDs that can be identified mechanically. Existing event keys stay intact.
update public.company_dividends set official_announcement_id = substring(source_url from '[?&]anId=([0-9]+)')
  where kind = 'payment';
create unique index company_payment_identity on public.company_dividends (ticker, official_announcement_id)
  where kind = 'payment' and official_announcement_id is not null;
alter table public.company_dividends
  add column revision_reason text;
alter table public.company_dividends add constraint payment_official_identity
  check (kind <> 'payment' or (official_announcement_id is not null and btrim(official_announcement_id) <> '')) not valid;

create table public.company_dividend_revisions (
  revision_id bigint generated always as identity primary key,
  ticker text not null,
  event_key text not null,
  changed_at timestamptz not null default now(),
  changed_by text not null,
  reason text not null,
  before_record jsonb not null,
  after_record jsonb not null
);
alter table public.company_dividend_revisions enable row level security;
revoke all on public.company_dividend_revisions from public, anon, authenticated, service_role;
grant select on public.company_dividend_revisions to authenticated, service_role;
create policy company_dividend_revisions_read on public.company_dividend_revisions
  for select to authenticated using (true);

create function public.record_company_dividend_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Record a cancellation or rejection as a revision';
  end if;
  if old.ticker <> new.ticker or old.event_key <> new.event_key or
     (old.official_announcement_id is not null and old.official_announcement_id is distinct from new.official_announcement_id) then
    raise exception 'Company dividend identity is immutable';
  end if;
  if to_jsonb(old) is distinct from to_jsonb(new) then
    if nullif(btrim(new.revision_reason), '') is null or new.revision_reason is not distinct from old.revision_reason then
      raise exception 'Each revision requires a new documented reason';
    end if;
    insert into public.company_dividend_revisions(ticker,event_key,changed_by,reason,before_record,after_record)
      values (old.ticker,old.event_key,coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),
        nullif(current_setting('role',true),'none'),session_user),new.revision_reason,to_jsonb(old),to_jsonb(new));
  end if;
  return new;
end $$;
revoke all on function public.record_company_dividend_revision() from public, anon, authenticated, service_role;
create trigger company_dividend_revision before update or delete on public.company_dividends
  for each row execute function public.record_company_dividend_revision();
commit;
