-- Operator-only, empty pilot database. Both provider snapshots commit together.
-- The caller supplies a validated, base64-encoded JSON argument in memory.
do $import$
declare
  input jsonb := convert_from(decode('__SNAPSHOT_BASE64__', 'base64'), 'UTF8')::jsonb;
  box double precision[] := array[100.527,13.738,100.542,13.751];
  source text;
  snapshot jsonb;
  lease uuid;
  started timestamptz;
  retrieved timestamptz;
  changed bigint;
begin
  lock table binsight.source_fetches in share row exclusive mode;
  if exists (select from binsight.source_fetches) or exists (select from binsight.observations) then
    raise exception 'Initial import requires an empty store';
  end if;
  foreach source in array array['traffy','osm'] loop
    snapshot := input->source;
    started := (snapshot->>'startedAt')::timestamptz;
    retrieved := (snapshot->>'retrievedAt')::timestamptz;
    if started is null or retrieved is null or started > retrieved
       or not coalesce(jsonb_array_length(snapshot->'rows') > 0, false) then
      raise exception 'Incomplete source snapshot';
    end if;
    lease := public.binsight_claim_refresh(source,box);
    if lease is null then raise exception 'Could not reserve initial snapshot'; end if;
    -- Acquisition was completed outside the transaction. Give the RPC the
    -- original start time for its existing concurrency and provenance fields.
    update binsight.source_fetches set last_attempt_at=started
      where source_id=source and bbox=box and lease_token=lease;
    if not public.binsight_finish_refresh(source,box,lease,snapshot->'rows',null) then
      raise exception 'Source commit failed';
    end if;
    -- The normal refresh RPC stamps the instant of database insertion.
    -- Preserve the actual provider retrieval instant for this offline handoff.
    update binsight.observations set retrieved_at=retrieved
      where source_id=source and fetch_started_at=started;
    get diagnostics changed = row_count;
    if changed <> jsonb_array_length(snapshot->'rows') then
      raise exception 'Source row count mismatch';
    end if;
    update binsight.source_fetches set last_successful_fetch_at=retrieved
      where source_id=source and bbox=box and last_attempt_at=started;
  end loop;
end;
$import$;
