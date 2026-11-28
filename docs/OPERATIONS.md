# CitySight operator runbook

Only Codex 2 operates the named projects. Supabase ref uzvvtwkmqooienbgvzxl, organisation wilgravspdblggosfskb, Singapore. Vercel project prj_xnShFSzmDjERno3E2PNd0JpdU0GL, team team_waWVSGNBMLO1Oaiw9TcXsLBe, slug kris33814-1333. Preserve existing BinSight projects.

1. In Vercel link the authorised account's GitHub login under Account Settings → Authentication. Ensure the Vercel GitHub App has access to kr4sx/CitySight. In the existing citysight project select Settings → Git → Connect Git Repository, select kr4sx/CitySight and use main as production branch. Keep main on the accepted baseline until promotion. Check team deployment permissions and account plan before enabling any chargeable service.
2. Provision the environment names from .env.example in the intended Preview/Production scopes. Prefer the Supabase integration or provider secret UI. Keep preview refresh disabled against the production DB. Only the URL and publishable key are browser-safe. Keep NEXT_PUBLIC_API_BASE unset on deployments. Redeploy after changing bindings.
3. Review Codex 1's migration PR, the target's migration ledger, project identity, roles, PostGIS namespace, Vault, pgcrypto, cron and pg_net. Inspect the Supabase CLI linked migration list and db push dry run. Use the ledger-aware migration runner to apply the reviewed pending versions in order and verify constraints, policies, restricted grants, private schema and RPCs. Reconcile existing history before any change. The scheduler migration creates a Vault secret and functions. Register the cron job separately, only after identifying a verified production URL belonging to the target project. Use the protected host-specific refresh function and Vault-managed bearer; never commit or log values. Verify a completed cron HTTP response and per-source commits.
4. Deploy integration to Preview. Verify /api/health commit and connectivity, refresh authorisation, fresh real spatial records, data quality, all five planner operations, the classic path and six interactive pages. Exercise explicit demo independently. Record source-specific counts, timestamps, actual URL and results. Promote only a revision that passed production acceptance.
5. If a release regresses, restore the last verified deployment in Vercel. Stop an unhealthy scheduled refresh by disabling its specific CitySight cron job and preserve observations and failed-source status. Use the V1 classic planner when V2 is unavailable after the frontend has integrated it. Explicit synthetic demo is appropriate only when requested and labelled. The accepted snapshot deployment and its rollback procedure are recorded below.

## Cloud operator access

Use the existing CitySight checkout and the published integration revision. The cloud install script at `ops/cloud/install.sh` installs the application lockfile and the separate operator lockfile, then type-checks, tests and builds the app. The operator tools are Supabase CLI 3.4.0 (`ops/cloud/node_modules/.bin/supabase`) and the official Linux x64 Vercel CLI 68.0.0 (`ops/cloud/vercel`). The Vercel launcher runs the native binary directly. They are outside the application dependency tree. Node 24, npm 11 and Docker are available in the prepared machine.

Prefer the provider OAuth plugins when available in the active task. Scope Supabase to the project ref above. The official MCP endpoints are `https://mcp.supabase.com/mcp?project_ref=uzvvtwkmqooienbgvzxl` and `https://mcp.vercel.com`. Connecting an account in another client does not grant this task access. Use only provider operations actually exposed by the connection.

When a provider tool is missing, an operator can authorise its official CLI login in a private session. Both CLIs support interactive login without manually generating a token. Set `SUPABASE_HOME` to a mode-0700 directory in ephemeral storage. For Vercel use `--global-config` with a separate private ephemeral directory. Never save login files in the checkout or a published snapshot. Enter provider login codes only in the provider's secure login UI or the operator terminal; never send them in chat. Do not inspect a CLI's credential store. Verify the account's access to the exact existing project before changing it.

For unattended HTTPS management, the cloud draft declares `SUPABASE_ACCESS_TOKEN` restricted to `api.supabase.com` and `VERCEL_TOKEN` restricted to `api.vercel.com`. Use least-privilege credentials with access to the authorised organisation or team. Use `NODE_USE_ENV_PROXY=1 node ops/cloud/verify-access.mjs` to check project identities, migration ledger visibility and Vercel's repository link. It outputs only status and counts. CLI or plugin sessions use their native project inspection tools. A named but unbound requirement grants no access.

| Where | Required setting or destination |
| --- | --- |
| Cloud and hosted app | `NEXT_PUBLIC_SUPABASE_URL=https://uzvvtwkmqooienbgvzxl.supabase.co`; `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for public SDK use |
| Hosted server | One matching privileged credential, preferably `SUPABASE_SECRET_KEY` or legacy `SUPABASE_SERVICE_ROLE_KEY`. Use the native integration or transfer directly between authorised provider APIs without printing values. `SUPABASE_URL` is an optional override. |
| Operator | Supabase project ref, Vercel team ID and project ID above. HTTPS management can use the migration and SQL operations without requiring a database password. A direct CLI database connection, if chosen, requires the specific target database host, reachable database port and appropriate database authentication. |
| Refresh | Vault-generated database bearer. `BINSIGHT_REFRESH_TOKEN` is optional. Enable authenticated writes only on a verified production deployment, or a preview with its own authorised disposable database. |
| HTTPS network | Keep package-manager and GitHub presets. Allow the exact Supabase REST host, both management API hosts, provider OAuth/MCP hosts, `publicapi.traffy.in.th`, `overpass-api.de`, `api.openstreetmap.org` and `tiles.openfreemap.org`. Add the exact deployment hostname returned by Vercel after checking ownership. |
| Local validation | `bash tests/data/local.sh` uses Docker for PostGIS and PostgREST. Use the three ordered migrations and `tests/data/scheduler.sql` for the separate Vault/pg_net permissions gate. |

Before applying migrations, record the remote ledger and compare versions, names and schema with the three committed SQL files. A hosted migration API can assign its own versions. Reconcile those entries by name and verified content before using a different runner. Review existing pg_net consumers before revoking queue grants, and verify the final grants before activation. Enable the job only after the production URL, commit, unauthenticated 401 response and successful initial source commits have been checked. Validate the final deployment with the data audit and mathematical HTTP suite, including source dates and counts. Never include an access or preview bypass token in published links.

## Hosted pg_net owner remediation

The management API is working for the existing CitySight project. The hosted third migration is recorded under `20261128120308`. Replaying it as `postgres` cannot revoke the table owner's PUBLIC grant. Keep the refresh enable flag unset and keep the job absent. Supabase Support or the managed table owner must apply the following to project `uzvvtwkmqooienbgvzxl`. This removes queue privileges from the API roles without changing ownership or granting broader database access.

```sql
REVOKE ALL PRIVILEGES ON TABLE net.http_request_queue
FROM PUBLIC, anon, authenticated, service_role;
```

Codex 2 can verify remediation through the management SQL API using `tests/data/scheduler.sql` and direct role privilege checks. Run the Vault and RLS checks again. Set `CITYSIGHT_REFRESH_ENABLED=true` only on an authorised staged production deployment after the gate passes. Keep previews read-only. Verify the exact deployment URL, commit, source commits and real browser workflows before attaching the public production alias. Register the six-hour job only after the real dataset passes acceptance. Setting the enable flag to false and redeploying disables hosted writes. Unschedule the CitySight job separately if it has been created.

The provider integrations use a scoped HTTPS credential placeholder in the Bearer header. Node must use the environment proxy when calling either management API. The native Vercel CLI may reject the placeholder during local token-format validation. The HTTPS API works for this environment. For automatic Git-triggered deployment the Vercel account owner can add GitHub under account Authentication/Login Connections and grant the app access to `kr4sx/CitySight`. Manual source deployment to the verified project does not require that connection.

## Direct-import release

The hackathon release uses an immutable, one-time pilot import. Leave `CITYSIGHT_REFRESH_ENABLED` unset, leave the CitySight cron job absent, and retain the fourth migration, `binsight_disable_network_refresh`. It makes the private scheduler function fail before any network or Vault operation. Calling the hosted refresh endpoint is unnecessary.

The one-time importer is `ops/cloud/import-initial.ts`. On the original empty CitySight database the operator ran the following from the repository root on Node 24 with a management credential bound to `api.supabase.com`.

```sh
NODE_USE_ENV_PROXY=1 node --conditions=react-server --import tsx ops/cloud/import-initial.ts
```

The importer verifies the target, acquires and normalises both sources through the shared adapters, and uses the existing lease and finish RPCs inside one owner transaction. It checks counts, preserves provider acquisition and observation timestamps, and rolls both sources back on failure. An existing snapshot prevents replay. Do not clear snapshots to rerun this initial import. The separate packaged OSM network retains its own retrieval time.

For this read-only pilot, run `tests/integration/direct-import-security.sql`, verify the REST schema allowlist and fresh hosted responses, then run the stored-data audit with `BINSIGHT_URL=<authorised-origin> npx --no-install tsx tests/data/audit.ts --engine`. Recheck public-role exposure whenever schemas, GraphQL, Realtime, webhooks, login grants or HTTP workflows change. The uncorrected managed queue ACL still blocks future pg_net use. Resuming a scheduler also requires separate review and replacement of the disarmed function. Preserve the snapshot during any rollback. The existing classic planner is available at `/optimise?classic=1`.

The first accepted production build is `dpl_8vCDJtHcrFTq6oiYhFwQzmBHZAto` at commit `d4ba7b76d908741aa60fe01d84b4896b6d3a3922`. For a later application regression, restore this verified deployment in the CitySight Vercel project, then check public health, real source timestamps and the six pages. For a security failure affecting this baseline, remove its public alias, confirm anonymous access is closed, and inspect deployment protection on the project’s remaining hostnames. Keep the database snapshot and all refresh restrictions in place during recovery. [Production](https://citysight.vercel.app) · [Public health](https://citysight.vercel.app/api/health)
