begin;

alter table public.holdings
  add column if not exists price_market_at timestamptz,
  add column if not exists price_source text,
  add column if not exists price_kind text check (price_kind in ('trade','close','manual'));

-- Different vendors and adjustment conventions stay independently auditable.
create table public.market_daily_prices (
  ticker text not null check (ticker ~ '^[0-9]{4}$'),
  session_date date not null,
  source text not null check (source in ('q4','sahmk')),
  raw_close numeric not null check (raw_close > 0 and raw_close <= 1000000),
  capital_adjusted_close numeric check (capital_adjusted_close > 0 and capital_adjusted_close <= 1000000),
  fetched_at timestamptz not null default now(),
  primary key (ticker, session_date, source)
);
create table public.market_refresh_settings (
  task text primary key,
  interval_minutes integer not null check (interval_minutes between 5 and 525600),
  enabled boolean not null default true,
  last_start timestamptz,
  lease_until timestamptz
);
insert into public.market_refresh_settings(task,interval_minutes) values
  ('quotes',15),('closes',1440),('announcements',60),('actions',1440),('fundamentals',10080),('reconcile',1440);
create table public.market_refresh_requests (
  id bigint generated always as identity primary key,
  requested_at timestamptz not null default now(),
  handled_at timestamptz
);
create table public.market_refresh_results (
  id bigint generated always as identity primary key,
  task text not null references public.market_refresh_settings(task),
  source text not null,
  observed_at timestamptz not null default now(),
  state text not null check (state in ('ok','partial','failed')),
  covered integer not null check (covered >= 0),
  expected integer not null check (expected > 0 and covered <= expected),
  changed integer not null check (changed >= 0),
  latest_session date,
  detail text
);
alter table public.market_daily_prices enable row level security;
alter table public.market_refresh_settings enable row level security;
alter table public.market_refresh_requests enable row level security;
alter table public.market_refresh_results enable row level security;
revoke all on public.market_daily_prices, public.market_refresh_settings,
  public.market_refresh_requests, public.market_refresh_results from public, anon, authenticated;
grant select on public.market_daily_prices, public.market_refresh_settings, public.market_refresh_results to authenticated;
create policy market_daily_prices_read on public.market_daily_prices for select to authenticated using (true);
create policy market_refresh_settings_read on public.market_refresh_settings for select to authenticated using (true);
create policy market_refresh_results_read on public.market_refresh_results for select to authenticated using (true);
grant select, insert, update on public.market_daily_prices, public.market_refresh_settings,
  public.market_refresh_results to service_role;
create index market_refresh_results_latest on public.market_refresh_results(task, source, id desc);

create function public.market_symbols() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct ticker order by ticker), '{}')
    from public.holdings where ticker ~ '^[0-9]{4}$' and coalesce(currency,'SAR') = 'SAR';
$$;
revoke all on function public.market_symbols() from public, anon, authenticated;
grant execute on function public.market_symbols() to service_role;

-- Store normalized fundamentals snapshots in the existing issuer inbox.
alter table public.company_feed_polls add constraint market_feed_name
  check (feed ~ '^(aramco:2222:dividends|q4:[0-9]{4}:(dividends|corporate-actions|announcements|financials))$');

create or replace function public.record_company_feed_poll(p_feed text, p_digest text, p_payload jsonb, p_error text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare previous_digest text; has_changed boolean := false;
begin
  if p_feed is null or p_feed !~ '^(aramco:2222:dividends|q4:[0-9]{4}:(dividends|corporate-actions|announcements|financials))$'
      or (p_digest is null) = (p_error is null)
      or (p_digest is null) <> (p_payload is null) then
    raise exception 'Invalid issuer poll';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_feed, 0));
  if p_digest is not null then
    select digest into previous_digest from public.company_feed_polls
      where feed = p_feed and digest is not null order by id desc limit 1;
    insert into public.company_feed_versions (feed,digest,payload) values (p_feed,p_digest,p_payload)
      on conflict do nothing;
    if not exists (select 1 from public.company_feed_versions
        where feed = p_feed and digest = p_digest and payload = p_payload) then
      raise exception 'Payload differs for existing fingerprint';
    end if;
    has_changed := p_digest is distinct from previous_digest;
    if p_feed like 'q4:%:announcements' and has_changed and exists (
      select 1 from jsonb_array_elements(p_payload -> 'rows') current_item
        where current_item ->> 'title' ~* '(financial results|financial statements)'
          and not exists (
            select 1 from public.company_feed_versions previous,
              lateral jsonb_array_elements(previous.payload -> 'rows') older_item
            where previous.feed = p_feed and previous.digest = previous_digest
              and older_item ->> 'id' = current_item ->> 'id')) then
      update public.market_refresh_settings set last_start = null where task = 'fundamentals' and lease_until is null;
    end if;
  end if;
  insert into public.company_feed_polls (feed,digest,changed,error)
    values (p_feed,p_digest,has_changed,left(p_error,500));
  return jsonb_build_object('changed', has_changed, 'previous_digest', previous_digest);
end;
$$;

create function public.request_market_refresh() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(4902113);
  if exists (select 1 from public.market_refresh_requests where handled_at is null
      or requested_at > now() - interval '15 minutes') then return false; end if;
  insert into public.market_refresh_requests default values;
  return true;
end;
$$;
revoke all on function public.request_market_refresh() from public, anon;
grant execute on function public.request_market_refresh() to authenticated;

create function public.claim_market_refresh() returns text[]
language plpgsql security definer set search_path = '' as $$
declare local_now timestamp := now() at time zone 'Asia/Riyadh';
        trading_day boolean := extract(dow from local_now) between 0 and 4;
        pending boolean;
        due text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(4902113);
  if exists (select 1 from public.market_refresh_settings where lease_until > now()) then return '{}'; end if;
  select exists(select 1 from public.market_refresh_requests where handled_at is null) into pending;
  with claimed as (
    update public.market_refresh_settings set last_start = now(), lease_until = now() + interval '25 minutes'
      where enabled and (pending or (
        (last_start is null or last_start + make_interval(mins => interval_minutes) <= now()
         or (task = 'closes' and interval_minutes = 1440
           and (last_start at time zone 'Asia/Riyadh')::date < local_now::date))
        and (task <> 'quotes' or (trading_day and local_now::time between time '10:00' and time '15:20'))
        and (task <> 'closes' or (trading_day and local_now::time >= time '15:30'))
      )) returning task
  ) select coalesce(array_agg(task), '{}') into due from claimed;
  if pending then update public.market_refresh_requests set handled_at = now() where handled_at is null; end if;
  return due;
end;
$$;
revoke all on function public.claim_market_refresh() from public, anon, authenticated;
grant execute on function public.claim_market_refresh() to service_role;

create function public.apply_market_quotes(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  update public.holdings h
    set current_price = q.price, price_as_of = q.session_date, price_updated_at = now(),
      price_market_at = q.market_at, price_source = q.source, price_kind = q.kind
    from jsonb_to_recordset(p_rows) as q(ticker text,price numeric,session_date date,market_at timestamptz,source text,kind text)
    where h.ticker = q.ticker and h.price_manual is not true and coalesce(h.currency,'SAR') = 'SAR'
      and q.ticker ~ '^[0-9]{4}$' and q.price > 0 and q.price <= 1000000
      and q.session_date <= (now() at time zone 'Asia/Riyadh')::date
      and extract(dow from q.session_date) between 0 and 4
      and ((q.source = 'sahmk' and q.kind = 'trade' and q.market_at <= now()
            and (q.market_at at time zone 'Asia/Riyadh')::date = q.session_date)
        or (q.source = 'q4' and q.kind = 'close' and q.market_at is null))
      and (h.price_as_of is null or q.session_date > h.price_as_of or
        (q.session_date = h.price_as_of and h.price_kind is distinct from 'close' and
          (q.kind = 'close' or h.price_market_at is null or q.market_at > h.price_market_at)));
  get diagnostics affected = row_count;
  return affected;
end;
$$;
revoke all on function public.apply_market_quotes(jsonb) from public, anon, authenticated;
grant execute on function public.apply_market_quotes(jsonb) to service_role;

create function public.market_price_conflicts()
returns table(ticker text, session_date date, q4_close numeric, sahmk_close numeric)
language sql stable set search_path = '' as $$
  select a.ticker, a.session_date, a.raw_close, b.raw_close
  from public.market_daily_prices a join public.market_daily_prices b using(ticker,session_date)
  where a.source = 'q4' and b.source = 'sahmk' and abs(a.raw_close - b.raw_close) > 0.01
  order by a.session_date desc,ticker limit 100;
$$;
revoke all on function public.market_price_conflicts() from public, anon;
grant execute on function public.market_price_conflicts() to authenticated, service_role;

create function public.market_dividend_conflicts()
returns table(ticker text, paid_on date, reviewed_dps numeric, vendor_dps numeric)
language sql stable security definer set search_path = '' as $$
  with vendor as (
    select p.feed, row ->> 'distribution_date' as payment_day,
      max((row ->> 'dividend_per_share')::numeric) as dps
    from (select distinct on (feed) feed,digest from public.company_feed_polls
      where feed like 'q4:%:dividends' and digest is not null order by feed,id desc) p
    join public.company_feed_versions v using(feed,digest)
    cross join lateral jsonb_array_elements(v.payload -> 'rows') row
    where jsonb_typeof(row -> 'dividend_per_share') = 'number'
    group by p.feed, row ->> 'distribution_date' having count(*) = 1
  ), reviewed as (
    select d.ticker,d.paid_on,max(d.dps) dps from public.company_dividends d
    where d.verification = 'verified' and d.kind = 'payment' and d.status = 'paid'
    group by d.ticker,d.paid_on having count(*) = 1
  )
  select r.ticker,r.paid_on,r.dps,v.dps from reviewed r join vendor v
    on v.feed = 'q4:' || r.ticker || ':dividends' and v.payment_day = r.paid_on::text
  where abs(r.dps - v.dps) > 0.00005 order by r.paid_on desc limit 100;
$$;
revoke all on function public.market_dividend_conflicts() from public, anon;
grant execute on function public.market_dividend_conflicts() to authenticated, service_role;

create function public.market_refresh_health()
returns table(task text, source text, state text, last_success timestamptz, last_failure timestamptz,
              changed integer, covered integer, expected integer, latest_session date)
language sql stable set search_path = '' as $$
  select r.task,r.source,r.state,times.success,times.failure,r.changed,r.covered,r.expected,times.session
  from (select distinct on (a.task,a.source) a.* from public.market_refresh_results a
        order by a.task,a.source,a.id desc) r
  cross join lateral (select max(a.observed_at) filter (where a.covered > 0) as success,
      max(a.observed_at) filter (where a.state <> 'ok') as failure,
      max(a.latest_session) filter (where a.covered > 0) as session
    from public.market_refresh_results a where a.task = r.task and a.source = r.source) times;
$$;
revoke all on function public.market_refresh_health() from public, anon;
grant execute on function public.market_refresh_health() to authenticated, service_role;

create function public.market_raw_history(p_tickers text[], p_from date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_object_agg(h.ticker, jsonb_build_object('p',h.points,'last',h.last_session,
    'basis','as_traded','source',h.source))
  from (select distinct on (ticker) ticker,src.source,points,last_session
    from (select d.ticker,d.source,jsonb_agg(jsonb_build_array(d.session_date,d.raw_close) order by d.session_date) points,
        max(d.session_date) last_session,min(d.session_date) first_session
      from public.market_daily_prices d
      where d.ticker = any(p_tickers) and d.session_date >= p_from - 7
      group by d.ticker,d.source) src
    order by ticker, first_session, last_session desc, case src.source when 'q4' then 0 else 1 end) h;
$$;
revoke all on function public.market_raw_history(text[],date) from public, anon;
grant execute on function public.market_raw_history(text[],date) to authenticated, service_role;

create function public.set_market_refresh_intervals(p_intervals jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.jwt() -> 'app_metadata' ->> 'is_admin' is distinct from 'true' then
    raise exception 'Administrator required';
  end if;
  if jsonb_typeof(p_intervals) is distinct from 'object' or exists (
    select 1 from jsonb_each_text(p_intervals) item
      where value !~ '^[0-9]{1,6}$' or not exists (
        select 1 from public.market_refresh_settings t where t.task = item.key)) then
    raise exception 'Invalid market intervals';
  end if;
  update public.market_refresh_settings t set interval_minutes = item.value::integer
    from jsonb_each_text(p_intervals) item where t.task = item.key;
end;
$$;
revoke all on function public.set_market_refresh_intervals(jsonb) from public, anon;
grant execute on function public.set_market_refresh_intervals(jsonb) to authenticated;

commit;
