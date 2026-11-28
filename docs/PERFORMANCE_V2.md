# Planning performance

## What changed

The browser resolves a genuine, immutable study-area snapshot. A subsequent planner request sends the snapshot digest, rectangle, chosen street geometry, settings and edited layout. The server reads the matching operator snapshot, checks the digest and validates the expanded input with the same schema used for explicit data. HTTP 409 tells the user to reload a stale snapshot. A cold serverless instance can reconstruct the input from persistent storage. Explicit-dataset callers and automated fixture tests still work.

A walking calculation previously looked up each demand cell's graph snap again for every candidate. The graph and demand-cell coordinates are fixed for the lifetime of a planning request. The engine now lazily computes the array of exact graph positions once per request and reuses it for every candidate and evaluated bin. Ambiguous positions and unreachable cells remain unsupported. Each Dijkstra calculation still uses the original node IDs, weighted edges, snapping restrictions and distance limit.

The bounded demand cache now hashes only the dataset inputs used by its typed kernel, including the acquisition reference time, geographical extent, observations and source availability. Independent browser inputs with the same timestamp and counts receive distinct cache identities. The unchanged V2 wire translation preserves the previous six-decimal precision for street vertices and exact observed bin coordinates. There was no change to the grid spacing, Gaussian bandwidth policy, graph topology or distance metric.

## Controlled calculation benchmark

The same captured Siam–Chula snapshot (SHA-256 `51e5229e0b182d256f8c465ef4d2a56ef914eb177a91f6fd75958698e54495b9`) was supplied to the released engine at `e49de2e` and V2. It has 410 observed points and 1,183 street ways from this acquisition. Both planners used the same compact walking graph, 150 m coverage radius, 75 m bandwidth, fixed mapped bins and 60,000 THB budget with eight 7,500 THB installations. Both generated 531 eligible sites, selected the identical ordered layout (SHA-256 `c151ad5f1e3aedf0e530e630cbcd536dd0b538b0b9fce18323772fe38cd0c306`) and returned exactly 25.714543425477245% modelled coverage on exact re-evaluation.

| Operation | Released build, median ms | V2, median ms |
| --- | ---: | ---: |
| Project, index and sample candidate geometry | 115.82 | 105.17 |
| Construct walking graph from prepared geometry | 20.64 | 25.13 |
| Demand response, warm surface cache | 21.47 | 7.06 |
| Prepare surface, candidates and graph | 192.04 | 129.31 |
| Generate and exactly evaluate the budget layout | 1340.38 | 572.83 |
| Exactly evaluate the supplied layout | 247.14 | 184.42 |

Each number is the median of five repetitions after a first measured invocation. These are single-process wall-clock measurements on the shared five-core integration machine under concurrent test load. The geometry and graph rows isolate overlapping parts of the preparation cost. No speedup is attributed to graph construction. The sparse per-site coverage lists already restrict marginal-gain updates to demand within range. Removing repeated demand-cell snap lookups preserved the exact reference layout and justified keeping that representation. A dense bitset would still require weighted cell sums. Lazy heap scoring for relocation would need to recompute losses after each move.

## Request sizes

On the same immutable snapshot, requests to generate a walking layout went from **1,085,290 bytes to 427 bytes**. Exact evaluation went from **1,086,243 to 1,380 bytes**, preparation from **1,085,289 to 426 bytes**, and the demand request from **343,891 to 244 bytes**. These are UTF-8 JSON body sizes before transport encoding. Responses still contain the full requested results. The initial study-area response includes observations and topology.

## Hosted acceptance

The authenticated V2 preview served application commit `f9467d5a647b244520a323fc2ec4606668a18d52`. Production served `e49de2e49c8e34eff6805de6a3a7eeecf8273f1d`. The driver fetched the genuine V2 pilot snapshot in 180 ms, confirmed its ETag returned 304, then used those exact observations, acquisition time, topology, policy and settings on both hosts. Each of five rounds produced identical demand surfaces, candidate lists, walking-network summaries, evaluation metrics, site identities and costs. Timing includes HTTP transport and decoding. “First” is the first call of this run. Serverless instance cold-start status was unavailable. Repeats are medians of the remaining four calls. [Hosted HTTP measurements and output digests](audits/v2/performance/hosted-planner.json) · [Protected preview](https://citysight-bn92ppan1-kris33814-1333.vercel.app)

| Operation | Production first / repeat median (ms) | V2 first / repeat median (ms) |
| --- | ---: | ---: |
| Demand | 2153 / 1885 | 723 / 780 |
| Prepare | 2489 / 2291 | 1009 / 658 |
| Generate | 2424 / 2563 | 1093 / 939 |
| Exact evaluate | 2353 / 2082 | 470 / 642 |

Chromium opened the actual planner with an empty browser profile on each host. Measurements below are single observed runs from the managed TLS proxy on the shared integration machine. The production browser used its genuine installed snapshot with 1,182 streets, and V2 used the new genuine acquisition with 1,183 streets. Both had 410 point observations. These user-visible timings include normal differences in network, concurrent test load and the two real releases. Use the matched hosted API and compute tests above to compare identical geographical inputs. [Production Chromium trace](audits/v2/performance/browser-before.jsonl) · [V2 Chromium trace](audits/v2/performance/browser-after.jsonl)

| Milestone, milliseconds from navigation | Production desktop | V2 desktop | Production mobile | V2 mobile |
| --- | ---: | ---: | ---: | ---: |
| DOMContentLoaded | 1678 | 1087 | 1365 | 500 |
| Real dataset HTTP response headers | 8706 | 2405 | 3228 | 1480 |
| Map available with panning enabled | 16846 | 4028 | 7161 | 2434 |
| First observed planner markers visible | 22348 | 4877 | 9678 | 2970 |
| Continuous heatmap source installed | 26399 | 5575 | 10688 | 3587 |

On the V2 desktop, confirming Asok took **4,970 ms** to load its genuine observations, recenter the map and attach its heatmap. The previous release supported only the pilot. The heatmap timer observes the applied MapLibre source and does not measure raster-frame presentation by a physical GPU. [Compute measurements before](audits/v2/performance/compute-before.json) · [Compute measurements after](audits/v2/performance/compute-after.json)

## Reproduction

For direct engine measurements, download the same resolver response once, save its `dataset` and `network` properties to separate JSON files and run the following from each checkout. For the older checkout, pass an absolute path to the V2 benchmark script. The script dynamically loads the engine from its current working directory.

```sh
npx --no-install tsx tests/performance/area-planner.ts /tmp/dataset.json /tmp/network.json
```

For end-to-end validation, the following command supplies the newer snapshot explicitly to the baseline and by reference to V2. It alternates their order, checks decoded results against each other on all five rounds, and reports first calls separately from the repeat median. Protected preview authentication belongs in the operator's origin-scoped request wrapper.

```sh
npx --no-install tsx tests/performance/hosted-planner.ts "$V2_ORIGIN" "$BASELINE_ORIGIN"
NODE_PATH="$PLAYWRIGHT_MODULES" node tests/performance/browser.cjs "$V2_ORIGIN"
```

The browser script opens fresh desktop and mobile contexts. It measures DOMContentLoaded, dataset response headers, the first visible planner markers, MapLibre drag support and the applied continuous heatmap image source. The desktop study-area timing starts on confirmation and ends when the new rectangle contains the map centre and its heatmap source is available. These are interaction indicators from Chromium on a desktop host with 1440 px and 390 px viewports. Physical cellular devices and GPU frame-rate distributions require separate measurement.
