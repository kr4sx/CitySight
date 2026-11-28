# Assistant geographical verification

Six focused tests cover offline landmark search and ambiguity, rectangle geometry, Bangkok boundaries, typed tool arguments, cache-only reads, quantity and identity checks, quota responses and stale workspace changes. Run `node --import tsx --test tests/assistant/area.test.ts`.

## Browser

Chromium opened the enabled local application at 1440 × 900. The browser test scripted model tool choices, then used the panel, registered dashboard handlers, local gazetteer, genuine area resolver and shared workspace state. It sent no OpenAI requests. Only the uncached-area miss and failing provider response were simulated.

| Request | Observed browser and dashboard result |
| --- | --- |
| Select the prepared Asok area | Selected the returned rectangle and verified the displayed snapshot ID. The genuine snapshot contains 222 observations, 450 streets, two Traffy observations and a walking network. |
| Study a 500 m radius around Siam Paragon | Resolved Wikidata Q972334 at 100.535° E, 13.746389° N. The panel disclosed the enclosing-square approximation. The visible dashboard loaded the derived rectangle with 221 observations, 513 streets, 23 Traffy observations and a walking network. |
| Check a radius lying outside the Bangkok boundary | The resolver rejected the proposed rectangle, the tool returned the geographical validation error and the previous area stayed selected. |
| Open Data Sources in dark mode, then change theme manually | The tool waited for the actual page, the application visibly changed theme, and an inspection after manual theme selection reported the updated dashboard state. |
| Decline uncached observations | The previous snapshot stayed active and the browser issued no acquisition request. |
| Attempt a programmatic confirmation | Calling the confirmation button's DOM `click()` produced no grant and no acquisition request. |
| Confirm acquisition, then encounter provider cooldown | A physical browser click issued exactly one POST carrying the agreed rectangle and complete-source requirement. The tool reported the 75-second controlled cooldown and preserved the previous snapshot. |

The browser records include snapshot identities, displayed tool data and source timestamps. Run `areaAssistantBrowser(page, origin)` with a fresh Playwright page on an enabled preview or local build. [Browser results](./AREA_BROWSER.json) · [Browser test](../../tests/frontend/e2e/assistant-area.cjs)

## Database and provider failure

`bash tests/integration/initial-area-cache.sh` passed with a disposable, network-isolated PostgreSQL/PostGIS container. Production route code called the actual lease and completion SQL functions under the service role. The provider transports simulated a successful OpenStreetMap response and a Traffy 429 for 75 seconds. The HTTP response propagated Traffy's cooldown. SQL confirmed exactly one acquisition attempt, no outstanding lease, no payload or snapshot ID, no readable area and one active provider cooldown. The migration, RLS, contention and legacy dashboard assertions in the same suite also passed. [Route and SQL test](../../tests/integration/assistant-area-acquisition.ts)
