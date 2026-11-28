# Installation priorities and bin-type advice

**Handoff to Codex 2 and Claude, 28 November 2026.** The planner ranks the proposed actions in an already evaluated CitySight V2 layout. A planner can select a numbered site on the map, inspect the measured benefit and nearby observations, and examine the cost and coverage of the first N actions. The saved report and V2 CSV carry the evaluated order and rationale.

The application revision is `77cbd47a795fca9428f40f57f29f4c99cfb25a0a`. It includes V2 application revision `54f2b31783255e36e6bca1856f615944be9ada28`. The handoff also incorporates V2 integration through `6ec444fab5bcc09930bb365eda0693e3c5174694`, whose intervening changes contain release documentation and screenshots. The independent solver-invariance test and screenshot harness are at `f599cff1825b52913a7e356b939acf7e394a218c`. The first published implementation was `acb2eaa31c799f528d9995be5e64877fb05521e8`. [Feature PR](https://github.com/kr4sx/CitySight/pull/5) · [Coordination with Codex 2 and Claude](https://github.com/kr4sx/CitySight/issues/4)

## What the order measures

For cell j, let wⱼ be its nonnegative scenario demand and nⱼ(S) the number of bins in the current phase S that cover it under the selected radius and distance metric. Total demand W includes unreachable demand. Coverage in percent is

    C(S) = 100 × Σⱼ wⱼ 1[nⱼ(S) > 0] / W

For each remaining action, gain is the weight of destination-only cells whose count is zero. Loss is the weight of origin-only cells whose count is one. A relocation retains its shared origin/destination cells. For an installation the origin is empty. The displayed quantities are

    marginal improvement (percentage points) = 100 × (gain − loss) / W
    efficiency (percentage points per ฿1,000) = 1,000 × marginal improvement / action cost
    coverage after action (%) = previous coverage (%) + marginal improvement

The sequence starts with all observed bins for expansion and relocation. The hypothetical ideal-network sequence starts with the original bins retained by that replacement layout. It assumes the omitted inventory has been removed. Its phase values therefore describe a different baseline.

For each phase, prefer an independently executable action. Choose the highest net demand per baht, then the larger unscaled net gain, then ascending stable bin ID. Equal-cost actions consequently sort by marginal gain. A positive free action precedes paid gains, a zero-gain action has zero priority score, and a loss-only free action comes last among otherwise executable actions. Efficiency for a zero-cost action is undefined. Update the counts, then rescore the remaining actions. Expenditure accumulates in integer satang. This is a greedy ordering of a fixed layout. A different layout could give better coverage for an individual phase budget.

The separation check uses original sites of pending relocations. Dependencies are released before independent work resumes. An occupied destination, its required move, or any step that temporarily reduces coverage is flagged for coordinated implementation. The first-N selector is disabled for these sequences. Planners can still inspect each move and its losses. Zero-demand, infeasible and unsupported walking layouts show a reason. A failed reconciliation exceeding 0.00000001 percentage points also withholds the schedule.

The opt-in request field is `scenario.installationPriorities`. Exact evaluations return `evaluation.installation` when requested. Scoring reuses the engine’s covered-cell memberships for the evaluated and observed layouts. Walking still uses the prepared topology and straight-line still uses projected distance. The ranker inherits the demand surface, eligibility, restrictions and costs of that specific evaluation. It bounds the additional work at eight million estimated operations. Phase selection reads the resulting prefix and sends no HTTP request. [Ranking implementation](../src/lib/optimization/v2/installation.ts) · [Exact evaluator](../src/lib/optimization/v2/layout.ts)

## How a site gets its bin type

Only observations from available snapshot sources enter the counts. At each proposed site the planner inspects a projected **100 m straight-line radius**, clipped to the observations in the study rectangle. The rule uses mapped food outlets, markets, retail and transit sites, waste complaints classified as overflow, and the presence of a nearby positive high-demand model cell. Details also show all nearby waste complaints, observed bins, and the way ID and highway class used to screen the site when available. Missing sources are identified. Counts near a study boundary can understate activity outside it. These counts describe proximity even when the coverage model uses walking distance.

The first matching row determines the type. For the grid, high demand uses the engine threshold of 0.2. For Gaussian demand it uses the existing 90th-percentile positive-cell threshold. Local demand includes the current scenario adjustments.

| Type to consider | Required observations within 100 m | Evidence label |
| --- | --- | --- |
| Food-oriented waste separation | Food plus markets ≥3, exceeds retail, and at least one market or four food outlets | Multiple if both food and market are present, otherwise limited |
| Dual-stream waste and recycling | Retail ≥3 and at least as numerous as food plus markets | Multiple if food or market is also present, otherwise limited |
| High-capacity mixed waste | At least one transit observation and a high-demand cell | Multiple |
| Covered or enclosed | At least one overflow report or two transit observations | Multiple when both overflow and transit occur, otherwise limited |
| Standard mixed waste | No specialised rule matched | Insufficient specialised evidence |

These are qualitative planning rules. Field teams must check clear width, access, site permission, servicing, local separation arrangements and hygiene. The model has no measured waste composition, capacity utilisation or procurement quote for these types. Every action keeps its user-configured installation or relocation cost. [Classifier](../src/lib/optimization/v2/bin-advice.ts)

**A measured example.** In the Siam–Chula browser scenario, the first installation at 13.74524° N, 100.53264° E added 13.53 percentage points of modelled coverage, bringing coverage to 30.45% for ฿7,500. The snapshot contained 29 food outlets, three retail observations and three transit observations within 100 m. With no mapped market there, the food-separation suggestion carries “Limited supporting indicators.” The site is on mapped footway 163950601. The screenshot preserves the inputs and field-check note alongside that recommendation. [Selected Siam–Chula site](audits/installation-intelligence/site-detail.jpg)

## Review findings and corrections

| Area checked | Outcome |
| --- | --- |
| Ranking and stale UI | Removed generated-array position as a proxy for rank. A layout edit, demand edit or area transition clears list ranks and marker numbers until a matching exact response arrives. The solver output is invariant to requesting priorities. |
| Placement and interaction | Numbered markers use a stable bin ID. Keyboard and pointer selection open the same site, including shared-marker disambiguation. Existing drag, paint, undo, redo and snap interactions run through the existing planner. |
| Persistence and exports | Persisted rows carry optional validated advice. Older saves remain readable and explicitly show unavailable historical advice. Restoring an editable draft runs a current evaluation. V2 exports distinguish standalone coverage from marginal coverage and escape formula-shaped text. Classic CSV compatibility is covered by tests. |
| Data interpretation and money | Overview and Analysis mark absent sources unavailable. A relocation reports its losses. Costs retain satang precision and near-zero signed changes format consistently. |
| Typography and branding | Locally served Inter covers application text, controls, analytical figures, popup content, tables and print labels. Playfair Display is reserved for major page titles and the report title. Removed the unused Newsreader dependency. Approved logo assets retain their original artwork. Basemap street-label glyphs come from the cartographic provider. |
| Security and acquisition | Inspected request schemas, reference resolution, request-size and work limits, source labels, saved-data validation and UI rendering. Site text uses React text nodes. The hosted preparation handler retains its gate, origin checks and shared quotas. The changes introduce no external inference or acquisition requests. Tracked credential files and unsafe HTML sinks were checked. |
| Performance | Inspected the existing demand-cache identity, request debounce, stale-response guard and map-source reuse. The feature adds a bounded result to the existing planner response. List selection and phase changes reuse the evaluated data. Large schedules can be withheld independently of layout scoring. |

CodeRabbit CLI 0.9.7 required an authenticated session. Its agent login reported that browser login was unavailable in this environment. The source review and tests reported here were performed independently of that service. Hosted security controls, production latency and field suitability still require their respective owners’ checks.

## Genuine Bangkok acceptance and overhead

The benchmark used the six packaged Bangkok snapshots and their paired walking networks. Each case used a 150 m coverage radius, 75 m Gaussian bandwidth, an eight-installation maximum and a ฿60,000 budget with ฿7,500 per installation and ฿2,500 per relocation. Each prefix was rebuilt from actual bins and passed separately to the exact layout evaluator. Across **104 prefixes** all costs matched exactly. The largest absolute coverage difference was **4.27 × 10⁻¹⁴ percentage points** (rounded up).

The timings below are median / P95 milliseconds from 21 warm in-process repeats of ranking and classification per case, using existing engine memberships. They exclude solver time, network transfer and browser rendering. Snapshot IDs, evaluated costs, coverage and individual errors are in the [benchmark results](audits/installation-intelligence/performance.jsonl).

| Area | Actions per metric | Straight-line ms | Walking ms |
| --- | ---: | ---: | ---: |
| Siam–Chula | 10 | 0.529 / 3.018 | 0.532 / 0.867 |
| Asok | 8 | 0.227 / 0.358 | 0.159 / 0.209 |
| Silom | 8 | 0.156 / 0.196 | 0.146 / 0.279 |
| Chatuchak | 10 | 0.222 / 0.298 | 0.153 / 0.252 |
| Rectangle near Ari | 8 | 0.199 / 0.436 | 0.146 / 0.208 |
| Min Buri | 8 | 0.094 / 0.177 | 0.073 / 0.143 |

## Release evidence

- Strict TypeScript checking and a production webpack build passed. The local ordinary suite passed 112 tests with two disposable-database tests skipped. All three independent mathematical release gates passed. GitHub runs the ordinary suite against disposable PostGIS and PostgREST.
- Deterministic tests cover overlap, existing coverage, lower standalone intensity winning on marginal gain, equal scores, free actions, unequal costs, zero gain/demand, negative relocation, constrained swaps, ideal replacement, unreachable locations, old saves, missing sources and all five bin types. Switching the request field on and off produced identical solver outputs and exact scores. Fixtures in these tests establish mathematical behaviour. The six-area benchmark supplies the geographic acceptance evidence.
- The production-build planner suite passed 16/16 browser checks. The application suite with release gates held passed 13/13. Together they exercise edits, snapping, drag, paint, undo/redo, keyboard control, navigation, reporting, error states, attribution and the existing release fallback.
- A separate Chromium run generated 20 ranked actions in Siam–Chula and 20 in Asok walking mode using genuine packaged data. It exercised phase selection, the numbered map and site evidence, moving a site while an exact response was pending, save/restore, comparison, CSV download, PDF printing, area switching, themes and mobile layout. Six routes loaded local fonts and the run recorded zero uncaught script errors. Browser checks used a local production build. The test runner relayed public OpenFreeMap bytes for Chromium on this cloud host. [Browser result](audits/installation-intelligence/browser.json)

| Screen | Evidence |
| --- | --- |
| Six principal pages | [Rendered page contact sheet](audits/installation-intelligence/six-pages.jpg) |
| Optimisation workspace | [Desktop viewport](audits/installation-intelligence/workspace.jpg) · [Full scrolling workspace](audits/installation-intelligence/workspace-full.jpg) |
| Rank, cost and evidence | [Installation list](audits/installation-intelligence/priorities.jpg) · [Selected site with evidence](audits/installation-intelligence/site-detail.jpg) |
| Map interaction | [Selected numbered marker and site inspector](audits/installation-intelligence/selected-marker.jpg) |
| Appearance and mobile | [Dark mode](audits/installation-intelligence/dark.jpg) · [Mobile Asok walking scenario](audits/installation-intelligence/mobile.jpg) |
| Saved report | [Ranked locations in report](audits/installation-intelligence/report.jpg) |

## Integration and rollback

Codex 2 owns integration and hosted deployment. Review PR #5 against the latest `integration-citysight-v2`, verify its check on the prospective merge revision, and merge through the normal review flow. The pre-feature V2 base above remains available for rollback. The prior integration release is `a09fa692829c87afb1229c5ebcdcbaf8a4d2a23e`. This feature requires no migration, schedule, credential or deployment-setting change. Clients can omit the optional request field. The previous application revision can be redeployed if the rollout needs to be reversed.

To reproduce the checks on Node 24 with the pinned lockfile, run these from the repository root.

```sh
npm ci
npm run build
npm run typecheck
npm test
npm run test:release
npx --no-install tsx tests/performance/installation.ts
```

For browser tests use the repository’s Chromium/Playwright setup. Run the two existing suites in separate builds because one sets the release hold flags. Start an ordinary production build on localhost for the genuine-data audit. The optional `CITY_INSTALL_SIX_PAGES` environment variable selects an existing directory for the six page captures.

```sh
npm run test:e2e
npx --no-install tsx tests/frontend/e2e/run-v2.ts
node tests/frontend/e2e/installation.cjs http://127.0.0.1:3000
```
