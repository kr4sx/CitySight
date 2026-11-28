# CitySight V2 corrective preview

The protected Vercel application runs commit `423ce000d247973c83cbf0f10e1e323eef4b7846`. Sign in with CitySight project access. Public promotion is awaiting manual review. [Protected planner](https://citysight-4gq7k514x-kris33814-1333.vercel.app/optimise) · [Application commit](https://github.com/kr4sx/CitySight/commit/423ce000d247973c83cbf0f10e1e323eef4b7846)

## Reproducing the photographed result

The earlier planner reached the highest modelled coverage possible at the screened Siam–Chula locations, then kept unnecessary installations. The photographed 100% target was reproduced on the stored 410-observation, 1,183-street snapshot with five fixed mapped bins, a 150 m straight-line radius, balanced demand weights, 75 m Gaussian bandwidth and zero brushes.

| Exact evaluation | Previous V2 | Corrective preview |
| --- | ---: | ---: |
| Modelled coverage | 93.8167431972% | 93.8167431972% |
| Positive-demand cells served | 839 of 946 | 839 of 946 |
| Existing bins retained | 5 | 5 |
| New installations | 62 | 49 |
| Spending under the supplied unit cost | ฿465,000 | ฿367,500 |
| Demand-weighted mean distance | 86.67 m | 90.08 m |
| High-demand cells outside coverage | 6 | 6 |

All 107 remaining positive-demand cells lie beyond the service radius of every one of the 531 screened sites and all five existing bins. They account for 1.4975621 of the 24.2196329 demand units. The certificate relaxes the budget, installation cap and pairwise separation simultaneously. Even that relaxed union falls short of 100%. Fourteen of the 107 cell centres lie within 150 m of an otherwise potentially eligible continuous street segment under relaxed screening. Changing the sampling or placement policy requires a fresh analysis.

The previous fallback skipped removal of redundant additions on a missed target. The repaired fallback prunes and searches for a smaller cover, bounded by a work limit. For this snapshot an independent integer solver proved a lower bound of 49 and returned a feasible 49-site witness. CitySight independently achieved the same minimum and checked the resulting layout with its exact evaluator. This saves ฿97,500 and increases mean distance by 3.41 m. The proof applies to maximising attainable coverage on these screened sites with the five mapped bins fixed. [Per-cell distances, settings sweep and historical layout](../coverage-gap/README.md) · [Independent solver and witness](INTEGER_CHECK.md)

## What changed on the screens

| User-visible defect | Cause and correction |
| --- | --- |
| Objective label overflow | The fixed-height segmented control could wrap a long label past the button. The control now stacks at narrow sidebar widths and both options fit their labels. |
| Map obscured Layout rows | The allocated grid row could become smaller than the map and tools inside it. The console now reserves their actual space, the map stays inside its pane and the table follows the workspace in normal flow. On a 430 px phone the planner title and action buttons now occupy separate rows. |
| Analysis flickered and panning failed under the legend | A visibility change discarded and recreated unchanged layers and sources. The passive legend also intercepted gestures. The corrected map updates resident layers, sources and the heat image, keeps application overlays through basemap changes and passes navigation gestures through the legend. |
| Poor framing and large overlapping markers | The previous camera retained its old automatic fit after a resize and the markers used a fixed 28 px diameter. The fit now follows the available map area until a user moves the camera. Visual marker size and labels respond to zoom and density, and closely spaced sites can be selected individually. |
| Heatmap could not explain the shortfall | The inspection layer uses exact per-cell results, identifies gaps and displays their reason and nearest qualifying site. Walking inspection uses graph distances and identifies disconnected or unsnappable demand. The smooth heatmap represents interpolated relative demand. |

[Objective and table screenshots](planner-layout/README.md) · [Map navigation traces](map-stability/README.md) · [Framing, selection and relocation](markers/README.md)

## Data and release boundaries

Bangkok source attribution, snapshot acquisition timestamps and the original BinSight specification disclosure remain part of the application. Modelled demand and coverage are planning estimates. Every proposed site requires field verification. Competition eligibility awaits the applicable rules. [Source and operations handoff](../../V2_RELEASE.md)

## Hosted database controls

A fresh read-only check on the authorised CitySight project passed the snapshot security assertions, found all five recorded migrations, zero active cron jobs and zero queued HTTP requests. Browser roles lack login, Vault access, the private schema and callable refresh RPCs. The managed pg_net request-queue table still grants SELECT to both browser roles at the SQL privilege level. The queue remains outside the browser data API, the application’s database refresh routine is disarmed, and the snapshot workflow never places credentials in that queue. This exception continues to block authenticated pg_net use. [Hosted gate and ledger](hosted-security.json) · [Snapshot threat model and deferred scheduler](../../OPERATIONS.md)

## Hosted performance

Five alternating rounds measured complete HTTPS responses through the managed proxy on the earlier and corrected protected deployments. Both resolved the same immutable snapshot and every generated result was separately evaluated. Median target generation was 1,345 ms before and 1,519 ms after the added count proof. Ordinary exact evaluation was 800 ms before and 594 ms after. Opting into all per-cell diagnostics on the corrected build took 610 ms median and increased the exact evaluation response from 114,217 to 133,005 bytes. Independent samples include network variability. Walking benchmarks on matched local production builds returned identical coverage and costs after an approximately 22 m edit. [Hosted samples and response sizes](hosted-timings.json) · [Walking and browser timings](map-stability/README.md)

## Visual and local release verification

The final production build passed 105 ordinary tests with zero skipped and all three independent release gates. Those checks use disposable PostGIS/PostgREST services. All 48 generated layouts across the six genuine archived areas matched exact evaluation. The six-page visual matrix used 390, 430, 1,024, 1,280, 1,440 and 1,920 px browser widths, both themes, and additional native browser zoom levels of 80%, 125% and 150%. All 108 corrected scenes passed control clipping, title collision, page overflow and snapshot checks. The galleries contain full-length before-and-after captures at each size. [Visual report and both galleries](visual/README.md) · [Full test and database record](local-acceptance.md) · [Saved target, export and coverage inspection](coverage-inspection/README.md)

The same six-page matrix and the functional workflows were repeated on the protected Vercel deployment. The hosted map tests covered light/dark basemaps, exact uncovered-cell inspection, close-site dragging, demand painting and preserved viewports. Before-and-after local image galleries and directly captured hosted examples are available separately. [Hosted screenshots, data and acceptance](hosted/README.md)
