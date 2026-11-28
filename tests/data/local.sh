#!/usr/bin/env bash
# Run from the repository root with Docker, Node 24 and npm dependencies installed.
set -euo pipefail
name="binsight-check-$$"
db="${name}-db"
rest="${name}-rest"
cleanup() {
  docker rm -f "$rest" "$db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
docker network create "$name" >/dev/null
trap cleanup EXIT
docker run -d --name "$db" --network "$name" -e POSTGRES_HOST_AUTH_METHOD=trust postgis/postgis:17-3.5 >/dev/null
for ((i=0;i<60;i++)); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
docker exec "$db" createdb -U postgres binsight_test
psql=(docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U postgres -d binsight_test)
"${psql[@]}" -c 'create role anon; create role authenticated; create role service_role;'
"${psql[@]}" -1 < supabase/migrations/20261128104932_binsight_data.sql
"${psql[@]}" < tests/data/database.sql
docker run -d --name "$rest" --network "$name" -p 127.0.0.1::3000 \
  -e PGRST_DB_URI="postgresql://postgres@$db/binsight_test" -e PGRST_DB_ANON_ROLE=service_role \
  postgrest/postgrest:v13.0.8 >/dev/null
port="$(docker port "$rest" 3000/tcp)"
export BINSIGHT_TEST_POSTGREST_URL="http://$port"
for ((i=0;i<30;i++)); do
  if curl -fsS "$BINSIGHT_TEST_POSTGREST_URL/" -o /dev/null 2>/dev/null; then break; fi
  sleep 1
done
npm run typecheck
npm run build
BINSIGHT_TEST_BUILD=1 npm test
