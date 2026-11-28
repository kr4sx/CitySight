# Data engineering status

Foundation verified on main at 025792886bb7be62df5c040690231b2ffead637f. Shared contracts are frozen. Work derives from the supplied BinSight specification.

| Milestone | Revision | Evidence and action |
| --- | --- | --- |
| Database schema and RPCs | 5299c1c4efdb8c69dfe716db2443b7003c077d2e | Published for Codex 2 review. See DATABASE_HANDOFF.md. Apply once after checking ledger and permissions. Production execution pending. |
| Real-data adapters | 13241d3ce6b0f66e82266c153a7311691094dabd | Typecheck passed. Proxy denied public-source access. Use production egress for live checks. |
| Persistence and data API | bd7526756514f4d3d81984ca2dbc74d0ab7231e5 | Typecheck passed. Base DDL applied to a disposable PostGIS instance. Production validation pending. |
| Pedestrian pipeline and endpoints | ee819af179b6c231e06de300b23c6a72a86d6f50 | Both routes build. Fixtures verify direction, barriers, original node identity and grade separation. Genuine extract awaits authorized egress. |
| Quality audits and integration tests | 72c9630e2daf87baa081474f65e1405653ebe0a2 | SQL transaction assertions, typecheck, production build and 10 tests passed locally, including Next and PostgREST. See DATA_QUALITY.md for the reproducible checks. Codex 2 should run the provider, hosted scheduler and deployment audits. |
| Queue permissions and final verification | 1f9aca562abaec717ddf103242dbfdf7c75d47ab | All three migrations applied locally on PostgreSQL 17.6, PostGIS 3.3.7, Vault 0.3.1, pg_net 0.19.5 and pg_cron 1.6.4. Database and scheduler SQL assertions passed. Fresh disposable build and 11 tests passed with zero skips. Codex 2 must include the third migration before any authenticated refresh. |

Real source acquisition and the versioned pilot artifact remain blocked by the cloud egress policy. The approved provider destinations needed are publicapi.traffy.in.th, overpass-api.de and api.openstreetmap.org. The combined integration status has no verified preview URL. Codex 2 should share the tested deployment SHA and read-only audit output after provisioning. Git pushes succeeded; the GitHub GraphQL endpoint returned Forbidden when creating the integration PR.
