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
echo "Initial area-cache SQL and contention checks passed"
