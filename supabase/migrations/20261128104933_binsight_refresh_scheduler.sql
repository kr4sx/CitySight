-- BinSight scheduled refresh without any human-handled secret.
-- A random bearer token is generated inside Postgres and stored in Supabase Vault. Only its SHA-256 hash
-- is used for verification. pg_cron + pg_net POST to the production refresh endpoint with that token.
-- Nothing here grants browser roles any access; the verifier RPC is service_role-only.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table binsight.refresh_credentials (
  id smallint primary key check (id = 1),
  token_sha256 bytea not null,
  created_at timestamptz not null default now()
);
alter table binsight.refresh_credentials enable row level security;
revoke all on binsight.refresh_credentials from public, anon, authenticated, service_role;

do $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  perform vault.create_secret(v_token, 'binsight_refresh_token', 'BinSight scheduled data refresh bearer token');
  insert into binsight.refresh_credentials(id, token_sha256) values (1, extensions.digest(v_token, 'sha256'));
end;
$$;

create function public.binsight_verify_refresh_token(p_token text) returns boolean
language sql stable security definer set search_path = pg_catalog, extensions, binsight as $$
  select p_token is not null and length(p_token) between 32 and 256 and exists (
    select from binsight.refresh_credentials where token_sha256 = extensions.digest(p_token, 'sha256'));
$$;
revoke execute on function public.binsight_verify_refresh_token(text) from public, anon, authenticated;
grant execute on function public.binsight_verify_refresh_token(text) to service_role;

-- Owner-only trigger (not exposed through PostgREST: the binsight schema is not granted to API roles).
create function binsight.trigger_refresh(p_url text) returns bigint
language plpgsql security definer set search_path = pg_catalog, extensions, binsight as $$
declare
  v_token text;
begin
  if p_url !~ '^https://[a-z0-9.-]+\.vercel\.app/api/data/refresh(\?.*)?$' then
    raise exception 'Refresh URL must be a BinSight Vercel refresh endpoint';
  end if;
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'binsight_refresh_token';
  return net.http_post(
    url := p_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_token, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 90000
  );
end;
$$;
revoke execute on function binsight.trigger_refresh(text) from public, anon, authenticated, service_role;

