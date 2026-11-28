create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
do $$
begin
  if not exists (
    select from pg_extension e join pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'postgis' and n.nspname = 'extensions'
  ) then raise exception 'BinSight requires PostGIS in the extensions schema'; end if;
end;
$$;
create schema binsight;
revoke all on schema binsight from public, anon, authenticated, service_role;
set search_path = pg_catalog, extensions, binsight;

create table binsight.data_sources (
  id text primary key,
  name text not null,
  endpoint text not null,
  attribution text not null,
  license_url text
);
insert into binsight.data_sources values
  ('traffy', 'Traffy Fondue', 'https://publicapi.traffy.in.th/share/teamchadchart/search',
   'Traffy Fondue and Bangkok Metropolitan Administration', null),
  ('osm', 'OpenStreetMap', 'https://overpass-api.de/api/interpreter',
   '© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright');

create table binsight.observations (
  source_id text references binsight.data_sources(id),
  family text,
  source_record_id text check (length(source_record_id) between 1 and 200),
  geom geometry(Geometry, 4326) not null,
  observed_at timestamptz,
  retrieved_at timestamptz not null,
  fetch_started_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (source_id, family, source_record_id),
  check (not st_isempty(geom) and st_ndims(geom) = 2),
  check (st_xmin(box3d(geom)) >= -180 and st_xmax(box3d(geom)) <= 180
     and st_ymin(box3d(geom)) >= -90 and st_ymax(box3d(geom)) <= 90),
  check (case when family = 'street' then st_geometrytype(geom) = 'ST_LineString'
              else st_geometrytype(geom) = 'ST_Point' end),
  check ((family = 'complaint' and source_id = 'traffy') or
         (family in ('bin', 'poi', 'street') and source_id = 'osm'))
) partition by list (family);

create table binsight.waste_complaints partition of binsight.observations for values in ('complaint');
create table binsight.mapped_public_bins partition of binsight.observations for values in ('bin');
create table binsight.commercial_pois partition of binsight.observations for values in ('poi');
create table binsight.street_geometries partition of binsight.observations for values in ('street');
create index observations_geom_idx on binsight.observations using gist (geom);

-- A snapshot tracks the fetch extent and membership independently of object identity.
-- A later fetch of the same extent replaces membership, including for an empty success.
create table binsight.source_fetches (
  id bigint generated always as identity primary key,
  source_id text not null references binsight.data_sources(id),
  bbox double precision[] not null,
  extent geometry(Polygon, 4326) not null,
  last_attempt_at timestamptz,
  last_successful_fetch_at timestamptz,
  last_error text,
  lease_token uuid,
  lease_until timestamptz,
  unique(source_id, bbox)
);
create index source_fetches_extent_idx on binsight.source_fetches using gist (extent);

create table binsight.snapshot_members (
  fetch_id bigint references binsight.source_fetches(id) on delete cascade,
  source_id text,
  family text,
  source_record_id text,
  primary key (fetch_id, source_id, family, source_record_id),
  foreign key (source_id, family, source_record_id)
    references binsight.observations(source_id, family, source_record_id)
);

alter table binsight.data_sources enable row level security;
alter table binsight.observations enable row level security;
alter table binsight.waste_complaints enable row level security;
alter table binsight.mapped_public_bins enable row level security;
alter table binsight.commercial_pois enable row level security;
alter table binsight.street_geometries enable row level security;
alter table binsight.source_fetches enable row level security;
alter table binsight.snapshot_members enable row level security;
revoke all on all tables in schema binsight from public, anon, authenticated, service_role;
revoke all on all sequences in schema binsight from public, anon, authenticated, service_role;

create function binsight.study_extent(p_bbox double precision[]) returns geometry
language plpgsql immutable set search_path = pg_catalog, extensions, binsight as $$
begin
  if p_bbox is null or array_ndims(p_bbox) <> 1 or array_lower(p_bbox, 1) <> 1 or
     cardinality(p_bbox) <> 4 or array_position(p_bbox, null) is not null or
     not (p_bbox[1] >= -180 and p_bbox[3] <= 180 and p_bbox[2] >= -90 and p_bbox[4] <= 90 and
          p_bbox[3] > p_bbox[1] and p_bbox[4] > p_bbox[2] and
          p_bbox[3] - p_bbox[1] <= 0.0500000001 and p_bbox[4] - p_bbox[2] <= 0.0500000001) then
    raise exception 'Invalid pilot bounding box';
  end if;
  return st_makeenvelope(p_bbox[1], p_bbox[2], p_bbox[3], p_bbox[4], 4326);
end;
$$;

create function public.binsight_claim_refresh(p_source text, p_bbox double precision[])
returns uuid language plpgsql security definer set search_path = pg_catalog, extensions, binsight as $$
declare
  v_token uuid := gen_random_uuid();
begin
  insert into binsight.source_fetches(source_id, bbox, extent)
  values(p_source, p_bbox, binsight.study_extent(p_bbox)) on conflict (source_id, bbox) do nothing;

  update binsight.source_fetches
     set lease_token = v_token, lease_until = clock_timestamp() + interval '2 minutes',
         last_attempt_at = clock_timestamp()
   where source_id = p_source and bbox = p_bbox and
     (lease_until is null or lease_until <= clock_timestamp()) and
     (last_attempt_at is null or last_attempt_at <= clock_timestamp() - interval '5 minutes') and
     (last_successful_fetch_at is null or
      last_successful_fetch_at <= clock_timestamp() - interval '1 hour');
  if found then return v_token; end if;
  return null;
end;
$$;

create function public.binsight_finish_refresh(
  p_source text, p_bbox double precision[], p_token uuid, p_rows jsonb, p_error text
) returns boolean language plpgsql security definer set search_path = pg_catalog, extensions, binsight as $$
declare
  v_fetch binsight.source_fetches%rowtype;
  v_retrieved_at timestamptz;
begin
  select * into v_fetch from binsight.source_fetches
   where source_id = p_source and bbox = p_bbox and lease_token = p_token
     and lease_until > clock_timestamp() for update;
  if not found then return false; end if;

  if p_error is not null then
    update binsight.source_fetches
       set lease_token = null, lease_until = null, last_error = left(p_error, 200)
     where id = v_fetch.id;
    return false;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 30000 then
    raise exception 'Invalid or oversized source batch';
  end if;
  if exists (
    select from jsonb_to_recordset(p_rows) as r(family text, payload jsonb, geometry jsonb)
      where r.family is null or r.payload is null or r.geometry is null or not coalesce((
        (r.family = 'complaint' and r.payload->>'kind' = 'complaint') or
        (r.family = 'bin' and r.payload->>'kind' = 'bin') or
        (r.family = 'poi' and r.payload->>'kind' in ('food', 'retail', 'market', 'transit')) or
        (r.family = 'street' and jsonb_typeof(r.payload->'highway') = 'string'
         and jsonb_typeof(r.payload->'walkable') = 'boolean')
      ), false)
  ) then raise exception 'Invalid source observation'; end if;

  v_retrieved_at := clock_timestamp();
  insert into binsight.observations as existing
    (source_id, family, source_record_id, geom, observed_at, retrieved_at, fetch_started_at, payload)
  select p_source, r.family, r.source_record_id, st_geomfromgeojson(r.geometry),
         r.observed_at, v_retrieved_at, v_fetch.last_attempt_at, r.payload
  from (
    select distinct on (ordinality.row->>'family', ordinality.row->>'source_record_id') ordinality.row
    from jsonb_array_elements(p_rows) with ordinality as ordinality(row, position)
    order by ordinality.row->>'family', ordinality.row->>'source_record_id', ordinality.position desc
  ) chosen
  cross join lateral jsonb_to_record(chosen.row) as r(
    family text, source_record_id text, geometry jsonb, observed_at timestamptz, payload jsonb
  )
  order by r.family, r.source_record_id
  on conflict (source_id, family, source_record_id) do update
    set geom = excluded.geom, observed_at = excluded.observed_at,
        retrieved_at = excluded.retrieved_at, fetch_started_at = excluded.fetch_started_at,
        payload = excluded.payload
    where existing.fetch_started_at <= excluded.fetch_started_at;

  delete from binsight.snapshot_members where fetch_id = v_fetch.id;
  insert into binsight.snapshot_members(fetch_id, source_id, family, source_record_id)
    select distinct v_fetch.id, p_source, r.family, r.source_record_id
    from jsonb_to_recordset(p_rows) as r(family text, source_record_id text);

  update binsight.source_fetches
     set last_successful_fetch_at = v_retrieved_at, last_error = null,
         lease_token = null, lease_until = null where id = v_fetch.id;
  return true;
end;
$$;

create function public.binsight_read_dataset(p_bbox double precision[])
returns jsonb language sql stable security definer set search_path = pg_catalog, extensions, binsight as $$
  with study as (select binsight.study_extent(p_bbox) as geom),
  snapshots as (
    select s.*, successful.id as fetch_id, successful.last_successful_fetch_at,
           attempt.last_attempt_at, attempt.last_error
    from binsight.data_sources s cross join study
    left join lateral (
      select f.id, f.last_successful_fetch_at from binsight.source_fetches f
       where f.source_id = s.id and st_covers(f.extent, study.geom)
         and f.last_successful_fetch_at is not null
       order by f.last_successful_fetch_at desc, f.id desc limit 1
    ) successful on true
    left join lateral (
      select f.last_attempt_at, f.last_error from binsight.source_fetches f
       where f.source_id = s.id and st_covers(f.extent, study.geom)
       order by f.last_attempt_at desc nulls last, f.id desc limit 1
    ) attempt on true
  ),
  matches as (
    select o.*, st_asgeojson(o.geom, 9)::jsonb->'coordinates' as coordinates
    from snapshots s cross join study
    join binsight.snapshot_members m on m.fetch_id = s.fetch_id and m.source_id = s.id
    join binsight.observations o using (source_id, family, source_record_id)
    where o.geom && study.geom and st_intersects(o.geom, study.geom)
  ),
  counts as (select source_id, count(*) as n from matches group by source_id)
  select jsonb_build_object(
    'features', coalesce((select jsonb_agg(payload || jsonb_build_object(
      'id', source_id || ':' || source_record_id, 'source', source_id, 'lon', st_x(geom), 'lat', st_y(geom)
    ) || case when observed_at is null then '{}'::jsonb else jsonb_build_object('observedAt', observed_at) end
    order by source_id, family, source_record_id) from matches where family <> 'street'), '[]'::jsonb),
    'ways', coalesce((select jsonb_agg(payload || jsonb_build_object(
      'id', source_id || ':' || source_record_id, 'source', source_id, 'coordinates', coordinates
    ) order by source_record_id) from matches where family = 'street'), '[]'::jsonb),
    'sources', (select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'attribution', s.attribution,
      'fetchedAt', s.last_successful_fetch_at, 'recordCount', coalesce(c.n, 0),
      'lastError', s.last_error
    ) order by s.id) from snapshots s left join counts c on c.source_id = s.id)
  );
$$;

revoke execute on function public.binsight_claim_refresh(text, double precision[]),
  public.binsight_finish_refresh(text, double precision[], uuid, jsonb, text),
  public.binsight_read_dataset(double precision[]) from public, anon, authenticated;
grant execute on function public.binsight_claim_refresh(text, double precision[]),
  public.binsight_finish_refresh(text, double precision[], uuid, jsonb, text),
  public.binsight_read_dataset(double precision[]) to service_role;
reset search_path;

