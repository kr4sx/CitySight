# Bangkok acquisition and resolver audit

CitySight acquired and validated six rectangles on 28 November 2026. Each linked area record contains its WGS84 extent, routing buffer, immutable snapshot ID, network SHA-256, source-specific counts and timestamps, placement exclusions, crossing evidence and graph statistics.

| Area | Bins | Classified complaints | Food | Retail | Markets | Transit | Study streets | Buffered nodes | Buffered ways | Walking components |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Siam–Chula](area-0.json) | 5 | 32 | 286 | 44 | 0 | 43 | 1183 | 7796 | 2281 | 120 |
| [Asok](area-1.json) | 1 | 2 | 164 | 41 | 1 | 13 | 450 | 4084 | 1047 | 40 |
| [Silom](area-2.json) | 0 | 10 | 232 | 41 | 4 | 13 | 523 | 6665 | 1518 | 39 |
| [Chatuchak](area-3.json) | 6 | 0 | 42 | 9 | 2 | 13 | 424 | 3525 | 765 | 25 |
| [Custom near Ari](area-4.json) | 0 | 3 | 79 | 10 | 1 | 6 | 292 | 3376 | 732 | 16 |
| [Min Buri](area-5.json) | 0 | 1 | 1 | 1 | 2 | 19 | 223 | 2583 | 536 | 15 |

Walking components use the bidirectionally routable profile. Ordered OSM node references determine connections. Geometric crossings alone do not establish a walking connection. Excluded placement ways can still carry walking routes. Every candidate requires field verification.

## Provenance and acquisition

Times below are UTC on 28 November 2026. Traffy counts reflect classified reports from at most 3,000 recent tickets. The pilot used Pathum Wan pages. The other rectangles shared one geographically filtered Bangkok sample. Zero matching complaints can occur in a successful response. The official OSM map API supplied coordinates, IDs and edit times without a provider-wide dataset timestamp. Each file records the unknown upstream timestamp as null. OSM data is attributed to OpenStreetMap contributors under ODbL. Traffy records are attributed to Traffy Fondue and the Bangkok Metropolitan Administration. [OSM copyright](https://www.openstreetmap.org/copyright) · [Traffy source](https://publicapi.traffy.in.th/)

| Area | OSM retrieved | Traffy retrieved | Acquisition (s) | Cold file read (ms) | Warm file read (ms) | Snapshot JSON bytes | Stored gzip bytes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Siam–Chula | 13:24:57.786Z | 13:25:15.165Z | 48.202 | 14.11 | 0.269 | 1406347 | 209965 |
| Asok | 13:25:19.287Z | 13:26:00.268Z | 45.059 | 5.32 | 0.155 | 646708 | 98020 |
| Silom | 13:26:29.119Z | 13:26:00.268Z | 29.063 | 7.96 | 0.618 | 960385 | 148164 |
| Chatuchak | 13:26:56.856Z | 13:26:00.268Z | 27.569 | 6.58 | 0.255 | 519488 | 77981 |
| Custom near Ari | 13:27:00.415Z | 13:26:00.268Z | 3.575 | 4.96 | 0.196 | 470973 | 73488 |
| Min Buri | 13:27:26.769Z | 13:26:00.268Z | 26.279 | 3.26 | 0.198 | 329469 | 50932 |

Acquisition is elapsed operator time for the area in the batch. Later areas reuse the citywide Traffy read. A cold file measurement creates an empty application cache and verifies, inflates and parses the object. Warm file measurements average 20 repeated reads. Filesystem page caches were uncontrolled.

## Local production HTTP and walking planner

Each first GET decoded the negotiated gzip response. Ten subsequent requests per area supplied the warm median. ETag revalidation returned 304. The existing planner returned HTTP 200 and an identical candidate array for the explicit and snapshot-reference forms of each walking request. These localhost timings include response-body reads and depend on machine load. [HTTP measurements](http.jsonl)

| Area | First GET (ms) | Warm GET median (ms) | Explicit POST bytes | Reference POST bytes | Explicit prepare (ms) | Reference prepare (ms) | Candidates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Siam–Chula | 363.74 | 75.25 | 1085316 | 403 | 176.77 | 70.52 | 531 |
| Asok | 35.02 | 23.5 | 515796 | 403 | 48.62 | 25.15 | 123 |
| Silom | 54.81 | 35.09 | 793389 | 403 | 159.08 | 93.31 | 222 |
| Chatuchak | 33.06 | 20.02 | 388031 | 403 | 32.49 | 23.61 | 295 |
| Custom near Ari | 32 | 17.22 | 372495 | 411 | 21.84 | 15.9 | 69 |
| Min Buri | 21.01 | 13.72 | 261314 | 402 | 22.8 | 12.14 | 101 |

The HTTP run also verified a drawn Asok subset with inherited source dates, a partially overlapping uncovered rectangle, invalid input, rejection of a public refresh flag, rejection of demo mode and rejection of Asok coordinates by the legacy pilot network endpoint. The production build and strict TypeScript check passed. The local suite passed 91 tests and skipped two database-dependent checks. All three independent mathematical release gates passed. [Operator reproduction](../../BANGKOK_DATA_V2.md) · [Codex 2’s mathematical acceptance](RELEASE_CHECKS.md)
