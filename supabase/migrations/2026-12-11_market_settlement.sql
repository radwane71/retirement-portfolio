begin;

-- Confirmed closures for the account's measurement window, from the Saudi Exchange
-- holiday calendar and its 2026 Founding Day and National Day announcements.
create table public.market_holidays (session_date date primary key);
insert into public.market_holidays
select day::date from (values
  (date '2025-02-23', date '2025-02-23'), (date '2025-03-28', date '2025-04-02'),
  (date '2025-06-05', date '2025-06-10'), (date '2025-09-23', date '2025-09-23'),
  (date '2026-02-22', date '2026-02-22'), (date '2026-03-17', date '2026-03-23'),
  (date '2026-05-24', date '2026-05-28'), (date '2026-09-23', date '2026-09-23'),
  (date '2027-02-22', date '2027-02-22'), (date '2027-03-07', date '2027-03-11'),
  (date '2027-05-16', date '2027-05-20'), (date '2027-09-23', date '2027-09-23')
) h(first_day,last_day) cross join lateral generate_series(h.first_day::timestamp,h.last_day::timestamp,interval '1 day') day;
revoke all on public.market_holidays from public, anon, authenticated;
grant select,insert,delete on public.market_holidays to service_role;

create function public.market_is_session(p_date date) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_date between date '2025-01-01' and date '2027-12-31'
    and extract(dow from p_date) between 0 and 4
    and not exists(select 1 from public.market_holidays h where h.session_date = p_date);
$$;
revoke all on function public.market_is_session(date) from public, anon;

create function public.market_calendar() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('from','2025-01-01','through','2027-12-31',
    'closed',(select coalesce(jsonb_agg(session_date order by session_date),'[]') from public.market_holidays),
    'lastSession',(select max(d::date) from generate_series((now() at time zone 'Asia/Riyadh')::date - 15,
      (now() at time zone 'Asia/Riyadh')::date -
        case when (now() at time zone 'Asia/Riyadh')::time < time '15:30' then 1 else 0 end, interval '1 day') d
      where public.market_is_session(d::date)));
$$;
revoke all on function public.market_calendar() from public, anon;
grant execute on function public.market_calendar() to authenticated, service_role;

alter table public.market_daily_prices add column final_verified boolean not null default false;
alter table public.market_refresh_settings add column retry_at timestamptz;

create or replace function public.claim_market_refresh() returns text[]
language plpgsql security definer set search_path = '' as $$
declare local_now timestamp := now() at time zone 'Asia/Riyadh';
        trading_day boolean := public.market_is_session(local_now::date);
        pending boolean;
        due text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(4902113);
  if exists (select 1 from public.market_refresh_settings where lease_until > now()) then return '{}'; end if;
  select exists(select 1 from public.market_refresh_requests where handled_at is null) into pending;
  with claimed as (
    update public.market_refresh_settings set last_start = now(), lease_until = now() + interval '25 minutes',
      retry_at = now() + interval '25 minutes'
    where enabled and (pending or (
      (case when retry_at is not null then retry_at <= now()
        else last_start is null or last_start + make_interval(mins => interval_minutes) <= now()
          or (task = 'closes' and interval_minutes = 1440
            and (last_start at time zone 'Asia/Riyadh')::date < local_now::date) end)
      and (task <> 'quotes' or (trading_day and local_now::time between time '10:00' and time '15:20'))
      and (task <> 'closes' or (trading_day and local_now::time >= time '15:30'))
    )) returning task
  ) select coalesce(array_agg(task), '{}') into due from claimed;
  if pending then update public.market_refresh_requests set handled_at = now() where handled_at is null; end if;
  return due;
end;
$$;

create or replace function public.apply_market_quotes(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  update public.holdings h
    set current_price = q.price, price_as_of = q.session_date, price_updated_at = now(),
      price_market_at = q.market_at, price_source = q.source, price_kind = q.kind
    from jsonb_to_recordset(p_rows) as q(ticker text,price numeric,session_date date,market_at timestamptz,source text,kind text)
    where h.ticker = q.ticker and h.price_manual is not true and coalesce(h.currency,'SAR') = 'SAR'
      and q.ticker ~ '^[0-9]{4}$' and q.price > 0 and q.price <= 1000000 and public.market_is_session(q.session_date)
      and ((q.source = 'sahmk' and q.kind = 'trade' and q.market_at between now() - interval '45 minutes' and now()
            and (q.market_at at time zone 'Asia/Riyadh')::date = q.session_date
            and ((q.market_at at time zone 'Asia/Riyadh')::time between time '10:00' and time '15:00'
              or (q.market_at at time zone 'Asia/Riyadh')::time between time '15:10' and time '15:20'))
        or (q.source in ('q4','sahmk') and q.kind = 'close' and q.market_at is null
            and q.session_date = (public.market_calendar()->>'lastSession')::date))
      and (h.price_as_of is null or q.session_date > h.price_as_of or
        (q.session_date = h.price_as_of and h.price_kind is distinct from 'close' and
          (q.kind = 'close' or h.price_market_at is null or q.market_at > h.price_market_at)));
  get diagnostics affected = row_count;
  return affected;
end;
$$;

create function public.store_market_closes(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare finished date := (public.market_calendar()->>'lastSession')::date;
        inserted integer;
        marks jsonb;
begin
  if finished is null or exists(select 1
    from jsonb_to_recordset(p_rows) as q(session_date date, final_verified boolean)
    where q.final_verified is distinct from true or q.session_date is null
      or q.session_date > finished or not public.market_is_session(q.session_date)) then
    raise exception 'Daily bars require a final Saudi Exchange session';
  end if;
  insert into public.market_daily_prices as prices (ticker,session_date,source,raw_close,capital_adjusted_close,final_verified)
    select q.ticker,q.session_date,q.source,q.raw_close,q.capital_adjusted_close,true
    from jsonb_to_recordset(p_rows) as q(ticker text, session_date date, source text,
      raw_close numeric, capital_adjusted_close numeric)
    on conflict (ticker,session_date,source) do update set
      raw_close = excluded.raw_close, capital_adjusted_close = excluded.capital_adjusted_close,
      final_verified = true, fetched_at = now()
    where not prices.final_verified;
  get diagnostics inserted = row_count;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ticker',d.ticker,'source',d.source,'session_date',d.session_date,'price',d.raw_close,'kind','close')),'[]')
    into marks from (
      select distinct on (p.ticker) p.ticker,p.source,p.session_date,p.raw_close
      from public.market_daily_prices p
      where p.session_date = finished and p.final_verified and exists (
        select 1 from jsonb_to_recordset(p_rows) as q(ticker text,session_date date)
        where q.ticker = p.ticker and q.session_date = finished)
      order by p.ticker,case p.source when 'q4' then 0 else 1 end
    ) d;
  return jsonb_build_object('history',inserted,'holdings',public.apply_market_quotes(marks));
end;
$$;
revoke all on function public.store_market_closes(jsonb) from public, anon, authenticated;
grant execute on function public.store_market_closes(jsonb) to service_role;

create or replace function public.market_price_conflicts()
returns table(ticker text, session_date date, q4_close numeric, sahmk_close numeric)
language sql stable set search_path = '' as $$
  select a.ticker, a.session_date, a.raw_close, b.raw_close
  from public.market_daily_prices a join public.market_daily_prices b using(ticker,session_date)
  where a.source = 'q4' and b.source = 'sahmk' and a.final_verified and b.final_verified
    and abs(a.raw_close-b.raw_close) > 0.01
  order by a.session_date desc, ticker limit 100;
$$;

create or replace function public.market_raw_history(p_tickers text[], p_from date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('calendar',public.market_calendar(),'series',
    coalesce(jsonb_object_agg(s.ticker,s.candidates),'{}'))
  from (
    select h.ticker,jsonb_agg(jsonb_build_object('p',h.points,'basis','as_traded','source',h.source)
      order by case h.source when 'q4' then 0 else 1 end) candidates
    from (
      select d.ticker,d.source,jsonb_agg(jsonb_build_array(d.session_date,d.raw_close) order by d.session_date) points
      from public.market_daily_prices d where d.ticker = any(p_tickers) and d.session_date >= p_from - 7 and
        d.final_verified and public.market_is_session(d.session_date)
      group by d.ticker,d.source
    ) h group by h.ticker
  ) s;
$$;

-- Failed connection detail comes from the latest attempt, with last-good timestamp retained.
drop function public.market_refresh_health();
create function public.market_refresh_health()
returns table(task text, source text, state text, last_success timestamptz, last_failure timestamptz,
              changed integer, covered integer, expected integer, latest_session date, detail text)
language sql stable set search_path = '' as $$
  select r.task,r.source,r.state,times.success,times.failure,r.changed,r.covered,r.expected,times.session,r.detail
  from (select distinct on (a.task,a.source) a.* from public.market_refresh_results a
        order by a.task,a.source,a.id desc) r
  cross join lateral (select max(a.observed_at) filter (where a.covered > 0) as success,
      max(a.observed_at) filter (where a.state <> 'ok') as failure,
      max(a.latest_session) filter (where a.covered > 0) as session
    from public.market_refresh_results a where a.task = r.task and a.source = r.source) times;
$$;
revoke all on function public.market_refresh_health() from public, anon;
grant execute on function public.market_refresh_health() to authenticated, service_role;
grant execute on function public.market_is_session(date) to authenticated, service_role;

commit;
