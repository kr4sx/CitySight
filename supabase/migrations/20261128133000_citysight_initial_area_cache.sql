-- Immutable V2 acquisitions. No HTTP, Vault, refresh or scheduler access.
create table binsight.prepared_areas (
  bbox double precision[] primary key,
  client_bucket text not null,
  attempted_at timestamptz not null default clock_timestamp(),
  lease uuid,
  snapshot_id text,
  payload bytea,
  check ((payload is null) = (snapshot_id is null)),
  check (octet_length(payload) between 1 and 655360)
);
alter table binsight.prepared_areas enable row level security;
revoke all on binsight.prepared_areas from public, anon, authenticated, service_role;

create function public.citysight_area_claim(p_bbox double precision[],p_client text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,binsight as $$
declare token uuid; row_data binsight.prepared_areas%rowtype;
begin
  if cardinality(p_bbox) is distinct from 4 or array_ndims(p_bbox) <> 1 or array_lower(p_bbox,1) <> 1
    or array_position(p_bbox,null) is not null or not (p_bbox[1]>=100.32 and p_bbox[2]>=13.48
    and p_bbox[3]<=100.97 and p_bbox[4]<=13.96 and p_bbox[3]>p_bbox[1] and p_bbox[4]>p_bbox[2]
    and p_bbox[3]-p_bbox[1]<=0.0200000001 and p_bbox[4]-p_bbox[2]<=0.0200000001)
    or p_client is null or p_client !~ '^[0-9a-f]{64}$' then raise exception 'Invalid selection'; end if;
  -- Serialise the quota decision across all instances, including different rectangles.
  perform pg_advisory_xact_lock(88390742);
  select * into row_data from binsight.prepared_areas where bbox=p_bbox;
  if row_data.payload is not null then return '{"state":"ready"}'; end if;
  if row_data.attempted_at > clock_timestamp()-interval '24 hours' then return '{"state":"throttled"}'; end if;
  delete from binsight.prepared_areas where payload is null and attempted_at < clock_timestamp()-interval '24 hours';
  if exists(select from binsight.prepared_areas where lease is not null and attempted_at>clock_timestamp()-interval '5 minutes')
    or exists(select from binsight.prepared_areas where attempted_at>clock_timestamp()-interval '90 seconds')
    or (select count(*) from binsight.prepared_areas where attempted_at>clock_timestamp()-interval '24 hours')>=6
    or (select count(*) from binsight.prepared_areas where attempted_at>clock_timestamp()-interval '24 hours' and client_bucket=p_client)>=2
    or (select count(*) from binsight.prepared_areas)>=64
    or (select coalesce(sum(octet_length(payload)),0) from binsight.prepared_areas)>16777216-655360
    then return '{"state":"throttled"}'; end if;
  token:=gen_random_uuid();
  insert into binsight.prepared_areas(bbox,client_bucket,lease) values(p_bbox,p_client,token);
  return jsonb_build_object('state','claimed','token',token);
end $$;

create function public.citysight_area_finish(p_bbox double precision[],p_token uuid,p_id text,p_blob text)
returns boolean language plpgsql security definer set search_path=pg_catalog,binsight as $$
declare bytes bytea;
begin
  if (p_blob is null) <> (p_id is null) or length(p_blob)>873816 or p_id !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid payload'; end if;
  -- A late commit of a valid lease must serialize with reservations in other sessions.
  perform pg_advisory_xact_lock(88390742);
  bytes:=decode(p_blob,'base64');
  update binsight.prepared_areas set lease=null, snapshot_id=p_id, payload=bytes
    where bbox=p_bbox and lease=p_token and payload is null and attempted_at>clock_timestamp()-interval '5 minutes';
  return found;
end $$;

create function public.citysight_area_read(p_bbox double precision[]) returns jsonb
language sql stable security definer set search_path=pg_catalog,binsight as $$
  select jsonb_build_object('snapshotId',snapshot_id,'payload',encode(payload,'base64'))
  from binsight.prepared_areas where bbox=p_bbox and payload is not null
$$;
revoke all on function public.citysight_area_read(double precision[]),
  public.citysight_area_claim(double precision[],text),public.citysight_area_finish(double precision[],uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.citysight_area_read(double precision[]),
  public.citysight_area_claim(double precision[],text),public.citysight_area_finish(double precision[],uuid,text,text)
  to service_role;
