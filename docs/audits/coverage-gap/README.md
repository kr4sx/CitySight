# Diagnosing the 100% Bangkok target

The 93.8% result was correct for the screened sites and model in the screenshot. An optimisation defect caused the application to recommend excessive installations after the requested coverage proved unattainable. The original shortfall path skipped the site-removal pass that ran for successful target searches.

| Fixed-bin model on the same snapshot | Previously reported layout | Corrected layout |
| --- | ---: | ---: |
| Original bins retained | 5 | 5 |
| New installations | 62 | 49 |
| Total cost, THB | 465,000 | 367,500 |
| Modelled coverage | 93.8167431972% | 93.8167431972% |
| Covered positive-demand cells | 839 | 839 |
| Uncovered high-demand cells | 6 | 6 |
| Demand-weighted mean distance | 86.67 m | 90.08 m |

Removing 13 installations saves 97,500 THB under the supplied costs. The average distance increases because minimising the number of additions at a fixed coverage radius need not minimise distance. A bounded branch-and-bound count proof and a separate integer-programming audit establish that 49 is the smallest number of new installations that covers this union with the five originals fixed. No legal selection from the sampled sites reaches the original 100% target.

## Reproducing the scene

The original engine at `ae943790a6c88090020f164d08621bcf5c3a5d33` reproduces all the displayed figures on the immutable, genuine V2 Siam–Chula rectangle. Its baseline was 16.918776607% coverage, 302.2862 m weighted mean distance and 87 uncovered high-demand cells. The model uses a 150 m straight-line service radius, 20 m minimum separation, Gaussian smoothing with 75 m bandwidth, no manual adjustments, fixed existing bins, and demand weights (complaints 0.4, food 0.25, markets 0.15, retail 0.1, transit 0.1). It allows 100 installations at 7,500 THB each under a 1,500,000 THB cap. The reported scene was reconstructed from those observations and settings. No browser session export was available. Of 42 comparisons across two distance modes, seven radii and three bandwidths, only this case reproduced both 62 new bins and the displayed 93.8%. The snapshot identity, full wire scenario, original bin identities and coordinates are preserved. [Original layout](reported-layout.json) · [Sweep using the original implementation](settings-sweep.csv)

## Checking every cell

An independent enumerator takes the published demand weights/grid, candidate list and exact layout coordinates as inputs. It implements the local metric projection and computes distances directly to all 531 eligible sampled sites, the five originals and every bin in each layout. It does not call the engine's coverage, distance, routing or candidate-membership functions to obtain its masks. The output is compared cell by cell with the live engine's evaluations for both layouts. Both masks coincide with the union of all screened sites and original bins. This union relaxes spending, installation count and mutual separation. It bounds every feasible layout on these sampled sites.

There are 957 demand-grid cells. Of the 946 positive-demand cells, 107 fall outside 150 m of every sampled site and original bin. Their demand is 1.49756209651 of 24.21963286145 total. This entire residual has a single primary cause, insufficient candidate proximity. Walking connectivity, budget exhaustion, greedy blocking and the installation ceiling account for zero of this residual. The heatmap interpolates between discrete cell centres; visible pixels are not supplementary measured demand.

All 107 uncovered cell centres have some excluded geometry or node-placement evidence within 150 m. This proximity flag is contextual. An additional geometric check relaxed local node screening and sampling and measured distance to raw segments in otherwise eligible road classes. Fourteen uncovered centres were within 150 m of one of those relaxed segments. The result therefore cannot certify infeasibility if candidate spacing, siting rules or mapped geometry change. Keeping existing installation screening preserves safety and separation. The per-cell CSV gives coordinates, mass, nearest bin before and after correction, nearest existing bin, nearest candidate, the continuous-segment distance, screening evidence and every causal flag. [Cell audit](uncovered-cells.csv) · [Exact summary and provenance](diagnosis.json)

## Choosing fewer installations

The prior greedy layout contained four additions with literally zero exclusive demand (`new:2`, `new:17`, `new:25`, `new:33`). Three original bins also had zero exclusive demand and were retained. Removing redundant additions alone reduces the new count to 58. Rebuilding the cover by prioritising cells with fewer eligible sites, then pruning again, finds 52. For bounded fixed-bin problems already serving the entire candidate union, an exact equal-cost set-cover solver improves the incumbent. Its rows represent positive cells that still need an installation after fixed-bin coverage; its columns represent candidate sites. The solver checks dominance, mandatory sites and a bounded branch-and-bound tree. The engine checks the witness against the original cell rows, site eligibility, separation and layout limits and then runs exact layout evaluation. A complete lower-bound proof and a feasible witness of the same count certify the count for this fallback. If the bounds or work limits prevent proof, the layout retains its heuristic interpretation.

For general edited layouts, the diagnostics return a screened-set upper bound and a second bound that additionally includes the submitted positions. This prevents an on-street manual placement between sampled sites from invalidating the displayed explanation. Distances use exact multi-source walking shortest paths when walking is selected. Unsnappable or disconnected cells have no finite walking distance. Coverage of excluded or unreachable demand remains in the denominator. The solver reports union, budget and installation-limit certificates separately. A search that stops on local marginal gain, separation or a work limit without a certificate reports a heuristic shortfall.

Run `npx --no-install tsx tests/optimization/coverage-gap-audit.ts` from the repository root. Adding `--write` regenerates the summary and the per-cell CSV.
