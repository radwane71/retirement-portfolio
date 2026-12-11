begin;

-- Official disclosures can have a publication date without a separate edit timestamp.
alter table public.company_actions alter column source_updated_at drop not null;

alter table public.market_refresh_results drop constraint market_refresh_results_state_check;
alter table public.market_refresh_results add constraint market_refresh_results_state_check
  check (state in ('ok','partial','failed','unconfigured'));
alter table public.market_refresh_results drop constraint market_refresh_results_check;
alter table public.market_refresh_results add constraint market_refresh_results_coverage_check
  check (expected >= 0 and covered <= expected and (expected > 0 or state = 'unconfigured'));
update public.market_refresh_results set state = 'unconfigured' where source = 'unconfigured';
alter table public.market_refresh_settings
  add column quote_request_day date,
  add column quote_requests integer not null default 0 check (quote_requests between 0 and 100);
update public.market_refresh_settings set interval_minutes = 90, retry_at = null
  where task = 'quotes' and interval_minutes not in (90, 1440);
alter table public.market_refresh_settings add constraint market_quote_modes_check
  check (task <> 'quotes' or interval_minutes in (90, 1440));

-- Four slots at default cadence (10:30, 12:00, 13:30, 15:00 Riyadh).
-- A cadence of 1440 minutes has one slot after enough time for delayed data.
create function public.market_quote_slot(p_local timestamp, p_minutes integer) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_minutes >= 1440 and p_local::time between time '15:40' and time '15:55' then 0
    when p_minutes < 1440 and p_local::time between time '10:30' and time '15:20'
      then least(3, floor(extract(epoch from p_local::time - time '10:30') / (60 * p_minutes))::integer)
    else null end;
$$;
revoke all on function public.market_quote_slot(timestamp,integer) from public, anon, authenticated;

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
    update public.market_refresh_settings s
    set last_start = now(), lease_until = now() + interval '25 minutes', retry_at = now() + interval '25 minutes'
    where enabled and (pending or (
      (task <> 'quotes' and
        (case when retry_at is not null then retry_at <= now()
          else last_start is null or last_start + make_interval(mins => interval_minutes) <= now()
            or (task = 'closes' and interval_minutes = 1440 and
              (last_start at time zone 'Asia/Riyadh')::date < local_now::date) end)
        and (task <> 'closes' or (trading_day and local_now::time >= time '15:30')))
      or (task = 'quotes' and trading_day and public.market_quote_slot(local_now, interval_minutes) is not null
        and (last_start is null or (last_start at time zone 'Asia/Riyadh')::date < local_now::date
          or coalesce(public.market_quote_slot(last_start at time zone 'Asia/Riyadh', interval_minutes),-1)
              < public.market_quote_slot(local_now, interval_minutes)))
    )) returning task
  ) select coalesce(array_agg(task), '{}') into due from claimed;
  if pending then update public.market_refresh_requests set handled_at = now() where handled_at is null; end if;
  return due;
end;
$$;

-- Reserve quota transactionally across repeated or manually requested jobs.
create function public.reserve_sahmk_free_requests(p_count integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare local_day date := (now() at time zone 'Asia/Riyadh')::date;
begin
  if p_count is null or p_count < 1 or p_count > 100 then return false; end if;
  update public.market_refresh_settings
    set quote_request_day = local_day, quote_requests =
      (case when quote_request_day = local_day then quote_requests else 0 end) + p_count
    where task = 'quotes' and
      (case when quote_request_day = local_day then quote_requests else 0 end) + p_count <= 100;
  return found;
end;
$$;
revoke all on function public.reserve_sahmk_free_requests(integer) from public, anon, authenticated;
grant execute on function public.reserve_sahmk_free_requests(integer) to service_role;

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
      and ((q.source = 'sahmk' and q.kind = 'trade' and q.market_at between now() -
              case when (now() at time zone 'Asia/Riyadh')::time between time '15:40' and time '16:00'
                   then interval '60 minutes' else interval '45 minutes' end and now()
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

create or replace function public.market_refresh_health()
returns table(task text, source text, state text, last_success timestamptz, last_failure timestamptz,
              changed integer, covered integer, expected integer, latest_session date, detail text)
language sql stable set search_path = '' as $$
  select r.task,r.source,r.state,times.success,times.failure,r.changed,r.covered,r.expected,times.session,r.detail
  from (select distinct on (a.task,a.source) a.* from public.market_refresh_results a
        order by a.task,a.source,a.id desc) r
  cross join lateral (select max(a.observed_at) filter (where a.covered > 0 and a.state in ('ok','partial')) as success,
      max(a.observed_at) filter (where a.state in ('failed','partial')) as failure,
      max(a.latest_session) filter (where a.covered > 0 and a.state in ('ok','partial')) as session
    from public.market_refresh_results a where a.task = r.task and a.source = r.source) times;
$$;

commit;
