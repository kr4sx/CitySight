-- Apply in a single transaction. The legacy and versioned RPCs share the original
-- lock, including with transactions already running when this migration starts.
select pg_catalog.pg_advisory_xact_lock(88390742);

-- An attempt is the starting time of one authorised provider acquisition. A
-- failed retry on the same rectangle must remain a separate accounting entry.
create table binsight.area_acquisition_attempts (
  attempted_at timestamptz not null,
  client_bucket text not null check (client_bucket ~ '^[0-9a-f]{64}$')
);
-- A durable singleton complements the advisory lock. At REPEATABLE READ an
-- older transaction cannot see commits made while it waited for that lock.
-- Writing this same row makes such an admission fail with serialization_failure.
create table binsight.area_acquisition_guard (
  singleton boolean primary key check (singleton),
  revision bigint not null
);
insert into binsight.area_acquisition_guard values (true,0);
create table binsight.area_provider_backoffs (
  provider text primary key check (provider in ('osm','traffy')),
  retry_at timestamptz not null
);
alter table binsight.area_acquisition_attempts enable row level security;
alter table binsight.area_provider_backoffs enable row level security;
alter table binsight.area_acquisition_guard enable row level security;
revoke all on binsight.area_acquisition_attempts, binsight.area_provider_backoffs, binsight.area_acquisition_guard
  from public, anon, authenticated, service_role;
insert into binsight.area_acquisition_attempts (attempted_at, client_bucket)
  select attempted_at, client_bucket from binsight.prepared_areas
  where attempted_at > clock_timestamp() - interval '24 hours';

create function binsight.area_acquisition_claim(p_bbox double precision[], p_client text, p_cooldown interval)
returns jsonb language plpgsql security definer set search_path=pg_catalog,binsight as $$
declare
  checked_at timestamptz;
  retry_at_time timestamptz;
  reason text;
  blocked_provider text;
  token uuid;
  project_count integer;
  client_count integer;
  last_attempt timestamptz;
  oldest_project timestamptz;
  oldest_client timestamptz;
  stored_count integer;
  stored_bytes bigint;
begin
  if cardinality(p_bbox) is distinct from 4 or array_ndims(p_bbox) <> 1 or array_lower(p_bbox,1) <> 1
    or array_position(p_bbox,null) is not null or not (p_bbox[1]>=100.32 and p_bbox[2]>=13.48
    and p_bbox[3]<=100.97 and p_bbox[4]<=13.96 and p_bbox[3]>p_bbox[1] and p_bbox[4]>p_bbox[2]
    and p_bbox[3]-p_bbox[1]<=0.0200000001 and p_bbox[4]-p_bbox[2]<=0.0200000001)
    or p_client is null or p_client !~ '^[0-9a-f]{64}$' then raise exception 'Invalid selection'; end if;

  perform pg_advisory_xact_lock(88390742);
  if exists(select from binsight.prepared_areas where bbox=p_bbox and payload is not null) then
    return jsonb_build_object('state','ready');
  end if;
  checked_at := clock_timestamp();
  select provider, retry_at into blocked_provider, retry_at_time from binsight.area_provider_backoffs
    where retry_at > checked_at order by retry_at desc, provider limit 1;
  if found then
    reason := 'provider';
  else
    select max(attempted_at) + interval '5 minutes' into retry_at_time
      from binsight.prepared_areas where lease is not null and attempted_at > checked_at - interval '5 minutes';
    if retry_at_time is not null then
      reason := 'busy';
      retry_at_time := least(retry_at_time, checked_at + interval '10 seconds');
    end if;
  end if;
  if reason is null then
    select count(*), count(*) filter (where client_bucket=p_client), max(attempted_at),
      min(attempted_at), min(attempted_at) filter (where client_bucket=p_client)
      into project_count, client_count, last_attempt, oldest_project, oldest_client
      from binsight.area_acquisition_attempts where attempted_at > checked_at - interval '24 hours';
    if last_attempt > checked_at - p_cooldown then
      reason := 'cooldown'; retry_at_time := last_attempt + p_cooldown;
    elsif client_count >= 50 then
      reason := 'client_limit'; retry_at_time := oldest_client + interval '24 hours';
    elsif project_count >= 50 then
      reason := 'project_limit'; retry_at_time := oldest_project + interval '24 hours';
    end if;
  end if;
  if reason is not null then
    return jsonb_strip_nulls(jsonb_build_object('state','throttled','reason',reason,'provider',blocked_provider,
      'retryAfterSeconds',greatest(1,ceil(extract(epoch from retry_at_time-checked_at)))));
  end if;

  select count(*), coalesce(sum(octet_length(payload)),0) into stored_count, stored_bytes
    from binsight.prepared_areas where payload is not null;
  if stored_count >= 256 then return '{"state":"throttled","reason":"snapshot_limit"}'; end if;
  -- Reserve space for a full 640 KiB snapshot, including additional headroom
  -- for TOAST page overhead and indexes against the independent 400 MB guard.
  if stored_bytes + 655360 > 100663296 or pg_database_size(current_database()) + 1048576 >= 400000000 then
    return '{"state":"throttled","reason":"storage"}';
  end if;

  update binsight.area_acquisition_guard set revision=revision+1 where singleton;
  delete from binsight.area_acquisition_attempts where attempted_at <= checked_at - interval '24 hours';
  delete from binsight.prepared_areas where payload is null;
  token := gen_random_uuid();
  insert into binsight.area_acquisition_attempts(attempted_at, client_bucket) values(checked_at, p_client);
  insert into binsight.prepared_areas(bbox,client_bucket,attempted_at,lease)
    values(p_bbox,p_client,checked_at,token);
  return jsonb_build_object('state','claimed','token',token);
end $$;

revoke all on function binsight.area_acquisition_claim(double precision[],text,interval)
  from public,anon,authenticated,service_role;

create function public.citysight_area_claim_v2(p_bbox double precision[], p_client text)
returns jsonb language sql security definer set search_path=pg_catalog,binsight as $$
  select binsight.area_acquisition_claim(p_bbox,p_client,interval '10 seconds')
$$;

-- Older clients cannot communicate upstream backoff on finish. Keep their
-- original 90-second project floor, using the same global attempt ledger.
create or replace function public.citysight_area_claim(p_bbox double precision[],p_client text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,binsight as $$
declare reply jsonb;
begin
  reply := binsight.area_acquisition_claim(p_bbox,p_client,interval '90 seconds');
  if reply->>'state'='throttled' then return '{"state":"throttled"}'; end if;
  return reply;
end $$;

create function public.citysight_area_finish_v2(p_bbox double precision[], p_token uuid, p_id text,
  p_blob text, p_provider_backoffs jsonb)
returns boolean language plpgsql security definer set search_path=pg_catalog,binsight as $$
declare
  bytes bytea;
  checked_at timestamptz;
  item record;
  storage_denied boolean := false;
begin
  if (p_blob is null) <> (p_id is null) or length(p_blob)>873816 or p_id !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid payload';
  end if;
  if jsonb_typeof(p_provider_backoffs) is distinct from 'object' or octet_length(p_provider_backoffs::text)>128 then
    raise exception 'Invalid provider backoff';
  end if;
  for item in select * from jsonb_each(p_provider_backoffs) loop
    if item.key not in ('osm','traffy') or jsonb_typeof(item.value)<>'number'
      or item.value::text !~ '^[1-9][0-9]{0,9}$' or item.value::text::numeric>2147483647 then
      raise exception 'Invalid provider backoff';
    end if;
  end loop;
  perform pg_advisory_xact_lock(88390742);
  checked_at := clock_timestamp();
  if not exists(select from binsight.prepared_areas where bbox=p_bbox and lease=p_token and payload is null
                and attempted_at > checked_at - interval '5 minutes') then return false; end if;
  bytes := decode(p_blob,'base64');
  if octet_length(bytes) not between 1 and 655360 then raise exception 'Invalid payload size'; end if;
  -- Other tables may grow while fetching provider data. Retain a confirmed
  -- upstream cooldown even if the database can no longer accept the snapshot.
  if bytes is not null and pg_database_size(current_database()) + 1048576 >= 400000000 then
    storage_denied := true;
  end if;
  update binsight.area_acquisition_guard set revision=revision+1 where singleton;
  insert into binsight.area_provider_backoffs(provider,retry_at)
    select key, checked_at + make_interval(secs => value::integer)
      from jsonb_each_text(p_provider_backoffs)
    on conflict (provider) do update set retry_at=greatest(binsight.area_provider_backoffs.retry_at,excluded.retry_at);
  update binsight.prepared_areas set lease=null, snapshot_id=case when not storage_denied then p_id end,
    payload=case when not storage_denied then bytes end where bbox=p_bbox;
  return not storage_denied;
end $$;

create or replace function public.citysight_area_finish(p_bbox double precision[],p_token uuid,p_id text,p_blob text)
returns boolean language sql security definer set search_path=pg_catalog,binsight as $$
  select public.citysight_area_finish_v2(p_bbox,p_token,p_id,p_blob,'{}'::jsonb)
$$;

revoke all on function public.citysight_area_claim_v2(double precision[],text),
  public.citysight_area_finish_v2(double precision[],uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.citysight_area_claim_v2(double precision[],text),
  public.citysight_area_finish_v2(double precision[],uuid,text,text,jsonb) to service_role;
