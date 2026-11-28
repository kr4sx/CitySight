-- Read-only checks on the prepared database. No refresh requests or token output.
begin read only;
do $$
begin
  assert (select count(*)=5 from pg_extension where extname in ('postgis','pgcrypto','supabase_vault','pg_cron','pg_net'));
  assert (select count(*)=1 from binsight.refresh_credentials where octet_length(token_sha256)=32);
  assert (select count(*)=1 from vault.secrets where name='binsight_refresh_token');
  assert not has_function_privilege('anon','public.binsight_verify_refresh_token(text)','execute');
  assert has_function_privilege('service_role','public.binsight_verify_refresh_token(text)','execute');
  assert not has_function_privilege('service_role','binsight.trigger_refresh(text)','execute');
  assert not public.binsight_verify_refresh_token(repeat('invalid',8));
  assert not has_table_privilege('authenticated','binsight.refresh_credentials','select');
end;
$$;
rollback;
