-- Operator verification for the migrated CitySight database. Synthetic quota events
-- exist only inside a rolled-back subtransaction. No provider or observation writes.
do $check$
declare
  at_start timestamptz := clock_timestamp();
  a float8[] := array[100.92113,13.61113,100.92213,13.61213];
  b float8[] := array[100.92313,13.61113,100.92413,13.61213];
  client text := encode(sha256(gen_random_uuid()::text::bytea),'hex');
  other_client text := encode(sha256(gen_random_uuid()::text::bytea),'hex');
  original_count integer;
  original_snapshots integer;
  r jsonb;
  token uuid;
  cached_box float8[];
begin
  if not pg_try_advisory_xact_lock(88390742) then raise exception 'Acquisition traffic is active; defer test'; end if;
  if exists(select from binsight.prepared_areas where (bbox=a or bbox=b) or
      (lease is not null and attempted_at>at_start-interval '5 minutes')) or
      exists(select from binsight.area_provider_backoffs where retry_at>at_start) or
      exists(select from binsight.area_acquisition_attempts where attempted_at>at_start-interval '10 seconds') then
    raise exception 'Active request, provider pause, cooldown or occupied probe rectangle; defer test'; end if;
  select count(*) into original_count from binsight.area_acquisition_attempts where attempted_at>at_start-interval '24 hours';
  select count(*) into original_snapshots from binsight.prepared_areas where payload is not null;
  if original_count>=49 then raise exception 'Live daily allowance in use; defer test'; end if;
  select bbox into cached_box from binsight.prepared_areas where payload is not null limit 1;
  if cached_box is null then raise exception 'No hosted snapshot for cache verification'; end if;
  begin
    r:=public.citysight_area_claim_v2(a,client);
    if r->>'state' is distinct from 'claimed' then raise exception 'Expected a granted lease'; end if;
    token:=(r->>'token')::uuid;
    r:=public.citysight_area_claim_v2(b,other_client);
    if r->>'reason' is distinct from 'busy' or (r->>'retryAfterSeconds')::int not between 1 and 10 then raise exception 'Concurrency check failed'; end if;
    if not public.citysight_area_finish_v2(a,token,null,null,'{}'::jsonb) then raise exception 'Lease completion failed'; end if;
    r:=public.citysight_area_claim_v2(a,client);
    if r->>'reason' is distinct from 'cooldown' or (r->>'retryAfterSeconds')::int not between 1 and 10 then raise exception 'Cooldown check failed'; end if;
    update binsight.area_acquisition_attempts set attempted_at=at_start-interval '11 seconds' where client_bucket=client;
    if public.citysight_area_claim(a,client)->>'state' is distinct from 'throttled' then raise exception 'Legacy safeguard failed'; end if;
    r:=public.citysight_area_claim_v2(a,client);
    if r->>'state' is distinct from 'claimed' then raise exception '10-second eligibility failed'; end if;
    if not public.citysight_area_finish_v2(a,(r->>'token')::uuid,null,null,'{"osm":62}'::jsonb) then raise exception 'Provider pause recording failed'; end if;
    r:=public.citysight_area_claim_v2(b,other_client);
    if r->>'reason' is distinct from 'provider' or r->>'provider' is distinct from 'osm' or (r->>'retryAfterSeconds')::int not between 60 and 62 then raise exception 'Provider override failed'; end if;
    if public.citysight_area_claim_v2(cached_box,client)->>'state' is distinct from 'ready' then raise exception 'Blocked cache hit'; end if;
    raise exception using errcode='ZQ001',message='Rollback ephemeral lease and backoff probes';
  exception when sqlstate 'ZQ001' then null;
  end;
  begin
    insert into binsight.area_acquisition_attempts(attempted_at,client_bucket)
      select at_start-interval '1 hour',client from generate_series(1,49-original_count);
    r:=public.citysight_area_claim_v2(a,client);
    if r->>'state' is distinct from 'claimed' then raise exception '50th project attempt refused'; end if;
    if not public.citysight_area_finish_v2(a,(r->>'token')::uuid,null,null,'{}'::jsonb) then raise exception 'Quota probe completion failed'; end if;
    update binsight.area_acquisition_attempts set attempted_at=at_start-interval '20 seconds' where client_bucket=client and attempted_at>=at_start;
    if public.citysight_area_claim_v2(b,other_client)->>'reason' is distinct from 'project_limit' then raise exception '51st project attempt accepted'; end if;
    insert into binsight.area_acquisition_attempts(attempted_at,client_bucket)
      select at_start-interval '2 hours',client from generate_series(1,original_count);
    if public.citysight_area_claim_v2(a,client)->>'reason' is distinct from 'client_limit' then raise exception '51st client attempt accepted'; end if;
    if public.citysight_area_claim_v2(cached_box,client)->>'state' is distinct from 'ready' then raise exception 'Cache hit at quota failed'; end if;
    raise exception using errcode='ZQ002',message='Rollback ephemeral quota probes';
  exception when sqlstate 'ZQ002' then null;
  end;
  if (select count(*) from binsight.area_acquisition_attempts where client_bucket in (client,other_client))<>0
    or (select count(*) from binsight.prepared_areas where payload is not null)<>original_snapshots
    or exists(select from binsight.prepared_areas where bbox=a or bbox=b) then raise exception 'Test isolation failed'; end if;
end $check$;
