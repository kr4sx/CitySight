-- Disposable database only. All fixture writes roll back.
begin;
do $$
declare
  box double precision[] := array[100.527,13.738,100.542,13.751];
  lease uuid;
  records jsonb;
begin
  assert not has_schema_privilege('anon','binsight','USAGE');
  assert not has_table_privilege('authenticated','binsight.observations','SELECT');
  assert not has_function_privilege('anon','public.binsight_read_dataset(double precision[])','execute');
  assert has_function_privilege('service_role','public.binsight_read_dataset(double precision[])','execute');
  assert (select bool_and(relrowsecurity) from pg_class where relnamespace='binsight'::regnamespace and relkind in ('r','p'));
  lease := public.binsight_claim_refresh('osm',box);
  assert lease is not null;
  assert public.binsight_claim_refresh('osm',box) is null;
  assert public.binsight_finish_refresh('osm',box,lease,
    '[{"family":"bin","source_record_id":"synthetic_check","geometry":{"type":"Point","coordinates":[100.53,13.74]},"payload":{"kind":"bin"}}]'::jsonb,null);
  records := public.binsight_read_dataset(box);
  assert jsonb_array_length(records->'features')=1;
  assert records->'features'->0->>'id'='osm:synthetic_check';
  assert jsonb_array_length(public.binsight_read_dataset(array[100.535,13.739,100.536,13.740])->'features')=0;
  assert not public.binsight_finish_refresh('osm',box,lease,'[]',null);
  update binsight.source_fetches set last_attempt_at=now()-interval '2 hours',last_successful_fetch_at=now()-interval '2 hours';
  lease:=public.binsight_claim_refresh('osm',box);
  assert not public.binsight_finish_refresh('osm',box,lease,'[]','synthetic source failure');
  assert jsonb_array_length(public.binsight_read_dataset(box)->'features')=1;
  update binsight.source_fetches set last_attempt_at=now()-interval '2 hours';
  lease:=public.binsight_claim_refresh('osm',box);
  assert public.binsight_finish_refresh('osm',box,lease,'[]',null);
  assert jsonb_array_length(public.binsight_read_dataset(box)->'features')=0;
end;
$$;
rollback;
