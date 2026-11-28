-- Disposable database owner only. All fixture writes roll back.
\set ON_ERROR_STOP on
begin;
do $test$
declare
 b float8[] := array[100.527,13.738,100.542,13.751];
 sub float8[] := array[100.530,13.740,100.535,13.746];
 token uuid;
 ok boolean;
 result jsonb;
 stamp text;
 payload jsonb := '[{"source_record_id":"way/11","family":"street","geometry":{"type":"LineString","coordinates":[[100.50,13.742],[100.56,13.742]]},"payload":{"walkable":true,"highway":"path"}}]';
begin
 if exists(select from binsight.source_fetches) then raise exception 'Use a fresh disposable database'; end if;
 if has_schema_privilege('anon','binsight','usage') or has_table_privilege('authenticated','binsight.observations','select')
 or has_function_privilege('anon','public.binsight_read_dataset(double precision[])','execute')
 or not has_function_privilege('service_role','public.binsight_read_dataset(double precision[])','execute') then raise exception 'Grants'; end if;
 token := public.binsight_claim_refresh('osm',b);
 if token is null or public.binsight_claim_refresh('osm',b) is not null then raise exception 'Lease exclusion'; end if;
 if public.binsight_finish_refresh('osm',b,gen_random_uuid(),payload,null) then raise exception 'Foreign lease'; end if;
 begin
   perform public.binsight_finish_refresh('osm',b,token,'[{"family":"poi"}]',null);
   raise exception 'Accepted invalid batch' using errcode='22000';
 exception when raise_exception then null;
 end;
 ok := public.binsight_finish_refresh('osm',b,token,payload || payload,null);
 if not ok then raise exception 'Commit failed'; end if;
 result := public.binsight_read_dataset(sub);
 if jsonb_array_length(result->'ways')<>1 or result#>>'{ways,0,id}'<>'osm:way/11' or (result#>>'{sources,0,recordCount}')::int<>1 then raise exception 'Intersection/dedup'; end if;
 if jsonb_array_length(public.binsight_read_dataset(array[100.54,13.74,100.55,13.745]::float8[])->'ways')<>0 then raise exception 'Partial footprint'; end if;
 if public.binsight_claim_refresh('osm',b) is not null then raise exception 'Fresh success throttle'; end if;
 update binsight.source_fetches set last_attempt_at=now()-interval '2 hour',last_successful_fetch_at=now()-interval '2 hour';
 stamp:=public.binsight_read_dataset(sub)#>>'{sources,0,fetchedAt}';
 token:=public.binsight_claim_refresh('osm',b);
 perform public.binsight_finish_refresh('osm',b,token,null,'Incomplete upstream page');
 result:=public.binsight_read_dataset(sub);
 if result#>>'{sources,0,fetchedAt}' is distinct from stamp or jsonb_array_length(result->'ways')<>1 then raise exception 'Lost prior snapshot'; end if;
 update binsight.source_fetches set last_attempt_at=now()-interval '2 hour';
 token:=public.binsight_claim_refresh('osm',b);
 if not public.binsight_finish_refresh('osm',b,token,'[]',null) or token is null then raise exception 'Empty commit'; end if;
 if jsonb_array_length(public.binsight_read_dataset(sub)->'ways')<>0 then raise exception 'Empty replacement'; end if;
-- Two different footprints can have overlapping leases. Finish newer first.
 token:=public.binsight_claim_refresh('osm',sub);
 update binsight.source_fetches set last_attempt_at=now()-interval '2 hour', last_successful_fetch_at=now()-interval '2 hour' where bbox=b;
 declare
   newer uuid := public.binsight_claim_refresh('osm',b);
 begin
   if token is null or newer is null then raise exception 'Overlapping leases'; end if;
   perform public.binsight_finish_refresh('osm',b,newer,jsonb_set(payload,'{0,payload,highway}','"footway"'),null);
   perform public.binsight_finish_refresh('osm',sub,token,payload,null);
   if public.binsight_read_dataset(sub)#>>'{ways,0,highway}' is distinct from 'footway' then raise exception 'Stale canonical overwrite'; end if;
 end;
end;
$test$;
rollback;
