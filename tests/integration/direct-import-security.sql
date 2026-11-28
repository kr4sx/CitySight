-- Hosted owner session, read-only assertions for the public snapshot release.
-- The separate scheduler.sql gate is still required before any future use of pg_net.
do $checks$
declare
  role_name text;
begin
  assert not exists (select from net.http_request_queue), 'Queued HTTP requests require review';
  assert not exists (select from cron.job where active), 'Review active jobs before this release';
  assert not exists (select from pg_publication_tables where schemaname='net'), 'Network schema published';
  assert not exists (select from pg_extension where extname='pg_graphql'), 'Reassess GraphQL schema access';
  assert (select bool_and(relrowsecurity) from pg_class
          where relnamespace='binsight'::regnamespace and relkind in ('r','p')), 'Missing application RLS';
  assert (select not prosecdef and prosrc not ilike '%vault%' and prosrc not ilike '%net.http%'
          and prosrc ilike '%raise exception%' from pg_proc
          where oid='binsight.trigger_refresh(text)'::regprocedure), 'Network refresh is not disarmed';
  assert not exists (
    select from pg_trigger t join pg_proc p on p.oid=t.tgfoid
    where not t.tgisinternal and p.prosrc ~* 'net\.http|http_request_queue|trigger_refresh'
  ), 'Review outbound database triggers';
  foreach role_name in array array['anon','authenticated'] loop
    assert not (select rolcanlogin from pg_roles where rolname=role_name), 'Public role permits SQL login';
    assert not has_schema_privilege(role_name,'binsight','usage'), 'Private schema accessible';
    assert not has_schema_privilege(role_name,'vault','usage'), 'Vault accessible';
    assert not has_table_privilege(role_name,'binsight.refresh_credentials','select'), 'Credential hash accessible';
    assert not has_function_privilege(role_name,'binsight.trigger_refresh(text)','execute'), 'Network RPC accessible';
    assert not exists (
      select from pg_proc p where p.pronamespace='public'::regnamespace
      and has_function_privilege(role_name,p.oid,'execute')
    ), 'Review browser-callable public functions';
  end loop;
end;
$checks$;
