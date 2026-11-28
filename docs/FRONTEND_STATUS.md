# Frontend status (Claude)

Branch `claude/binsight-frontend-planner-gtcsni`, mirrored to `feat/frontend-planner`. Builds on `integration` (merged at `4256915`, engine release gates passing). No hosted preview has been tested: none is published yet.

## Milestones

| Commit | Content |
| --- | --- |
| `180040f` | Design system, shell, session state, georeferenced heatmap, Overview, Analysis, V2 planner core, release-gate holds, MapLibre 6 worker, fixture API |
| `d8bfadd` | Scenarios, Reports, Data sources, frontend unit tests |
| `8d7bef5` | Browser harness, V2 planner suite, markers yield to paint strokes |
| this commit | Overlay anchoring above basemap geometry, heatmap scenes, app suite, live suite, `NEXT_PUBLIC_ENGINE_GATES_HOLD` rollback switch, merge of `integration` |

## Pages

| Route | What it does |
| --- | --- |
| `/` Overview | V1 zero-budget baseline KPIs (mapped bins, complaints, coverage today, high-demand gaps), V2 Gaussian σ75 continuous surface, data-derived insights (shown only when values exist), freshness, CTA |
| `/analysis` | Observed / Mapped / Modelled layer groups with counts and unavailable-source signals, street classes (installation lead / routing-only / not walkable / excluded vertices), Gaussian vs 50 m grid, bandwidth, opacity, Light/Dark/Focus, point and cell inspection, labelled V1 grid fallback |
| `/optimise` | V2 planner (below). `?classic=1` or an absent V2 route → classic V1 form, presets, ranked list, checklist, save |
| `/scenarios` | Stored outputs only (never recalculated), comparability warnings vs a selectable reference, gain and ฿/pp (positive gain only), report/delete |
| `/reports` | Printable report (16 mm, no chrome, DEMO watermark), assumptions, provenance, limitations, field checks; legacy CSV (straight-line only) and versioned CSV with `distance_method` and `data_mode` |
| `/data-sources` | Source status, counts, retrieval time/age, notes, attribution, caveats, planner capabilities and gate state, explicit real/demo switch, public re-read |

## Planner interaction matrix (verified in `run-v2.ts` unless noted)

| Interaction | Behaviour |
| --- | --- |
| Load | Evaluates the existing network only; never generates automatically |
| Generate | Explicit button; result discarded if the plan changed while it ran (unit) |
| Drag | Markers are focusable DOM buttons; candidate dots plus a 28 px snap ring while dragging; drop snaps to a candidate (or the original site); otherwise reverts with a notice; outside bbox reverts; exactly one `compare` per drop, no re-optimisation |
| Inspector | Opens after the drop only; engine covered/exclusive demand, cost, moved distance, every issue code with plain-language copy, explicit suggested-snap button, reset, fix/unfix, remove, "To map centre" keyboard alternative (candidate within 60 m); Escape closes |
| History | Undo/redo (100 snapshots, layout + adjustments), reset bin, reset layout, reset demand; Ctrl/Cmd+Z |
| Modes | Expansion, Relocation (fixed IDs → `movableBinIds` complement, engine `relocate` action drives arrows), Ideal (starts empty, ghosts for observed baskets, count funding when budget unset) |
| Demand painting | Add/Reduce/Erase; pan/zoom handlers disabled only while a paint tool is active and restored on exit (verified); markers ignore pointer while painting; dabs every ½ radius; default peak 0.06; 32-adjustment wire cap with counter and truncation notice; "Apply at centre" touch/keyboard alternative |
| Demand model | Presets sent as explicit weights (never server preset IDs); bandwidth 15–300 m; normalised weights echoed from engine |
| Distance | Walking offered only for real data with a matching compact network (never demo, F39); walking coverage drawn as covered cells, never circles |
| Async | 300 ms debounce, AbortController, exact edit-sequence acceptance, remembered failed sequence (no retry loop), explicit Retry, previous metrics dimmed and labelled while recalculating or failed |
| Comparison | When the layout differs from the recommendation, one `compare` call scores both under current assumptions; the strip shows the delta |
| Validity | A result is labelled Valid only if feasible, no unroutable walking sites, network supported, gates open and coverage known; otherwise "Exploratory" with reasons, carried into saved scenarios and reports |
| Save | Settings, evaluated layout, original recommendation, metrics, recommendation metrics, costs, issues, network summary, demand stamp, source dates, warnings, V1-shaped report projection (sessionStorage `binsight.session.v1`) |

## Continuous heatmap

`src/components/map/heatmap.ts`: rebuilds the lattice from `cell:col:row`, infers spacing and origin from interior centres, adds 2 cells of zero padding, applies separable clamped Catmull–Rom at k = max(4, min(16, ⌊1400/max(w,h)⌋)) with pixel-centre alignment, uses the specified 8-stop ramp with smoothstep (alpha^0.8 on dark/focus), and renders one MapLibre `image` source (linear resampling, zero fade). It is cached by FNV hash of cell IDs and 1e-6-quantised scores plus scale and tone. There is no second kernel. Analysis and Overview use the 99.5th-percentile scale; the planner freezes the first non-zero maximum until Rescale. Overlays are anchored above all basemap fills and lines and below the labels that follow them.

## Design system

Tokens are in `src/styles/globals.css` (`@theme`): forest/sage/ivory palette from the specification, semantic success/warning/critical, `demand` amber reserved for modelled demand, and muted point hues so the surface dominates. Newsreader 500 is used for H1–H3, Inter for UI, tabular numerals for metrics, and a 2 px focus outline. Cards are 14 px with 1 px borders; shadows appear only on floating map panels. There is a 248 px forest sidebar at ≥1024 px, and below that a 56 px header plus a 280 px/85vw drawer (Escape closes). Provenance tags (Observed / Mapped / Modelled / Scenario) are used consistently. The brand is in `src/components/brand/Brand.tsx`: a lens-on-stem mark, the CitySight wordmark, and a hand-drawn line sketch (shophouses, viaduct, street basket) used in the sidebar, empty states and the CTA. The product name comes from `BRAND` in `src/components/lib/config.ts`.

## Fixture-dependent vs real

- **Fixture only (local/test):** `tests/frontend/fixture/dataset.ts` holds the synthetic pilot-shaped dataset, compact network with placement evidence, and the production-shaped demo. `npm run mock:api` serves it on :4010 and forwards optimisation to the real engine modules. `NEXT_PUBLIC_API_BASE` shows a "LOCAL FIXTURE API" banner on every page and must be unset on deployments. Browser suites intercept only `/api/data*` and the pedestrian network.
- **Real API dependencies:** `GET /api/data` (real and demo), `HEAD/GET /api/data/pedestrian-network/v2/planning`, `POST /api/optimize`, `POST /api/optimize/v2` (demand, prepare, generate, evaluate, compare), the GET 405 probe, and the OpenFreeMap styles.

## Test results (this commit, local, Node 22.23.5)

| Level | Result |
| --- | --- |
| Typecheck | `npm run typecheck` passes |
| Unit (`npm test`) | 63/63, including 33 frontend tests: heatmap interpolation (exact at centres, no new extrema, the engine's own Gaussian not re-smoothed), ramp/scale, reducer sequencing (stale, failure, history, generation discard), adapter through the real engine (generate → evaluate reproduces, single compare per edit, exact coordinates, relocation identity, walking validity), CSV, comparability, brush, vendored-worker identity |
| Engine release gate | `npm run test:release` 3/3 |
| Production build | `next build --webpack` passes |
| `run-v2.ts` (fresh build, gates open, real local engine) | 16/16 |
| `heatmap-visual.mts` (light/dark/focus × fit/+2 zoom, σ 40/150 m) | 4/4; image URL and corners unchanged by camera moves |
| `run.ts` (fresh build with `NEXT_PUBLIC_ENGINE_GATES_HOLD=placement,walking`) | 13/13: six-page navigation, loading, 503 + Retry (no silent demo), demo confirmation, analysis toggles/method/bandwidth/inspection/dark, unavailable source, held generation/walking/classic, classic legacy CSV, 390 px drawer and overflow on every page, attribution, skip link |
| `live.ts` | Not run against a deployment (none published). Locally it correctly fails on the missing Supabase binding |

Screenshots land in `test-results/frontend/` (git-ignored). Every run reviewed: overview, analysis light/dark/focus, planner existing/generated/dragged/painted/relocation/ideal/walking/gate-held, mobile pages, scenarios, report (screen and print).

## Integration requirements for Codex 2

1. Merge this branch. It adds `mock:api` and `test:e2e` npm scripts and keeps `test:release`, `prebuild` and `predev`.
2. MapLibre worker: the frontend serves the committed, byte-identical `public/vendor/maplibre-gl-worker-6.20.0.mjs` (tested). Your `scripts/maplibre-worker.mjs` copy to `public/vendor/maplibre/` is unused by the app. Keep one mechanism. If you prefer yours, change `MAPLIBRE_WORKER` in `BinMap.tsx` and drop the asset test. On a MapLibre upgrade, re-copy and rename the asset.
3. Release gates are open (`releaseGates.ts`). To roll back without a code change, build with `NEXT_PUBLIC_ENGINE_GATES_HOLD=placement,walking`.
4. On a preview: `BINSIGHT_URL=<origin> npx tsx tests/frontend/e2e/live.ts`, then `BINSIGHT_URL=<origin> npx tsx tests/frontend/e2e/run-v2.ts`. Live mode does no interception, so its drag and paint assertions run against the fixture-shaped geometry and need real-data adaptation before they count as acceptance. Set `CHROMIUM_PATH` if needed.
5. Keep `NEXT_PUBLIC_API_BASE` unset on deployments.

## Known issues and limitations

- Product name: the integration docs fix "CitySight" (the brief said BinSight). It is one constant if this changes.
- Not tested against real Supabase data or the real compact network together. Real `/api/data` needs hosted bindings, and the fixture dataset cannot be paired with the real extract.
- Fixture streets are a synthetic lattice, so in local screenshots they don't align with basemap streets. Real data will.
- MapLibre point layers are picked by pointer only. Keyboard users use bin markers (buttons), the layout list, and layer counts. Feature inspection of points by keyboard is not provided.
- The mobile planner stacks the metrics strip (3 rows) above the map. It is usable at 390 px but needs scrolling.
- The GET capability probe of the POST-only V2 route logs a 405 in the browser console by design.
- Legacy CSV is offered only for straight-line scenarios. Walking exports use the versioned header.
- Physical-device testing (iPhone/iPad) has not been done. Mobile results come from Chromium emulation at 390×844.
