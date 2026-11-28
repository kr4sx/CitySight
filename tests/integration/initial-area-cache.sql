-- Disposable database only. Run after the data and initial-area-cache migrations.
-- Requires pg_catalog's standard PL/pgSQL and the contrib dblink extension for separate sessions.
\set ON_ERROR_STOP on
do $$ begin
  assert current_database()='citysight_area_cache_test', 'Create a new, dedicated disposable database';
  assert not exists (select from binsight.prepared_areas), 'Start with an empty test cache';
end $$;

begin;
do $$
declare role_name text; fn regprocedure; priv text;
begin
  assert (select relrowsecurity from pg_class where oid='binsight.prepared_areas'::regclass);
  foreach role_name in array array['anon','authenticated','service_role'] loop
    foreach priv in array array['select','insert','update','delete','truncate','references','trigger'] loop
      assert not has_table_privilege(role_name,'binsight.prepared_areas',priv), 'Direct cache privilege';
    end loop;
    foreach fn in array array['public.citysight_area_claim(double precision[],text)'::regprocedure,
      'public.citysight_area_read(double precision[])'::regprocedure,
      'public.citysight_area_finish(double precision[],uuid,text,text)'::regprocedure] loop
      assert has_function_privilege(role_name,fn,'execute') = (role_name='service_role'), 'Wrong effective RPC grant';
      assert (select prosecdef and proconfig @> array['search_path=pg_catalog, binsight']
        and prosrc !~* 'net\.http|request_queue|vault\.|cron\.|dblink|https?://'
        from pg_proc where oid=fn), 'Review definer, dependencies and search path';
    end loop;
  end loop;
  assert not exists (select from pg_trigger where tgrelid='binsight.prepared_areas'::regclass and not tgisinternal);
end $$;

set local role service_role;
do $$
declare bb double precision[]:=array[100.5,13.7,100.506,13.706]; alt double precision[]:=array[100.52,13.7,100.526,13.706];
        t uuid; reply jsonb; client text:=repeat('a',64); id text:=repeat('1',64); blob text:='YWJj';
        refused boolean;
begin
  assert public.citysight_area_read(bb) is null;
  reply:=public.citysight_area_claim(bb,client);
  assert reply->>'state'='claimed'; t:=(reply->>'token')::uuid; assert t is not null;
  assert public.citysight_area_claim(bb,client)='{"state":"throttled"}';
  assert not public.citysight_area_finish(bb,gen_random_uuid(),id,blob);
  assert not public.citysight_area_finish(alt,t,id,blob);
  foreach blob in array array['','W=!!', replace(encode(decode(repeat('ab',655361),'hex'),'base64'),chr(10),'')] loop
    refused:=false;
    begin perform public.citysight_area_finish(bb,t,id,blob);
    exception when others then refused:=true; end;
    assert refused, 'Empty, malformed or oversized payload accepted';
    assert public.citysight_area_read(bb) is null;
  end loop;
  blob:='YWJj';
  refused:=false;
  begin perform public.citysight_area_finish(bb,t,null,blob);
  exception when others then refused:=true; end;
  assert refused, 'Missing identity accepted';
  -- A failed transaction does not consume the lease or publish a partial payload.
  begin
    assert public.citysight_area_finish(bb,t,id,blob);
    raise exception using errcode='40000',message='simulated acquisition failure';
  exception when sqlstate '40000' then null; end;
  assert public.citysight_area_read(bb) is null;
  assert public.citysight_area_finish(bb,t,id,blob);
  assert public.citysight_area_read(bb)=jsonb_build_object('snapshotId',id,'payload',blob);
  assert public.citysight_area_claim(bb,client)='{"state":"ready"}';
  assert public.citysight_area_claim(alt,repeat('f',64))->>'state'='throttled','Global 90 s cooldown';
  assert not public.citysight_area_finish(bb,t,repeat('2',64),'eA==');
  assert not public.citysight_area_finish(bb,t,null,null);
  assert public.citysight_area_read(bb)->>'snapshotId'=id;
end $$;
reset role;

do $$
declare bb double precision[]:=array[100.501,13.7,100.507,13.706]; client text:=repeat('b',64); token uuid;
        invalid double precision[]; refused boolean; blob bytea:=decode(repeat('ab',655360),'hex');
begin
  -- Simulate previous attempt ages between transactions without waiting 24 hours.
  update binsight.prepared_areas set attempted_at=clock_timestamp()-interval '25 hours';
  token:=(public.citysight_area_claim(bb,client)->>'token')::uuid;
  assert token is not null;
  update binsight.prepared_areas set attempted_at=clock_timestamp()-interval '3 minutes' where bbox=bb;
  assert public.citysight_area_claim(array[100.55,13.7,100.556,13.706]::float8[],repeat('f',64))->>'state'='throttled','Global active lease';
  update binsight.prepared_areas set attempted_at=clock_timestamp()-interval '6 minutes' where bbox=bb;
  assert not public.citysight_area_finish(bb,token,repeat('4',64),'YWJj');
  assert public.citysight_area_read(bb) is null;
  assert public.citysight_area_claim(bb,client)->>'state'='throttled';
  update binsight.prepared_areas set attempted_at=clock_timestamp()-interval '25 hours' where bbox=bb;
  token:=(public.citysight_area_claim(bb,client)->>'token')::uuid; assert token is not null;
  assert public.citysight_area_finish(bb,token,null,null);
  assert public.citysight_area_read(bb) is null;
  assert public.citysight_area_claim(bb,client)->>'state'='throttled';
  update binsight.prepared_areas set attempted_at=clock_timestamp()-interval '25 hours' where bbox=bb;
  token:=(public.citysight_area_claim(bb,client)->>'token')::uuid;
  assert public.citysight_area_finish(bb,token,repeat('e',64),replace(encode(blob,'base64'),chr(10),''));
  assert octet_length(decode(public.citysight_area_read(bb)->>'payload','base64'))=655360;
  foreach invalid slice 1 in array array[
    array[100.500,13.7,100.6,13.706],array[101.0,13.7,101.006,13.706],
    array[100.500,13.7,100.501,'NaN'::double precision],array[100.5,13.7,100.5,13.706]] loop
    refused:=false;
    begin perform public.citysight_area_claim(invalid,client); exception when others then refused:=true; end;
    assert refused;
  end loop;
  refused:=false;
  begin perform public.citysight_area_claim(bb,'not-a-digest'); exception when others then refused:=true; end;
  assert refused;
  delete from binsight.prepared_areas;
  insert into binsight.prepared_areas(bbox,client_bucket,attempted_at)
    select array[100.53+i*0.001,13.7,100.536+i*0.001,13.706],client,clock_timestamp()-interval '3 hours'
    from generate_series(1,2) i;
  assert public.citysight_area_claim(bb,client)->>'state'='throttled';
  insert into binsight.prepared_areas(bbox,client_bucket,attempted_at)
    select array[100.54+i*0.001,13.7,100.546+i*0.001,13.706],repeat('c',64),clock_timestamp()-interval '3 hours'
    from generate_series(1,4) i;
  assert public.citysight_area_claim(bb,repeat('d',64))->>'state'='throttled';
  delete from binsight.prepared_areas;
  insert into binsight.prepared_areas(bbox,client_bucket,attempted_at,snapshot_id,payload)
    select array[100.6+i*0.001,13.7,100.606+i*0.001,13.706],client,clock_timestamp()-interval '2 days',repeat('0',64),blob
    from generate_series(1,25) i;
  assert public.citysight_area_claim(bb,client)->>'state'='throttled','Compressed storage quota';
  delete from binsight.prepared_areas;
  insert into binsight.prepared_areas(bbox,client_bucket,attempted_at,snapshot_id,payload)
    select array[100.6+i*0.001,13.7,100.606+i*0.001,13.706],client,clock_timestamp()-interval '2 days',
      repeat('0',64),decode('01','hex') from generate_series(1,64) i;
  assert public.citysight_area_claim(bb,client)->>'state'='throttled','Persistent row limit';
end $$;
rollback;

-- A's transaction holds the quota lock on rectangle A; B requests a DIFFERENT rectangle.
-- Do not expose or log the granted token.
select dblink_connect('claim_a', 'dbname=citysight_area_cache_test');
select dblink_connect('claim_b', 'dbname=citysight_area_cache_test');
do $$
declare first_state text; second_state text;
begin
  perform dblink_exec('claim_a','begin');
  select state into first_state from dblink('claim_a',$q$select public.citysight_area_claim(
    array[100.53,13.75,100.536,13.756]::float8[],repeat('a',64))->>'state'$q$) as t(state text);
  assert first_state='claimed';
  assert dblink_send_query('claim_b',$q$select public.citysight_area_claim(
    array[100.54,13.75,100.546,13.756]::float8[],repeat('b',64))->>'state'$q$)=1;
  perform pg_sleep(0.1);
  assert dblink_is_busy('claim_b')=1;
  perform dblink_exec('claim_a','commit');
  select state into second_state from dblink_get_result('claim_b') as t(state text);
  assert second_state='throttled';
  assert (select count(*)=1 from binsight.prepared_areas);
  assert (select count(*)=0 from binsight.observations);
  assert (select count(*)=0 from binsight.source_fetches);
end $$;
select dblink_disconnect('claim_a'), dblink_disconnect('claim_b');
delete from binsight.prepared_areas;
