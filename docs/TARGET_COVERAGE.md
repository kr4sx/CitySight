# Target coverage

The budget objective uses the existing maximum marginal coverage heuristic. The target objective asks for a feasible layout covering at least the requested percentage of the total scenario demand. Its primary objective is the number of new installations. Among solutions with the same count, it prefers lower final expenditure. Costs include each installed bin and each original bin moved from its observed coordinate, in integer satang. Field verification is required at proposed sites. The search preserves all existing identities.

For cell weights $w_i$ and layout $L$, the coverage fraction is $\sum_i w_i [\min_{b\in L}d(i,b)\le r]/\sum_i w_i$. Every demand cell contributes to the denominator, including unreachable walking demand. The distance rule, radius, Gaussian surface, adjustment and placement checks match exact layout evaluation. A zero denominator or unsupported routing produces undefined coverage. A supported positive surface and zero mapped bins have zero mapped baseline coverage. The budgets, maximum additions, layout capacity, eligible sampled sites and site separation are hard constraints.

## Search and certificates

The fixed-bin problem is partial weighted set cover starting from the observed coverage. Greedy search adds the largest useful uncovered gain, capping that gain at the remaining target gap. With movable bins, it evaluates the demand lost at the previous position and gained at the proposed position. It tries positive-gain reassignments before adding a bin. When it finds a layout involving relocations, it also searches with the existing bins retained, sharing the candidate coverage memberships. Among target-reaching layouts it compares new counts and then final spend. If neither path reaches the target it returns the highest coverage it found. A deletion and restoration pass removes any individually redundant additions or charged moves that can be undone while preserving the target. The regular evaluator scores the final, exact coordinates.

Let $D$ be the mass required beyond baseline, $G$ the largest single candidate gain measured against that baseline, and $m$ the number of movable existing bins. A lower bound on additional installations is $\max(0,\lceil D/G\rceil-m)$ for $G>0$. Each new or moved bin can contribute at most $G$ beyond the original baseline. Keeping all original coverage while making every move is an optimistic relaxation. The implementation rounds the bound conservatively, handles $G=0$ separately, and caps very large bounds at 151, above the complete layout limit. It also calculates a coverage upper bound from the union of the baseline and all candidate memberships, ignoring conflicts. Floating-point mass comparisons allow a relative tolerance of 64 machine epsilons. Zero covered mass never satisfies a strictly positive requested percentage.

| Status | Interpretation |
| --- | --- |
| met | The returned feasible layout reaches the target. If its installation count equals the lower bound, the minimum count on the model’s candidate set is certified. The independently cheapest layout may have a different count. |
| infeasible_on_candidates | The relaxed union falls short or the lower bound exceeds an installation, capacity or budget ceiling. This certificate applies to the generated candidate set and the supplied model. |
| heuristic_shortfall | The search stopped below target without an impossibility certificate. Reported coverage and expenditure refer to the feasible layout actually found. |
| undefined | Demand has zero mass or the requested routing mode is unsupported. Coverage, baseline coverage and the lower bound are null. |

A gain-per-baht objective was considered. Using it as the primary score would change the planning question. On the exhaustive regression fixture, moving one mapped bin reaches 100% coverage with zero installations for 1.01 THB. Retaining it and purchasing one additional installation costs only 0.10 THB. The user-facing target objective selects the zero-installation layout. The server does not claim global expenditure optimality. Local search can miss improvements requiring simultaneous moves or a temporary loss of coverage.

## Verification

The regression suite exhausts small feasible layouts across 48 target, budget and policy combinations. It also compares against exhaustive coverage and count bounds on 24 multi-cell cases at three Bangkok latitudes. The fixtures include a disconnected two-component pedestrian graph where one movable bin can reach 75% coverage under the supplied constraints. The heuristic returns that feasible layout when asked for 100%. Excluding the other island’s installation and routing opportunities yields an upper-bound infeasibility certificate. Run `npx --no-install tsx --test tests/optimization/target.test.ts`.

The following local calculations used the genuine stored Siam–Chula snapshot (410 points and 1,182 streets), the area-aligned compact network, a 150 m radius, 75 m Gaussian bandwidth, 20 maximum additions, 150,000 THB ceiling, and installation and relocation costs of 7,500 and 2,500 THB. The OSM retrieval was 12:24:30.391 UTC and Traffy retrieval was 12:25:27.394 UTC on 28 November 2026. The walking model used a 35 m snap limit. These are modelled coverage percentages.

| Distance and bin rule | Target | Achieved | Additional bins | Expenditure (THB) | Outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| Straight-line, fixed | 25% | 25.34% | 1 | 7,500 | Met, count matches lower bound |
| Straight-line, movable | 25% | 27.27% | 0 | 2,500 | Met, count matches lower bound |
| Straight-line, fixed | 80% | 80.34% | 17 | 127,500 | Met, heuristic |
| Straight-line, movable | 80% | 80.27% | 13 | 110,000 | Met, heuristic |
| Walking, fixed | 25% | 25.63% | 8 | 60,000 | Met, heuristic |
| Walking, movable | 25% | 25.69% | 4 | 42,500 | Met, heuristic |
| Walking, fixed | 80% | 37.79% | 20 | 150,000 | Target infeasible on candidates |
| Walking, movable | 80% | 39.16% | 18 | 147,500 | Target infeasible on candidates |

For a local repeat, save the actual UrbanDataset and the corresponding compact network JSON. Use `npx --no-install tsx tests/optimization/target-audit.ts dataset.json network.json`. It also checks a 100% target in both policies and distance models. Later snapshot and model epochs can change the demand distribution.

## Corrective release audit

The target response now includes the relaxed coverage ceiling and the specific certificate when available. For unreachable targets, the engine first seeks the best coverage found and then tries to use fewer additions for that coverage. In bounded fixed-bin cases it can certify the minimum count for complete coverage of the attainable union. Opt-in exact evaluation includes positive uncovered-cell diagnoses and both the sampled-site union and the union extended to any manually submitted positions. On the reproduced 100% pilot target the corrected solver uses 49 additions to cover the same 839 cells as the original 62. [Reproduction, method and per-cell evidence](audits/coverage-gap/README.md)
