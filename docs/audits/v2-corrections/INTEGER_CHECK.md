# Independent set-cover check

The archived 100% request fixes all five mapped bins, uses a 150 m straight-line radius and 20 m site separation, a balanced Gaussian demand surface at 75 m bandwidth, zero brushes, a 100-installation cap and a ฿1,500,000 budget at ฿7,500 per installation. The prepared Siam–Chula snapshot ID is `51e5229e0b182d256f8c465ef4d2a56ef914eb177a91f6fd75958698e54495b9`.

The application supplied the screened candidate coordinates and the positive demand-cell centres and weights. An offline Python calculation independently projected those coordinates, computed every distance and constructed a binary set-cover model. A variable denotes installation at each screened site. Every positive cell within reach of any permitted site must be covered, except cells already served by the fixed bins. A pair of sites closer than 20 m cannot both be selected. The objective is the number of selected sites. Equal unit installation costs also determine expenditure in this fixed-bin case.

Of 946 positive cells, 839 can be covered by the fixed bins and the 531 screened sites together. Their combined demand accounts for **93.8167431972%** of the unchanged denominator. None of the 531 permitted sites conflicted pairwise at the specified separation. HiGHS returned a feasible 49-site solution and an integer lower bound of 49 (zero MIP gap). The application then evaluated the listed geographical layout without regeneration. The layout was feasible and achieved 93.81674319723712% at **฿367,500**. Adding 49 bins is the minimum for attaining the full coverable demand on this finite site set. There is no installation count that attains 100% under these settings. The historical layout achieved the same coverage with 62 additions and ฿465,000. [Solver result and witness site IDs](independent-integer-solution.json)

Run from the repository root with pinned Node dependencies and a local Python installation with SciPy (tested 1.17.0). Neither Python nor the external solver runs inside the application.

```sh
node --import tsx scripts/audits/target-set-cover.ts > /tmp/citysight-set-input.json
python3 scripts/audits/target_set_cover.py < /tmp/citysight-set-input.json > /tmp/citysight-set-result.json
node --import tsx scripts/audits/target-set-cover.ts /tmp/citysight-set-result.json
```
