#!/usr/bin/env bash
# Separate sessions connect via Unix sockets; the test database has no network.
set -euo pipefail
name="citysight-area-cache-test-$$"
docker run --rm -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgis/postgis:17-3.5 >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
for ((i=0;i<40;i++)); do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec "$name" createdb -U postgres citysight_area_cache_test
psql=(docker exec -i "$name" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d citysight_area_cache_test)
"${psql[@]}" -c 'create role anon; create role authenticated; create role service_role bypassrls; create extension dblink'
"${psql[@]}" -1 < supabase/migrations/20261128104932_binsight_data.sql
"${psql[@]}" -1 < supabase/migrations/20261128133000_citysight_initial_area_cache.sql
"${psql[@]}" < tests/integration/initial-area-cache.sql
# Exercise upgrading a populated database and completing a pre-migration lease.
"${psql[@]}" <<'SQL'
insert into binsight.prepared_areas(bbox,client_bucket,attempted_at,lease,snapshot_id,payload) values
  (array[100.5,13.7,100.506,13.706],repeat('a',64),clock_timestamp()-interval '25 hours',null,repeat('1',64),'a'),
  (array[100.51,13.7,100.516,13.706],repeat('b',64),clock_timestamp()-interval '2 hours',null,null,null),
  (array[100.52,13.7,100.526,13.706],repeat('c',64),clock_timestamp(), '00000000-0000-4000-a000-000000000001',null,null);
SQL
"${psql[@]}" -1 < supabase/migrations/20261128152000_citysight_area_acquisition_v2.sql
"${psql[@]}" < tests/integration/initial-area-cache.v2.sql
CITYSIGHT_TEST_DB_CONTAINER="$name" node --conditions=react-server --import tsx tests/integration/assistant-area-acquisition.ts
echo "Area-cache SQL, versioned quotas and contention checks passed"
