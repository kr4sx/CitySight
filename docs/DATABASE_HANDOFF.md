# BinSight database handoff

Codex 2 owns migration and deployment. On a fresh authorized Supabase project use PostgreSQL 17 with PostGIS and pgcrypto in extensions, Supabase Vault, pg_cron and pg_net. Confirm the linked project and migration ledger with `supabase migration list --linked`. Reconcile existing schemas before applying any DDL. Enable Vault and pgcrypto first, then run `supabase db push --linked --dry-run` and `supabase db push --linked` as the authorized operator. Apply these files in order.

1. 20261128104932_binsight_data.sql
2. 20261128104933_binsight_refresh_scheduler.sql
3. 20261128110522_binsight_refresh_queue_permissions.sql

The private binsight schema holds source metadata, partitioned observations, indexed fetch footprints, snapshot membership and a token digest. The owner creates the schema, extensions and functions. Browser roles have no private schema access or RPC execution. The server service role can execute only the public BinSight RPCs. Keep the service key on Vercel server-side. Configure SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY. Optionally configure BINSIGHT_REFRESH_TOKEN for operator refresh.

Apply the queue-permissions migration before initial ingestion or scheduling. The tested pg_net version initially grants PUBLIC read and write access to its transient request queue. It stores outbound headers while requests are pending. The follow-up migration reserves queue access for its owner. Review other pg_net consumers in an existing project before rollout. Repeat the permissions test after extension upgrades. Verify a project-owned HTTPS Vercel hostname and the deployed unauthenticated POST returning 401. Then in an owner SQL session set the psql variable endpoint to the verified full /api/data/refresh URL. Run the first statement for initial ingestion. Schedule the job only after validating that both source timestamps and member counts correspond to the completed request.

```sql
select binsight.trigger_refresh(:'endpoint');
select cron.schedule('binsight-refresh-pilot','17 */6 * * *',
  format('select binsight.trigger_refresh(%L)', :'endpoint'));
```

The database generates its bearer in Vault. Keep authorization headers and vault.decrypted_secrets out of evidence. The 90-second pg_net timeout can precede the 120-second route deadline. Correlate the response, source commits and membership. For rollback, unschedule the job first, revert the application, and retain the database and snapshots. Restore from a verified backup into a separate target for a destructive schema rollback.

## Read-only verification

```sql
select extname, extversion, extnamespace::regnamespace
from pg_extension where extname in ('postgis','pg_cron','pg_net','supabase_vault','pgcrypto');
select source_id, family, count(*) from binsight.observations group by 1,2 order by 1,2;
select source_id, family, source_record_id, count(*)
from binsight.observations group by 1,2,3 having count(*) > 1;
select f.source_id, f.bbox, f.last_attempt_at, f.last_successful_fetch_at,
       f.last_error is not null as failed, count(m.fetch_id) as members
from binsight.source_fetches f left join binsight.snapshot_members m on m.fetch_id=f.id
group by f.id order by f.source_id, f.last_successful_fetch_at desc nulls last;
select count(*) as invalid_geometry from binsight.observations
where extensions.st_srid(geom) <> 4326 or extensions.st_isempty(geom)
   or not extensions.st_isvalid(geom);
select role,
       has_schema_privilege(role,'binsight','USAGE') as direct_schema,
       has_table_privilege(role,'binsight.observations','SELECT') as direct_read,
       has_function_privilege(role,'public.binsight_read_dataset(double precision[])','EXECUTE') as read_rpc
from (values ('anon'),('authenticated'),('service_role')) as roles(role);
select r.status, r.start_time, r.end_time
from cron.job_run_details r join cron.job j using(jobid)
where j.jobname = 'binsight-refresh-pilot' order by r.start_time desc limit 10;
select id, status_code, timed_out, created from net._http_response order by created desc limit 10;
```

The first two migrations were published at 5299c1c4efdb8c69dfe716db2443b7003c077d2e.

Run `psql -X -v ON_ERROR_STOP=1 -f tests/data/scheduler.sql` in an owner session after all three migrations. This checks the Vault token against the digest and checks grants without sending a refresh or displaying credentials. Distribute only pass/fail evidence. For read-only API verification after initial ingestion, run `BINSIGHT_URL="$AUTHORIZED_DEPLOYMENT" npx tsx tests/data/audit.ts` from the checkout. Include the deployment commit in the handoff.

**Migration set ready for Codex 2 at `1f9aca562abaec717ddf103242dbfdf7c75d47ab`.** Apply through the third file before enabling authenticated refresh. All three files and both SQL verification suites passed against a disposable local database using the PostgreSQL binaries and extensions from supabase/postgres:17.6.1.054. The production operator owns hosted verification and job activation.
