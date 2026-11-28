\set ON_ERROR_STOP on
create extension dblink;
do $$
declare r text; fn regprocedure;
begin
  foreach r in array array['anon','authenticated','service_role'] loop
    assert not has_schema_privilege(r,'citysight_assistant','USAGE');
    assert not has_table_privilege(r,'citysight_assistant.operations','SELECT,INSERT,UPDATE,DELETE');
    foreach fn in array array[
      'public.citysight_assistant_reserve(text,uuid,text,uuid,uuid,integer,integer,integer)'::regprocedure,
      'public.citysight_assistant_finish(text,uuid,bigint,bigint)'::regprocedure,
      'public.citysight_assistant_consume(uuid,uuid,timestamptz)'::regprocedure,
      'public.citysight_assistant_usage()'::regprocedure] loop
      assert has_function_privilege(r,fn,'EXECUTE') = (r='service_role');
    end loop;
  end loop;
  assert (select bool_and(relrowsecurity) from pg_class where relnamespace='citysight_assistant'::regnamespace and relkind='r');
end $$;

set role service_role;
do $$
declare s uuid:=gen_random_uuid(); turn uuid:=gen_random_uuid(); id uuid:=gen_random_uuid(); nextid uuid; act uuid:=gen_random_uuid(); c text:=repeat('a',64); i integer;
begin
  assert (public.citysight_assistant_reserve('call',s,c,turn,id,32769,450,1)->>'reason')='invalid';
  assert (public.citysight_assistant_reserve('call',s,c,turn,id,1,451,1)->>'reason')='invalid';
  assert (public.citysight_assistant_reserve('call',s,c,turn,id,2000,450,1)->>'ok')::boolean;
  assert (public.citysight_assistant_usage()->>'accountedNanoUSD')::bigint=419750400;
  assert public.citysight_assistant_reserve('call',s,c,turn,id,2000,450,1)->>'reason'='replay';
  assert public.citysight_assistant_reserve('call',s,c,turn,gen_random_uuid(),1,1,1)->>'reason'='concurrency';
  perform public.citysight_assistant_finish('call',id,null,100);
  assert (public.citysight_assistant_usage()->>'unresolvedNanoUSD')::bigint=419750400;
  assert public.citysight_assistant_reserve('call',s,c,turn,gen_random_uuid(),1,1,1)->>'reason'='concurrency';
  perform public.citysight_assistant_finish('call',id,1024,100);
  perform public.citysight_assistant_finish('call',id,1024,100);
  perform public.citysight_assistant_finish('call',id,null,null);
  assert (public.citysight_assistant_usage()->>'settledNanoUSD')::bigint=569600;
  assert (public.citysight_assistant_consume(s,act,now()+interval '9 minutes')->>'ok')::boolean;
  assert public.citysight_assistant_consume(s,act,now()+interval '9 minutes')->>'reason'='replay';
  assert public.citysight_assistant_consume(s,gen_random_uuid(),now()-interval '1 second')->>'reason'='expired';
  assert public.citysight_assistant_consume(s,gen_random_uuid(),now()+interval '1 day')->>'reason'='expired';
  for i in 2..8 loop
    nextid:=gen_random_uuid();
    assert (public.citysight_assistant_reserve('call',s,c,turn,nextid,1,1,1)->>'ok')::boolean;
    perform public.citysight_assistant_finish('call',nextid,1,1);
  end loop;
  assert public.citysight_assistant_reserve('call',s,c,turn,gen_random_uuid(),1,1,1)->>'reason'='turn_limit';
  for i in 1..4 loop
    nextid:=gen_random_uuid();
    assert (public.citysight_assistant_reserve('call',s,c,gen_random_uuid(),nextid,1,1,1)->>'ok')::boolean;
    perform public.citysight_assistant_finish('call',nextid,1,1);
  end loop;
  assert public.citysight_assistant_reserve('call',s,c,gen_random_uuid(),gen_random_uuid(),1,1,1)->>'reason'='rate';
  id:=gen_random_uuid();nextid:=gen_random_uuid();
  assert (public.citysight_assistant_reserve('work',s,c,turn,id,0,0,8)->>'ok')::boolean;
  assert (public.citysight_assistant_reserve('work',s,c,turn,nextid,0,0,8)->>'ok')::boolean;
  assert public.citysight_assistant_reserve('work',s,c,turn,gen_random_uuid(),0,0,8)->>'reason'='concurrency';
  perform public.citysight_assistant_finish('work',id,null,null);
  perform public.citysight_assistant_finish('work',nextid,null,null);
  for i in 1..2 loop
    id:=gen_random_uuid();
    assert (public.citysight_assistant_reserve('work',s,c,turn,id,0,0,8)->>'ok')::boolean;
    perform public.citysight_assistant_finish('work',id,null,null);
  end loop;
  assert public.citysight_assistant_reserve('work',s,c,turn,gen_random_uuid(),0,0,1)->>'reason'='work_limit';
  assert public.citysight_assistant_reserve('work',s,c,turn,gen_random_uuid(),0,0,9)->>'reason'='invalid';
end $$;
reset role;

-- Rotating the session alone cannot evade client concurrency. Independent
-- clients are still subject to the global limit even on different server hosts.
truncate citysight_assistant.operations;
do $$declare i integer; id uuid; client text; begin
  for i in 1..5 loop
    id:=gen_random_uuid();
    client:=case when i<=2 then repeat('1',64) else repeat(i::text,64) end;
    assert (public.citysight_assistant_reserve('call',gen_random_uuid(),client,gen_random_uuid(),id,100,50,1)->>'ok')::boolean;
    if i=2 then
      assert public.citysight_assistant_reserve('call',gen_random_uuid(),client,gen_random_uuid(),gen_random_uuid(),100,50,1)->>'reason'='concurrency';
    end if;
  end loop;
  assert public.citysight_assistant_reserve('call',gen_random_uuid(),repeat('9',64),gen_random_uuid(),gen_random_uuid(),100,50,1)->>'reason'='concurrency';
end$$;
-- Simulate ten earlier complete network timeouts whose concurrency leases have
-- elapsed. Their full cost still counts. Only one more call can fit.
truncate citysight_assistant.operations;
do $$
declare id uuid; i integer;
begin
  for i in 1..10 loop
    id:=gen_random_uuid();
    assert (public.citysight_assistant_reserve('call',gen_random_uuid(),repeat('f',64),gen_random_uuid(),id,512,450,1)->>'ok')::boolean;
    perform public.citysight_assistant_finish('call',id,null,null);
    update citysight_assistant.operations set created_at=now()-interval '1 day',lease_until=now()-interval '23 hours' where request_id=id;
  end loop;
end $$;
select dblink_connect('contender','dbname='||current_database());
begin;
select public.citysight_assistant_reserve('call',gen_random_uuid(),repeat('b',64),gen_random_uuid(),gen_random_uuid(),512,450,1);
select dblink_send_query('contender',
  $$select public.citysight_assistant_reserve('call',gen_random_uuid(),repeat('c',64),gen_random_uuid(),gen_random_uuid(),512,450,1)$$);
select pg_sleep(0.1);
do $$begin assert dblink_is_busy('contender')=1; end$$;
commit;
do $$declare result jsonb; begin
  select payload into result from dblink_get_result('contender') as t(payload jsonb);
  assert result->>'reason'='budget';
  assert (public.citysight_assistant_usage()->>'accountedNanoUSD')::bigint=4617254400;
  assert (public.citysight_assistant_usage()->>'modelCalls')::integer=11;
end$$;
select dblink_disconnect('contender');

-- Protocol violations never credit a surplus back to the budget. All further
-- model calls stop until independently reviewed by an infrastructure operator.
do $$declare id uuid; begin
  select request_id into id from citysight_assistant.operations limit 1;
  assert public.citysight_assistant_finish('call',id,1047577,450)->>'reason'='pricing_review';
  assert (public.citysight_assistant_usage()->>'anomalousCalls')::integer=1;
  assert (public.citysight_assistant_usage()->>'accountedNanoUSD')::bigint=4617254800;
  assert public.citysight_assistant_reserve('call',gen_random_uuid(),repeat('b',64),gen_random_uuid(),gen_random_uuid(),1,1,1)->>'reason'='pricing_review';
end$$;

-- Unknown tariff/model is a persistent stop even when no usage was returned.
truncate citysight_assistant.operations;
update citysight_assistant.guard set pricing_review_required=false;
do $$declare id uuid:=gen_random_uuid(); begin
  perform public.citysight_assistant_reserve('call',gen_random_uuid(),repeat('9',64),gen_random_uuid(),id,100,450,1);
  assert (public.citysight_assistant_finish('pricing_review',id,null,null)->>'ok')::boolean;
  perform public.citysight_assistant_finish('call',id,null,null);
  assert (public.citysight_assistant_usage()->>'unresolvedNanoUSD')::bigint=419750400;
  assert (public.citysight_assistant_usage()->>'pricingReviewRequired')::boolean;
end$$;
