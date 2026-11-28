# Six-page visual and geographical audit

The comparison uses Chromium, the production Next.js bundle and the stored Bangkok acquisitions. The baseline is `ae943790a6c88090020f164d08621bcf5c3a5d33`. The final local browser matrix uses `423ce000d247973c83cbf0f10e1e323eef4b7846`. The status-bar detail below was captured on the intermediate corrected build `15260e7c9ab6af6986e9772491440e840c535889`.

## Results

All **108 corrected scenes passed**. The audit covers six pages, two themes and nine viewport/zoom combinations. Chromium reported zero page exceptions, page-width overflows, clipped controls or headings, and planner heading/action intersections. The six mobile navigation links reached their expected pages. The final review used the real local production bundle and its bundled versioned acquisitions. Hosted acceptance is recorded separately.

| Physical viewport width | Browser zoom | Measured CSS viewport |
| --- | --- | --- |
| 390, 430, 1024, 1280, 1440, 1920 px | 100% | Same as physical width |
| 1280 px | 125% | 1024 px |
| 1024 px | 150% | 683 px |
| 1440 px | 80% | 1800 px |

For the six-page images, download and extract either archive and open its **index.html**. The index links every thumbnail to its full-height screenshot. The corrected archive also includes the expanded desktop and mobile Analysis controls and the Asok provenance panel.

- [108 baseline captures](before-screenshots.zip) · [Baseline browser measurements](before-metrics.json)
- [108 corrected captures](after-screenshots.zip) · [Corrected browser measurements](after-metrics.json)
- [Desktop Analysis controls after scrolling to the bottom](analysis-desktop-controls.webp) · [Asok source evidence on a phone](asok-source-evidence.webp)

The draft reloaded at a budget of THB 37,500. The comparison page retained both THB 22,500 and THB 37,500 scenarios after switching from Siam–Chula to Asok and back. The Asok response carried 222 point observations and 450 street geometries under snapshot `e1176ec167cc532b2d60709f2c58ce7412f2e71b4fda4afe582a8b52ebdbf0b1`. Both themes retained keyboard access to horizontal tables at 390 px. The desktop Analysis controls scrolled the full 648 px to reach their bottom, with 1,497 px of content in an 849 px viewport. The mobile Analysis control panel expanded below the map.

## Source identity

The Siam–Chula snapshot is `51e5229e0b182d256f8c465ef4d2a56ef914eb177a91f6fd75958698e54495b9`. It contains 410 point observations and 1,183 street geometries. OpenStreetMap retrieval was 28 November 2026 at 13:24:57.786 UTC and Traffy Fondue retrieval was 13:25:15.165 UTC. Geographical evidence comes from the area resolver. Retrieval time records CitySight's acquisition. A complaint incident or a contributor's map edit may have a different date.

The corrected status bar wraps its action group, retains the full area name and offers source retrieval times in Bangkok time with UTC in each tooltip. The evidence panel exposes the complete versioned snapshot identifier on every page. Each saved report keeps its original identifier when printed. Wide scenario comparison and proposed-site tables accept keyboard scrolling and describe how to reach additional columns when they overflow.

![Study area, snapshot and action controls in Chromium at a 1,024 pixel viewport, baseline above and corrected below](snapshot-controls-before-after.jpg)

The 430 px planner had room for only 15 px of an 89 px title on the intermediate build. The area label overlapped the Classic planner action. The corrected header gives the title a responsive width and wraps the three actions onto the next line. The browser checks the actual text rectangles against the action group at each size.

![Planner heading and actions before and after correction on a 430 pixel phone](planner-heading-430-before-after.webp)

## Reproduction

Start the production build, choose an empty output directory and supply a Chromium executable and Playwright Core. Run `tests/frontend/e2e/visual-matrix.cjs` from the repository root with `BINSIGHT_URL`, `CHROMIUM_PATH` and `CITYSIGHT_VISUAL_DIR` set. An externally installed Playwright Core can be supplied through `NODE_PATH`. Use `CITYSIGHT_VISUAL_BASELINE=1` for the pre-correction build. The runner creates two locally saved scenarios against actual optimisations, reloads the draft, inspects the six primary pages and navigates via the mobile menu. Each capture resizes the viewport and changes Chromium's native page zoom. At a 1,280 px window and 125% zoom, the content receives a 1,024 CSS pixel viewport. Viewport and device-pixel-ratio measurements are recorded for each scene.

The screenshots show the full page or independently scrolling main content. Desktop scrolls the main content inside the fixed shell. Each screenshot appends newly exposed content at its measured displacement and captures the fixed shell once. Mobile scrolls the document underneath its navigation bar. Wide tables retain their interactive horizontal scroll regions. Captures start with the first column visible. The runner also exercises the right-arrow key to reveal additional columns on phones.

All results refer to the build and origin identified alongside the evidence. Browser-local scenario and autosave state are isolated to the test profile.
