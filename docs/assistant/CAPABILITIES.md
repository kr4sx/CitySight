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
