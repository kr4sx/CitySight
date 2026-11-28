# Protected planning-assistant preview

The feature branch is `feat/planning-assistant`. Deploy the verified commit to the existing CitySight project as a protected Preview. Use a signed-in CitySight project account to open it. For an authorised production release, use the production target and the additional opt-in below.

| Configuration | Location and purpose |
| --- | --- |
| `OPENAI_API_KEY` | Vercel → CitySight → Settings → Environment Variables. Store as Sensitive, server-side, scoped to Preview and Production for the approved release. The operator authorised project-wide Preview scope because this Vercel project has no linked Git repository. Other trusted preview builds on the project can access the same key. |
| `CITYSIGHT_PLANNING_ASSISTANT=true` | Set for the assistant deployment's build and runtime. The flag defaults off. Production additionally requires `CITYSIGHT_PRODUCTION_ASSISTANT=true` at build and runtime. |
| `ASSISTANT_SIGNING_SECRET` | Set a cryptographically random, deployment-specific runtime secret of at least 32 bytes. This signs session and continuation tickets. Rotation ends existing assistant turns. |
| Existing Supabase server bindings | The same CitySight server URL and privileged RPC credential used by the existing data service. The browser receives no assistant management credentials. |

Apply `20261128160000_citysight_assistant_accounting.sql` once through the authorised Supabase migration API. Match the migration name and checksum against the ledger before applying it. Verify RLS on all three new tables, direct-access denial for browser roles, and service-only execution on all four RPCs. The assistant uses this ledger for all preview deployments combined. Retain it across releases and rollbacks.

An operator can inspect `select public.citysight_assistant_usage()` with authorised privileges. `accountedNanoUSD` includes conservative unresolved holds. Divide by one billion for USD. The ledger excludes cached-token discounts and is conservative relative to the provider's invoice. A single unreported call can hold about $0.42 until it is independently reconciled. The application ceiling covers model calls made through this CitySight route. Other applications with the same key can accrue their own usage.

To disable the feature, remove the deployment-specific flag and redeploy the same commit. Protection, the existing planner, genuine cached datasets and local scenarios continue independently. To stop provider calls immediately, revoke the key in the issuing OpenAI project. Removing a Vercel variable takes effect on new deployments. Credentials are never passed to the model or entered into a CitySight chat. [CitySight environment settings](https://vercel.com/kris33814-1333/citysight/settings/environment-variables) · [Protocol and cost controls](PROTOCOL.md)
