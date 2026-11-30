-- Document store for the BrightPath Lead Engine (Supabase / Postgres).
-- The docs table is NOT reachable through the REST API (RLS on, no policies, no grants).
-- The app reads and writes only through SECURITY DEFINER functions that require a
-- server-only secret (STORE_SECRET). Only the secret's SHA-256 hash is stored here.
--
-- Setup: generate a secret, put it in STORE_SECRET, and replace <SHA256_OF_STORE_SECRET> with
--   python -c "import hashlib,sys;print(hashlib.sha256(sys.argv[1].encode()).hexdigest())" "$STORE_SECRET"
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.store_config (
  id int primary key default 1 check (id = 1),
  secret_sha256 text not null,
  version bigint not null default 0,
  demo_password_sha256 text,          -- set to enable the demo password gate
  seed_claimed_at timestamptz
);
insert into private.store_config (id, secret_sha256) values (1, '<SHA256_OF_STORE_SECRET>');

create table public.docs (
  col text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);
alter table public.docs enable row level security;
revoke all on public.docs from anon, authenticated;

create or replace function private.check_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or encode(extensions.digest(p_secret, 'sha256'), 'hex') <>
     (select secret_sha256 from private.store_config where id = 1) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end $$;

create or replace function public.store_version(p_secret text) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return (select version from private.store_config where id = 1);
end $$;

create or replace function public.store_load(p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return jsonb_build_object(
    'version', (select version from private.store_config where id = 1),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(d.col, d.id, d.data)) from public.docs d), '[]'::jsonb)
  );
end $$;

-- p_rows: [[col, id, data], ...]; p_deletes: [[col, id], ...]
create or replace function public.store_write(p_secret text, p_rows jsonb, p_deletes jsonb default '[]'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  perform private.check_secret(p_secret);
  insert into public.docs (col, id, data, updated_at)
    select r->>0, r->>1, r->2, now() from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
    on conflict (col, id) do update set data = excluded.data, updated_at = now();
  delete from public.docs d using jsonb_array_elements(coalesce(p_deletes, '[]'::jsonb)) k
    where d.col = k->>0 and d.id = k->>1;
  update private.store_config set version = version + 1 where id = 1 returning version into v;
  return v;
end $$;

create or replace function public.store_clear(p_secret text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  perform private.check_secret(p_secret);
  delete from public.docs where true;
  update private.store_config set version = version + 1, seed_claimed_at = null where id = 1 returning version into v;
  return v;
end $$;

-- Exactly one server instance may seed an empty store.
create or replace function public.store_claim_seed(p_secret text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare won boolean;
begin
  perform private.check_secret(p_secret);
  update private.store_config set seed_claimed_at = now()
   where id = 1 and not exists (select 1 from public.docs where col = 'meta' and id = 'seed')
     and (seed_claimed_at is null or seed_claimed_at < now() - interval '2 minutes')
  returning true into won;
  return coalesce(won, false);
end $$;

-- Demo password check (hash stored in private.store_config.demo_password_sha256).
create or replace function public.store_check_password(p_secret text, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform private.check_secret(p_secret);
  return p_password is not null and encode(extensions.digest(p_password, 'sha256'), 'hex') =
    (select demo_password_sha256 from private.store_config where id = 1);
end $$;

revoke all on function private.check_secret(text) from public, anon, authenticated;
revoke all on function public.store_version(text), public.store_load(text), public.store_write(text, jsonb, jsonb), public.store_clear(text), public.store_claim_seed(text), public.store_check_password(text, text) from public, authenticated;
grant execute on function public.store_version(text), public.store_load(text), public.store_write(text, jsonb, jsonb), public.store_clear(text), public.store_claim_seed(text), public.store_check_password(text, text) to anon;
