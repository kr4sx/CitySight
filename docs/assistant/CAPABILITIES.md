# Planning assistant capability audit

The feature starts from the combined V2 dashboard at `e690575`. This inventory covers the application routes, shared state and API entry points reviewed before integration.

| Dashboard surface | Authoritative implementation | Assistant entry points |
| --- | --- | --- |
| Study area, location picker, prepared and custom rectangles | AppState, StudyAreaPicker, study-area rules and the resolve/prepare routes | Search for a place, construct and check a rectangle, select cached data, explicitly confirm acquisition |
| Overview and data sources | Current dataset, snapshot identity, source metadata and V1 baseline | Inspect active geography, timestamps, source completeness and counts, open the relevant page |
| Analysis map | AnalysisPage, useAreaPreference, MapDisplayControls, useDemandSurface and selection detail | Change layers, basemap and heat display, inspect ranked modelled cells and actual features |
| Planner settings and demand | PlanningPanel, usePlanner, planner history and V2 demand/prepare operations | Set objective, inventory, budget, costs, radius, weights, method and bandwidth, apply and remove signed brush adjustments |
| Layout and evaluation | PlannerWorkspace, placement gates, generate/evaluate routes and exact editor | Generate, evaluate, edit, undo, redo, inspect bounds and diagnostics |
| Installation priorities | Engine installation intelligence and site inspector | Rank phases, inspect cumulative expenditure, marginal gain, coordinated moves and site-specific bin advice |
| Scenarios and reports | SavedScenario store, shared planner state, comparison and report components, existing export formatters | Save a new named scenario, compare variants, reopen, report and export |
| Classic fallback | ClassicOptimise, runClassic and V1 route | Run and inspect a V1 budget scenario, change the classic catchment display |
| Navigation and personal workspace | AppShell, theme, local persistence | Open a page, change theme, inspect the current snapshot. Browser account, device storage and security settings are outside the model's authority. |

Actual tool names and verification limits are recorded with the release. Pan, zoom, print destination and file-save location are also available through their ordinary browser controls. Coverage represents modelled demand. Installation feasibility requires field verification.

## Tool directory

The browser and server use the same closed schema for each action. The route validates each proposed tool before signing it. Tool receipts contain real dashboard data, including typed errors. [Shared registry](../../src/lib/assistant/registry.ts)

| Request | Tools |
| --- | --- |
| “What data is available?” | `area_inspect`, `area_sources`, `area_overview` |
| “Use Asok” or “Find Siam Paragon and study its surroundings” | `area_prepared`, `area_search`, `area_radius`, `area_check`, `area_select_cached`, `area_acquire` |
| Open a page, change theme, review device reset | `area_navigate`, `area_theme`, `area_review_reset` |
| Change the Analysis heatmap or basemap and inspect actual features | `map_inspect`, `map_find`, `map_display`, `map_select`, `map_camera` |
| Change the objective, budget, inventory, costs, walking radius or separation | `planner_inspect`, `planner_settings` |
| Change demand factors, smoothing, presets and hypothetical additions or reductions | `planner_demand`, `planner_brush` |
| Prepare screened proposals, generate a plan or evaluate an exact layout | `planner_prepare`, `planner_generate`, `planner_evaluate` |
| Inspect bounds, gaps, priorities, individual sites and their bin types | `planner_diagnostics`, `planner_priorities`, `planner_select` |
| Modify a bin, undo/redo or change planner overlay visibility | `planner_layout`, `planner_display` |
| Keep, reopen, replace or delete a saved plan | `scenario_list`, `scenario_save`, `scenario_restore`, `scenario_overwrite`, `scenario_delete` |
| Compare changes in budget, routing, inventory or service radius | `scenario_run_comparison` (two or three variants) and `scenario_compare_saved` |
| Open or export a saved report | `scenario_report` (report, print view, current/legacy CSV and source CSV) |
| Reproduce the legacy straight-line model | `classic_settings`, `classic_generate`, `classic_save` |

The current V2 dashboard offers fixed and movable existing inventory. Historical ideal-network scenarios can be compared under the existing application rules. Site recommendations include procurement assumptions, marginal and cumulative modelled demand coverage, any coordinated relocation requirement and the need for site inspection. The assistant supports the existing target objective of minimising new installations with expenditure as a secondary preference. Independent minimum-expenditure optimisation is unsupported.

An unlisted or ambiguous place can require a more specific name or user-provided coordinates. A radius is represented by its enclosing rectangle. Browsers handle final print destinations and file saves. The assistant operates in English with multilingual place names in the available gazetteer. Open-ended answers about policy outside the CitySight dataset are outside the release scope. CitySight's existing attribution and competition disclosures apply. Competition eligibility has not been assessed.
