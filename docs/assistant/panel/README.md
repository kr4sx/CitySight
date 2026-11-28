# Assistant panel browser acceptance

The Chromium run used the local production build at `c16d4cd` with a deterministic model-turn stream. Browser tool handlers, page navigation, geographical lookup, snapshot resolution and mathematical responses used the actual application. The run did not send a paid model request or perform external data acquisition.

| Check | Recorded result |
| --- | --- |
| Real Siam–Chula study area | 410 observations, 1,183 street ways |
| THB 15,000 budget | Generated 7 total bins at THB 15,000 with 39.03745077393931% modelled coverage |
| Numerical grounding | The generated layout, subsequent exact evaluation and captured optimisation HTTP response agreed |
| Geographical control | Selected a prepared area, resolved Siam Paragon to its gazetteer point and constructed the requested 500 m bounding rectangle |
| Consent | Decline produced no action. A grant without prior confirmation was rejected. A JavaScript-generated click could not approve it. A genuine browser click selected an already cached rectangle with no acquisition request |
| Desktop | Open panel occupied space above the workspace; dashboard controls remained available |
| Mobile | 390 px dark-mode viewport had no document-level horizontal overflow. Escape returned focus to the launcher |
| Tool sequencing | A 45% target request selected verified walking routes and movable inventory; a subsequent demand dab changed the current scenario |
| Installation and reporting | Selected a ranked site, inspected its bin-type evidence, saved the plan, opened the report and downloaded the real CSV |
| Comparisons | Ran and saved two budget variants, verified their coverage metrics and opened the comparison view |
| Stale requests | Changing a planner setting during a delayed model reply prevented the proposed call. Approval for one rectangle could not authorise different coordinates |
| Recovery | A provider error and a cancelled request left the dashboard usable; a follow-up changed the actual dashboard theme |

[Recorded results](local-browser.json) · [Desktop launcher and suggested requests](desktop-assistant.webp) · [Exact evaluation card and active planner](desktop-exact-results.webp) · [Mobile dark mode](mobile-dark-assistant.webp)

Reproduce with the assistant feature enabled and genuine local snapshots available. The test harness accepts an isolated application origin through `BINSIGHT_URL`. It scripts the model endpoint only. The deployed provider and accounting checks are separate from these browser checks.

```sh
BINSIGHT_URL=http://localhost:3000 node tests/frontend/e2e/assistant-panel.cjs
```
