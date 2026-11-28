"""Offline finite-candidate minimum set cover for the archived 100% request.

Pipe the JSON output of target-set-cover.ts into this script (SciPy >=1.9).
This diagnostic is independent of the web solver and is never run by a deployment.
"""
import json
import math
import sys

import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import csr_matrix, vstack
from scipy.spatial.distance import cdist, pdist, squareform


def solve(data):
    west, south, east, north = data["bbox"]
    metres = 6371008.8 * math.pi / 180
    scale = np.array([metres * math.cos(math.radians((south + north) / 2)), metres])

    def project(rows):
        coordinates = np.array([row["coordinate"] for row in rows])
        return (coordinates - np.array([west, south])) * scale

    cells = project(data["cells"])
    weights = np.array([cell["demand"] for cell in data["cells"]])
    fixed = project(data["fixed"])
    sites = [s for s in data["sites"] if west <= s["coordinate"][0] <= east
             and south <= s["coordinate"][1] <= north]
    positions = project(sites)
    keep = cdist(positions, fixed).min(axis=1) >= data["separationM"]
    sites = [site for site, allowed in zip(sites, keep) if allowed]
    positions = positions[keep]
    covered_before = cdist(cells, fixed).min(axis=1) <= data["radiusM"]
    membership = cdist(cells, positions) <= data["radiusM"]
    possible = np.any(membership, axis=1) | covered_before
    matrix = csr_matrix(membership[possible & ~covered_before, :], dtype=float)
    columns = len(sites)
    # Each positive cell within reach of any eligible site must be covered at least once.
    rows = [matrix]
    lower = [np.ones(matrix.shape[0])]
    upper = [np.full(matrix.shape[0], np.inf)]
    conflicts = np.argwhere(np.triu(squareform(pdist(positions)) < data["separationM"], k=1))
    if len(conflicts):
        row_ids = np.repeat(np.arange(len(conflicts)), 2)
        rows.append(csr_matrix((np.ones(len(row_ids)), (row_ids, conflicts.ravel())),
                               shape=(len(conflicts), columns)))
        lower.append(np.full(len(conflicts), -np.inf))
        upper.append(np.ones(len(conflicts)))
    constraints = LinearConstraint(vstack(rows), np.concatenate(lower), np.concatenate(upper))
    fit = milp(np.ones(columns), integrality=np.ones(columns), bounds=Bounds(0, 1),
               constraints=constraints, options={"time_limit": 180, "mip_rel_gap": 0})
    if fit.x is None:
        raise RuntimeError(fit.message)
    selected = fit.x > .5
    achieved = covered_before | np.any(membership[:, selected], axis=1)
    assert np.array_equal(achieved, possible)
    assert all(not (selected[a] and selected[b]) for a, b in conflicts)
    return {
        "snapshotId": data["snapshotId"], "scipy": scipy.__version__, "solver": "HiGHS",
        "status": fit.message, "solverOptimal": bool(fit.success), "mipGap": float(fit.mip_gap),
        "newBinLowerBound": math.ceil(fit.mip_dual_bound - 1e-7), "feasibleNewBins": int(selected.sum()),
        "positiveCells": len(cells), "sites": columns, "separationConflictPairs": len(conflicts),
        "coverableCells": int(possible.sum()), "uncoverableCells": int((~possible).sum()),
        "coverageUpperBoundPct": float(weights[possible].sum() / weights.sum() * 100),
        "selectedSiteIds": [site["id"] for site, chosen in zip(sites, selected) if chosen],
    }


if __name__ == "__main__":
    print(json.dumps(solve(json.load(sys.stdin)), indent=2))
