-- Execute as the authorized migration owner after the scheduler migration.
-- Verification stays inside the database. No jobs or requests are queued.
\set ON_ERROR_STOP on
do $test$
declare
  token text;
begin
  if exists (
    select from (values ('anon'),('authenticated'),('service_role')) roles(name)
    where has_table_privilege(name,'net.http_request_queue','select')
       or has_table_privilege(name,'net.http_request_queue','update')
       or has_table_privilege(name,'net.http_request_queue','delete')
  ) then raise exception 'Refresh queue accessible to API roles'; end if;
  if has_function_privilege('anon','public.binsight_verify_refresh_token(text)','execute')
     or has_function_privilege('authenticated','public.binsight_verify_refresh_token(text)','execute')
     or not has_function_privilege('service_role','public.binsight_verify_refresh_token(text)','execute')
     or has_function_privilege('service_role','binsight.trigger_refresh(text)','execute')
     or has_table_privilege('anon','binsight.refresh_credentials','select') then
    raise exception 'Incorrect scheduler privileges';
  end if;
  select decrypted_secret into strict token from vault.decrypted_secrets where name='binsight_refresh_token';
  if length(token)<>64 or not public.binsight_verify_refresh_token(token)
     or public.binsight_verify_refresh_token(repeat('x',64))
     or public.binsight_verify_refresh_token(null) then
    raise exception 'Vault verifier mismatch';
  end if;
  if not exists(select from pg_class where oid='binsight.refresh_credentials'::regclass and relrowsecurity) then
    raise exception 'Credential table RLS missing';
  end if;
end;
$test$;
