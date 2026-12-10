begin;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists portfolio_security;

create table portfolio_security.pins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  failures integer not null default 0,
  locked_until timestamptz
);

create table portfolio_security.unlocked_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade
);

create function public.portfolio_pin(action text, pin text default null, new_pin text default null)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  entry portfolio_security.pins%rowtype;
  unlocked boolean;
  original_pin text;
begin
  if uid is null or sid is null or not exists (
    select 1 from auth.sessions where id = sid and user_id = uid
  ) then return 'denied'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text, 0));
  select * into entry from portfolio_security.pins where user_id = uid;
  unlocked := exists (
    select 1 from portfolio_security.unlocked_sessions where session_id = sid and user_id = uid
  );

  if action = 'status' then
    if unlocked then return 'ok'; end if;
    if entry.user_id is null then return 'setup'; end if;
    return 'verify';
  end if;

  if action = 'reset' then
    -- Provision this secret privately in Supabase Vault before deployment.
    select decrypted_secret into original_pin from vault.decrypted_secrets
      where name = 'portfolio_admin_pin';
    if original_pin is null or original_pin !~ '^[0-9]{4} or action not in ('setup', 'verify', 'change') then return 'denied'; end if;
  if pin is null or pin !~ '^[0-9]{4}$' then return 'format'; end if;

  if action = 'setup' then
    if entry.user_id is not null then return 'verify'; end if;
    insert into portfolio_security.pins(user_id, pin_hash)
      values (uid, extensions.crypt(pin, extensions.gen_salt('bf', 10)));
  else
    if entry.user_id is null then return 'setup'; end if;
    if action = 'change' and not unlocked then return 'denied'; end if;
    if action = 'change' and (new_pin is null or new_pin !~ '^[0-9]{4}$') then
      return 'format';
    end if;
    if entry.locked_until > now() then return 'locked'; end if;
    if extensions.crypt(pin, entry.pin_hash) is distinct from entry.pin_hash then
      update portfolio_security.pins
      set failures = case when entry.failures >= 4 then 0 else entry.failures + 1 end,
          locked_until = case when entry.failures >= 4 then now() + interval '15 minutes' end
      where user_id = uid;
      return case when entry.failures >= 4 then 'locked' else 'incorrect' end;
    end if;
    update portfolio_security.pins
    set failures = 0, locked_until = null,
        pin_hash = case when action = 'change'
          then extensions.crypt(new_pin, extensions.gen_salt('bf', 10))
          else entry.pin_hash end
    where user_id = uid;
    if action = 'change' then
      delete from portfolio_security.unlocked_sessions where user_id = uid and session_id <> sid;
    end if;
  end if;

  insert into portfolio_security.unlocked_sessions values (sid, uid)
    on conflict (session_id) do nothing;
  return 'ok';
end;
$$;

revoke all on function public.portfolio_pin(text, text, text) from public, anon;
grant execute on function public.portfolio_pin(text, text, text) to authenticated;
commit;
 then
      return 'reset_unavailable';
    end if;
    if entry.user_id is null then return 'setup'; end if;
    update portfolio_security.pins
    set pin_hash = extensions.crypt(original_pin, extensions.gen_salt('bf', 10))
    where user_id = uid;
    delete from portfolio_security.unlocked_sessions where user_id = uid;
    return 'reset';
  end if;

  if action is null or action not in ('setup', 'verify', 'change') then return 'denied'; end if;
  if pin is null or pin !~ '^[0-9]{4}$' then return 'format'; end if;

  if action = 'setup' then
    if entry.user_id is not null then return 'verify'; end if;
    insert into portfolio_security.pins(user_id, pin_hash)
      values (uid, extensions.crypt(pin, extensions.gen_salt('bf', 10)));
  else
    if entry.user_id is null then return 'setup'; end if;
    if action = 'change' and not unlocked then return 'denied'; end if;
    if action = 'change' and (new_pin is null or new_pin !~ '^[0-9]{4}$') then
      return 'format';
    end if;
    if entry.locked_until > now() then return 'locked'; end if;
    if extensions.crypt(pin, entry.pin_hash) is distinct from entry.pin_hash then
      update portfolio_security.pins
      set failures = case when entry.failures >= 4 then 0 else entry.failures + 1 end,
          locked_until = case when entry.failures >= 4 then now() + interval '15 minutes' end
      where user_id = uid;
      return case when entry.failures >= 4 then 'locked' else 'incorrect' end;
    end if;
    update portfolio_security.pins
    set failures = 0, locked_until = null,
        pin_hash = case when action = 'change'
          then extensions.crypt(new_pin, extensions.gen_salt('bf', 10))
          else entry.pin_hash end
    where user_id = uid;
    if action = 'change' then
      delete from portfolio_security.unlocked_sessions where user_id = uid and session_id <> sid;
    end if;
  end if;

  insert into portfolio_security.unlocked_sessions values (sid, uid)
    on conflict (session_id) do nothing;
  return 'ok';
end;
$$;

revoke all on function public.portfolio_pin(text, text, text) from public, anon;
grant execute on function public.portfolio_pin(text, text, text) to authenticated;
commit;
