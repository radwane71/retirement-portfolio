begin;

alter table public.company_dividends
  alter column source_updated_at drop not null,
  add column source_published_on date check (source_published_on <= observed_on);
alter table public.company_financial_coverage
  alter column source_updated_at drop not null;

-- Evidence collection is separate from the reviewed financial records.
create table public.company_feed_versions (
  feed text not null,
  digest text not null check (digest ~ '^[a-f0-9]{64}$'),
  payload jsonb not null,
  first_seen_at timestamptz not null default now(),
  primary key (feed, digest)
);
create table public.company_feed_polls (
  id bigint generated always as identity primary key,
  feed text not null,
  observed_at timestamptz not null default now(),
  digest text,
  changed boolean not null default false,
  error text,
  foreign key (feed, digest) references public.company_feed_versions (feed, digest),
  check ((digest is null) <> (error is null))
);
create index company_feed_polls_latest on public.company_feed_polls (feed, id desc);
alter table public.company_feed_versions enable row level security;
alter table public.company_feed_polls enable row level security;
revoke all on public.company_feed_versions, public.company_feed_polls from public, anon, authenticated;
grant select on public.company_feed_versions, public.company_feed_polls to service_role;

create function public.record_company_feed_poll(p_feed text, p_digest text, p_payload jsonb, p_error text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare previous_digest text; has_changed boolean := false;
begin
  if p_feed is null or p_feed !~ '^(aramco:2222:dividends|q4:[0-9]{4}:(dividends|corporate-actions|announcements))$'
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
  end if;
  insert into public.company_feed_polls (feed,digest,changed,error)
    values (p_feed,p_digest,has_changed,left(p_error,500));
  return jsonb_build_object('changed', has_changed, 'previous_digest', previous_digest);
end;
$$;
revoke all on function public.record_company_feed_poll(text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.record_company_feed_poll(text,text,jsonb,text) to service_role;

create function public.company_feed_health()
returns table(feed text, last_checked_at timestamptz, last_success_at timestamptz, last_change_at timestamptz, failed boolean)
language sql stable security definer set search_path = '' as $$
  select latest.feed, latest.observed_at, times.last_success, times.last_change, latest.error is not null
    from (select distinct on (p.feed) p.feed, p.observed_at, p.error
      from public.company_feed_polls p order by p.feed,p.id desc) latest
    cross join lateral (select max(p.observed_at) filter (where p.digest is not null) as last_success,
      max(p.observed_at) filter (where p.changed) as last_change from public.company_feed_polls p
      where p.feed = latest.feed) times;
$$;
revoke all on function public.company_feed_health() from public, anon;
grant execute on function public.company_feed_health() to authenticated, service_role;

commit;
