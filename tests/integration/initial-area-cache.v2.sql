-- Disposable only. The shell harness has verified the original migration and
-- seeded one historical snapshot, one recent failed attempt and one active lease.
\set ON_ERROR_STOP on
do $$ begin assert current_database()='citysight_area_cache_test'; end $$;

do $$
declare name text; relation regclass; fn regprocedure; priv text;
  bb float8[]:=array[100.5,13.7,100.506,13.706]; active float8[]:=array[100.52,13.7,100.526,13.706];
begin
  assert (select count(*)=3 from binsight.prepared_areas), 'Migration changed legacy rows';
  assert (select count(*)=2 from binsight.area_acquisition_attempts), 'Recent attempts must survive upgrade';
  assert not exists(select from binsight.area_acquisition_attempts a left join binsight.prepared_areas p
    using(client_bucket,attempted_at) where p.bbox is null), 'Migration altered timestamps';
  assert public.citysight_area_claim_v2(bb,repeat('a',64))='{"state":"ready"}';
  assert public.citysight_area_read(bb)->>'snapshotId'=repeat('1',64);
  assert public.citysight_area_claim_v2(active,repeat('a',64))->>'reason'='busy';
  assert public.citysight_area_finish(active,'00000000-0000-4000-a000-000000000001',null,null);
  assert (select count(*)=2 from binsight.area_acquisition_attempts);
  foreach relation in array array['binsight.area_acquisition_attempts'::regclass,
    'binsight.area_provider_backoffs'::regclass,'binsight.prepared_areas'::regclass,'binsight.area_acquisition_guard'::regclass] loop
    assert (select relrowsecurity from pg_class where oid=relation);
    foreach name in array array['anon','authenticated','service_role'] loop
      foreach priv in array array['SELECT','UPDATE','DELETE','INSERT','TRUNCATE','REFERENCES','TRIGGER'] loop
        assert not has_table_privilege(name,relation,priv), 'Table privilege: '||name||' '||relation;
      end loop;
    end loop;
  end loop;
  foreach fn in array array['public.citysight_area_claim_v2(float8[],text)'::regprocedure,
    'public.citysight_area_finish_v2(float8[],uuid,text,text,jsonb)'::regprocedure,
    'public.citysight_area_claim(float8[],text)'::regprocedure,
    'public.citysight_area_finish(float8[],uuid,text,text)'::regprocedure] loop
    assert (select prosecdef and proconfig @> array['search_path=pg_catalog, binsight'] and
      prosrc !~* 'net\.http|request_queue|vault\.|cron\.|dblink|https?://' from pg_proc where oid=fn);
    foreach name in array array['anon','authenticated','service_role'] loop
      assert has_function_privilege(name,fn,'execute')=(name='service_role');
      assert not has_function_privilege(name,'binsight.area_acquisition_claim(float8[],text,interval)','execute');
    end loop;
  end loop;
end $$;

begin;
truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs;
do $$
declare bbox float8[]:=array[100.5,13.7,100.506,13.706]; alt float8[]:=array[100.52,13.7,100.526,13.706];
  client text:=repeat('a',64); other_client text:=repeat('b',64); id text:=repeat('c',64);
  reply jsonb; t uuid; stale uuid; invalid jsonb; denied boolean; stamp timestamptz;
begin
  -- Rejected validation, a rolled-back claim, losing a lease or failing validation
  -- on completion must not create records, spend a second attempt or publish data.
  begin perform public.citysight_area_claim_v2(bbox,'bad');
    raise exception using errcode='ZX001',message='accepted invalid bucket';
  exception when raise_exception then null; end;
  begin assert public.citysight_area_claim_v2(bbox,client)->>'state'='claimed';
    raise exception using errcode='40000',message='rollback for test';
  exception when sqlstate '40000' then null; end;
  assert not exists(select from binsight.area_acquisition_attempts);
  assert not exists(select from binsight.prepared_areas);
  reply:=public.citysight_area_claim_v2(bbox,client); t:=(reply->>'token')::uuid;
  assert t is not null;
  select attempted_at into strict stamp from binsight.area_acquisition_attempts;
  assert (select attempted_at=stamp from binsight.prepared_areas); -- same clock reading
  reply:=public.citysight_area_claim_v2(alt,other_client);
  assert reply->>'reason'='busy' and (reply->>'retryAfterSeconds')::integer between 9 and 10;
  assert public.citysight_area_claim(alt,other_client)='{"state":"throttled"}', 'Legacy shape';
  assert not public.citysight_area_finish_v2(alt,t,id,'eA==','{"traffy":30}');
  assert not public.citysight_area_finish_v2(bbox,gen_random_uuid(),null,null,'{"osm":30}');
  assert not exists(select from binsight.area_provider_backoffs);
  foreach invalid in array array['null','[]','{"other":3}','{"osm":0}','{"osm":-1}',
    '{"osm":true}','{"osm":"1"}','{"osm":1.1}','{"osm":2147483648}']::jsonb[] loop
    denied:=false;
    begin perform public.citysight_area_finish_v2(bbox,t,null,null,invalid);
    exception when others then denied:=true; end;
    assert denied, 'Invalid provider backoff accepted';
  end loop;
  begin
    assert public.citysight_area_finish_v2(bbox,t,id,'eA==','{"traffy":300,"osm":15}');
    raise exception using errcode='40000',message='rollback for test';
  exception when sqlstate '40000' then null; end;
  assert public.citysight_area_read(bbox) is null;
  assert not exists(select from binsight.area_provider_backoffs);
  assert public.citysight_area_finish(bbox,t,null,null);
  reply:=public.citysight_area_claim_v2(bbox,client);
  assert reply->>'reason'='cooldown' and (reply->>'retryAfterSeconds')::integer between 9 and 10;
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '9.1 seconds';
  reply:=public.citysight_area_claim_v2(bbox,client);
  assert reply->>'reason'='cooldown' and (reply->>'retryAfterSeconds')::integer=1;
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '10 seconds';
  stale:=t;
  assert public.citysight_area_claim(bbox,client)='{"state":"throttled"}', 'Legacy retains 90-second floor';
  t:=(public.citysight_area_claim_v2(bbox,client)->>'token')::uuid;
  assert t is not null and t<>stale;
  assert (select count(*)=2 from binsight.area_acquisition_attempts), 'Failed retry still spends quota';
  assert not public.citysight_area_finish_v2(bbox,stale,null,null,'{"osm":99}');
  assert public.citysight_area_finish_v2(bbox,t,id,'eA==','{"traffy":2147483647,"osm":60}');
  reply:=public.citysight_area_claim_v2(alt,other_client);
  assert reply->>'reason'='provider' and reply->>'provider'='traffy'
    and (reply->>'retryAfterSeconds')::integer between 2147483646 and 2147483647;
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '91 seconds';
  assert public.citysight_area_claim(alt,other_client)='{"state":"throttled"}', 'Legacy cannot bypass provider pause';
  assert public.citysight_area_claim_v2(bbox,other_client)='{"state":"ready"}', 'Partial-provider cache hit';
  assert public.citysight_area_claim(bbox,client)='{"state":"ready"}';
  assert (select count(*)=2 from binsight.area_acquisition_attempts);
  assert not public.citysight_area_finish_v2(bbox,t,id,'eQ==','{}');
  assert public.citysight_area_read(bbox)->>'payload'='eA==';

  update binsight.area_provider_backoffs set retry_at=clock_timestamp() where provider='traffy';
  reply:=public.citysight_area_claim_v2(alt,client);
  assert reply->>'reason'='provider' and reply->>'provider'='osm';
  update binsight.area_provider_backoffs set retry_at=clock_timestamp() where provider='osm';
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '10 seconds';
  t:=(public.citysight_area_claim_v2(alt,client)->>'token')::uuid;
  assert public.citysight_area_finish_v2(alt,t,null,null,'{"osm":10}'), 'Failed request also records Retry-After';
  assert public.citysight_area_claim_v2(alt,client)->>'reason'='provider';
end $$;
rollback;

begin;
truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs;
do $$
declare bb float8[]:=array[100.5,13.7,100.506,13.706]; client text:=repeat('a',64);
  other_client text:=repeat('b',64); reply jsonb; t uuid; now_at timestamptz:=clock_timestamp();
begin
  insert into binsight.area_acquisition_attempts
    select now_at-interval '30 minutes'-i*interval '20 seconds',client from generate_series(1,48)i;
  insert into binsight.area_acquisition_attempts values(now_at-interval '24 hours'+interval '45 seconds',client),
    (now_at-interval '24 hours',client);
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '89 seconds'
    where attempted_at=now_at-interval '30 minutes'-interval '20 seconds';
  assert public.citysight_area_claim(bb,client)='{"state":"throttled"}', 'Legacy still waits at 89 seconds';
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '90 seconds'
    where attempted_at>now_at-interval '10 minutes';
  t:=(public.citysight_area_claim(bb,client)->>'token')::uuid;
  assert t is not null, 'Admission of the 50th eligible attempt at the 90-second legacy boundary';
  assert public.citysight_area_finish(bb,t,null,null);
  assert (select count(*)=50 from binsight.area_acquisition_attempts), 'Expired exactly 24h row pruned';
  update binsight.area_acquisition_attempts set attempted_at=now_at-interval '10 seconds' where attempted_at>=now_at;
  reply:=public.citysight_area_claim_v2(bb,client);
  assert reply->>'reason'='client_limit' and (reply->>'retryAfterSeconds')::int between 44 and 45;
  reply:=public.citysight_area_claim_v2(bb,other_client);
  assert reply->>'reason'='project_limit' and (reply->>'retryAfterSeconds')::int between 44 and 45;
  assert public.citysight_area_claim(bb,other_client)='{"state":"throttled"}';
  update binsight.area_acquisition_attempts set attempted_at=now_at-interval '24 hours' where attempted_at<now_at-interval '23 hours';
  t:=(public.citysight_area_claim_v2(bb,other_client)->>'token')::uuid;
  assert t is not null;
  -- An expired abandoned lease is spent, permits reselection after five minutes
  -- and can never finish or impose a provider backoff after its replacement.
  update binsight.prepared_areas set attempted_at=clock_timestamp()-interval '5 minutes';
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '5 minutes';
  assert not public.citysight_area_finish_v2(bb,t,null,null,'{"osm":99}');
  delete from binsight.area_acquisition_attempts where client_bucket=client;
  assert public.citysight_area_claim_v2(bb,other_client)->>'state'='claimed';
  assert not public.citysight_area_finish_v2(bb,t,null,null,'{"osm":99}');
  assert not exists(select from binsight.area_provider_backoffs);
end $$;
rollback;

begin;
truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs;
do $$
declare bb float8[]:=array[100.5,13.7,100.506,13.706]; alt float8[]:=array[100.52,13.7,100.526,13.706];
  client text:=repeat('a',64); id text:=repeat('9',64); blob bytea:=decode(repeat('ab',655360),'hex'); t uuid; failed boolean;
begin
  insert into binsight.prepared_areas(bbox,client_bucket,snapshot_id,payload)
    select array[100.6+i*0.0001,13.7,100.606+i*0.0001,13.706],client,id,blob from generate_series(1,152)i;
  insert into binsight.prepared_areas(bbox,client_bucket,snapshot_id,payload)
    values(alt,client,id,substring(blob for 393217));
  assert public.citysight_area_claim_v2(bb,client)='{"state":"throttled","reason":"storage"}', 'One byte short of reservation';
  update binsight.prepared_areas set payload=substring(payload for 393216) where bbox=alt;
  t:=(public.citysight_area_claim_v2(bb,client)->>'token')::uuid;
  assert t is not null;
  failed:=false;
  begin perform public.citysight_area_finish_v2(bb,t,id,replace(encode(blob||decode('00','hex'),'base64'),chr(10),''),'{}');
  exception when others then failed:=true; end;
  assert failed, 'Denied 640 KiB plus one byte';
  assert public.citysight_area_finish_v2(bb,t,id,replace(encode(blob,'base64'),chr(10),''),'{}');
  assert (select sum(octet_length(payload))=100663296 from binsight.prepared_areas);
  assert public.citysight_area_claim_v2(alt,client)='{"state":"ready"}', 'Hits free at byte limit';
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '10 seconds';
  assert public.citysight_area_claim_v2(array[100.55,13.7,100.556,13.706]::float8[],client)->>'reason'='storage';
  truncate binsight.prepared_areas, binsight.area_acquisition_attempts;
  insert into binsight.prepared_areas(bbox,client_bucket,snapshot_id,payload)
    select array[100.6+i*0.0001,13.7,100.606+i*0.0001,13.706],client,id,decode('01','hex') from generate_series(1,255)i;
  t:=(public.citysight_area_claim_v2(bb,client)->>'token')::uuid;
  assert t is not null and public.citysight_area_finish_v2(bb,t,id,'AQ==','{}');
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '10 seconds';
  assert public.citysight_area_claim_v2(alt,client)='{"state":"throttled","reason":"snapshot_limit"}';
  assert public.citysight_area_claim_v2(bb,client)='{"state":"ready"}';
  assert (select count(*)=256 from binsight.prepared_areas);
end $$;
rollback;

-- Measure the real database size. EXTERNAL prevents PostgreSQL from shrinking
-- the disposable filler via TOAST compression. It exists only in this rollback.
begin;
truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs;
create unlogged table public.area_quota_storage_test (payload bytea);
alter table public.area_quota_storage_test alter column payload set storage external;
do $$
declare bb float8[]:=array[100.5,13.7,100.506,13.706]; alt float8[]:=array[100.52,13.7,100.526,13.706];
  client text:=repeat('a',64); t uuid; size_before bigint; size_after bigint;
begin
  t:=(public.citysight_area_claim_v2(bb,client)->>'token')::uuid;
  assert t is not null;
  size_before:=pg_database_size(current_database());
  insert into public.area_quota_storage_test select decode(repeat('ab',1048576),'hex')
    from generate_series(1,ceil((400000000-size_before)/1048576.0)::int);
  size_after:=pg_database_size(current_database());
  assert size_after>=400000000, 'Disposable real database guard was not reached';
  assert not public.citysight_area_finish_v2(bb,t,repeat('a',64),'AQ==','{"traffy":10}');
  assert public.citysight_area_read(bb) is null;
  assert (select lease is null from binsight.prepared_areas);
  assert public.citysight_area_claim_v2(alt,client)->>'reason'='provider';
  update binsight.area_acquisition_attempts set attempted_at=clock_timestamp()-interval '90 seconds';
  update binsight.area_provider_backoffs set retry_at=clock_timestamp();
  assert public.citysight_area_claim_v2(alt,client)='{"state":"throttled","reason":"storage"}';
  assert public.citysight_area_claim(alt,client)='{"state":"throttled"}';
  raise notice 'Disposable database quota tested from % to % actual bytes',size_before,size_after;
end $$;
rollback;

-- Concurrent transactions from two independently connected service sessions.
-- They race a legacy and a versioned claim on different rectangles.
truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs;
select dblink_connect('quota_a','dbname=citysight_area_cache_test');
select dblink_connect('quota_b','dbname=citysight_area_cache_test');
do $$
declare r jsonb; t uuid;
begin
  perform dblink_exec('quota_a','set role service_role');
  perform dblink_exec('quota_b','set role service_role');
  perform dblink_exec('quota_a','begin');
  select reply into r from dblink('quota_a',$q$select public.citysight_area_claim(
    array[100.51,13.75,100.516,13.756]::float8[],repeat('a',64))$q$) as x(reply jsonb);
  t:=(r->>'token')::uuid;
  assert t is not null;
  assert dblink_send_query('quota_b',$q$select public.citysight_area_claim_v2(
    array[100.52,13.75,100.526,13.756]::float8[],repeat('b',64))$q$)=1;
  perform pg_sleep(0.1);
  assert dblink_is_busy('quota_b')=1;
  perform dblink_exec('quota_a','commit');
  select reply into r from dblink_get_result('quota_b') as x(reply jsonb);
  assert r->>'reason'='busy' and (r->>'retryAfterSeconds')::integer between 1 and 10;
  perform * from dblink_get_result('quota_b') as x(reply jsonb);
  assert (select count(*)=1 from binsight.area_acquisition_attempts);
  -- B can see A's partial-provider backoff only after A atomically publishes.
  perform dblink_exec('quota_a','begin');
  select jsonb_build_object('ok',ok) into r from dblink('quota_a',format($q$select public.citysight_area_finish_v2(
    array[100.51,13.75,100.516,13.756]::float8[],%L,repeat('a',64),'AQ==','{"traffy":30}')$q$,t)) as x(ok boolean);
  assert (r->>'ok')::boolean;
  assert dblink_send_query('quota_b',$q$select public.citysight_area_claim_v2(
    array[100.52,13.75,100.526,13.756]::float8[],repeat('b',64))$q$)=1;
  perform pg_sleep(0.1);
  assert dblink_is_busy('quota_b')=1;
  perform dblink_exec('quota_a','commit');
  select reply into r from dblink_get_result('quota_b') as x(reply jsonb);
  assert r->>'reason'='provider' and r->>'provider'='traffy';
  assert (select count(*)=1 from binsight.prepared_areas where payload is not null);
  assert (select count(*)=1 from binsight.area_acquisition_attempts);
  assert not exists(select from binsight.observations);
  assert not exists(select from binsight.source_fetches);
end $$;
-- READ COMMITTED handled both races above. Also exercise a stale transaction
-- snapshot to establish that a caller cannot obtain two leases at a higher
-- isolation level, even when its snapshot predates another commit.
truncate binsight.area_acquisition_attempts,binsight.prepared_areas,binsight.area_provider_backoffs;
do $$
declare r jsonb; denied boolean:=false;
begin
  perform dblink_exec('quota_a','begin isolation level repeatable read');
  perform * from dblink('quota_a',$q$select public.citysight_area_read(
    array[100.51,13.75,100.516,13.756]::float8[])$q$) as x(reply jsonb);
  perform * from dblink_get_result('quota_b') as x(reply jsonb);
  select reply into r from dblink('quota_b',$q$select public.citysight_area_claim_v2(
    array[100.51,13.75,100.516,13.756]::float8[],repeat('b',64))$q$) as x(reply jsonb);
  assert r->>'state'='claimed';
  begin
    perform * from dblink('quota_a',$q$select public.citysight_area_claim_v2(
      array[100.52,13.75,100.526,13.756]::float8[],repeat('a',64))$q$) as x(reply jsonb);
  exception when serialization_failure then denied:=true; end;
  assert denied, 'Stale transaction cannot admit a conflicting reservation';
  perform dblink_exec('quota_a','rollback');
  assert (select count(*)=1 from binsight.area_acquisition_attempts);
  assert (select count(*)=1 from binsight.prepared_areas where lease is not null);
end $$;
select dblink_disconnect('quota_a'),dblink_disconnect('quota_b');
