#!/usr/bin/env bash
# Local disposable PostgreSQL: the ledger never connects to the hosted database.
set -euo pipefail
name="citysight-assistant-accounting-test-$$"
docker run --rm -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgis/postgis:17-3.5 >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
for ((i=0;i<50;i++)); do
  if docker exec "$name" pg_isready -q -U postgres; then break; fi
  sleep 1
done
docker exec "$name" createdb -U postgres citysight_assistant_test
query=(docker exec -i "$name" psql -Xq -v ON_ERROR_STOP=1 -U postgres -d citysight_assistant_test)
"${query[@]}" -c 'create role anon; create role authenticated; create role service_role bypassrls'
"${query[@]}" -1 < supabase/migrations/20261128160000_citysight_assistant_accounting.sql
"${query[@]}" < tests/integration/assistant-accounting.sql
echo "Assistant ledger accounting, RLS, rate limits, replay and concurrency passed."
