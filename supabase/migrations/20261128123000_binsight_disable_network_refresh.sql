-- The pilot imports directly. Even an accidental owner or cron call must not
-- put a Vault credential in the managed pg_net queue.
create or replace function binsight.trigger_refresh(p_url text) returns bigint
language plpgsql security invoker set search_path = pg_catalog as $$
begin
  raise exception 'Network refresh is disabled for the direct-import release'
    using errcode = '55000';
end;
$$;
revoke all on function binsight.trigger_refresh(text) from public, anon, authenticated, service_role;
