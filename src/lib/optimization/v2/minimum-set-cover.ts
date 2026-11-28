/**
 * Minimise equal-cost site count for a specified union of cells. Each row contains
 * the site indices that cover that cell; the caller supplies a feasible incumbent.
 * The caller checks installation constraints and the exact geographical evaluation.
 * Dominance is valid for this relaxed, unweighted set cover only.
 */
export function minimumSetCover(rows: number[][], nSites: number, incumbent: number[]) {
  let best = [...incumbent];
  if (!rows.length) return { indices: [], proven: true };
  if (rows.length > 1200 || nSites > 700) return { indices: best, proven: false };
  const bits = Array.from({ length: nSites }, (_, i) => 1n << BigInt(i));
  const index = new Map(bits.map((bit, i) => [bit, i]));
  function* members(mask: bigint) {
    while (mask) {
      const bit = mask & -mask;
      yield index.get(bit)!;
      mask ^= bit;
    }
  }
  const maskOf = (indices: number[]) => indices.reduce((mask, i) => mask | bits[i], 0n);
  const initial = rows.map(maskOf);
  const witness = maskOf(best);
  if (initial.some(row => (row & witness) === 0n)) return { indices: best, proven: false };

  // Fixed operation and node ceilings keep the public API bounded and deterministic.
  let work = 0, nodes = 0;
  const capped = Symbol("set cover work limit");
  function charge(amount: number) {
    work += amount;
    if (work > 8_000_000) throw capped;
  }
  const orderRows = (masks: bigint[]) => masks.map(mask => {
    let size = 0;
    for (let x = mask; x; x &= x - 1n) size++;
    charge(size + 1);
    return { mask, size };
  }).sort((a, b) => a.size - b.size || (a.mask < b.mask ? -1 : a.mask > b.mask ? 1 : 0));

  function search(remaining: bigint[], chosen: number[]) {
    if (++nodes > 512) throw capped;
    let ordered;
    while (remaining.length) {
      // If A ⊆ B, covering A already satisfies B. Keep the stronger constraint.
      ordered = orderRows([...new Set(remaining)]);
      remaining = [];
      for (const { mask } of ordered) {
        charge(remaining.length + 1);
        if (!remaining.some(row => (row & mask) === row)) remaining.push(mask);
      }
      const forced = remaining.filter(mask => (mask & (mask - 1n)) === 0n);
      if (forced.length) {
        const mandatory = forced.reduce((a, b) => a | b, 0n);
        chosen = [...chosen, ...members(mandatory)];
        if (chosen.length >= best.length) return;
        remaining = remaining.filter(row => (row & mandatory) === 0n);
        continue;
      }
      // If site A covers a subset of site B's rows, B can replace A at equal cost.
      const columnMasks = Array<bigint>(nSites).fill(0n);
      const sizes = new Uint16Array(nSites);
      remaining.forEach((row, r) => {
        const rowBit = 1n << BigInt(r);
        for (const site of members(row)) {
          sizes[site]++;
          columnMasks[site] |= rowBit;
        }
      });
      const active = Array.from(sizes.keys()).filter(i => sizes[i] > 0).sort((a, b) => sizes[b] - sizes[a] || a - b);
      const kept: number[] = [];
      for (const site of active) {
        charge(sizes[site] + kept.length + 1);
        const col = columnMasks[site];
        if (!kept.some(i => (columnMasks[i] & col) === col)) kept.push(site);
      }
      if (kept.length !== active.length) {
        const keepMask = maskOf(kept);
        remaining = remaining.map(row => row & keepMask);
        continue;
      }

      // Rows with disjoint options each require a different installation.
      let disjoint = 0n, lower = 0;
      for (const row of remaining) {
        if (row & disjoint) continue;
        disjoint |= row;
        lower++;
      }
      if (chosen.length + lower >= best.length) return;

      // Partition by the first chosen site covering the hardest remaining cell.
      const options = [...members(remaining[0])].sort((a, b) => sizes[b] - sizes[a] || a - b);
      let excluded = 0n;
      for (const site of options) {
        const bit = bits[site];
        const child = remaining.filter(row => !(row & bit)).map(row => row & ~excluded);
        if (child.every(row => row !== 0n)) search(child, [...chosen, site]);
        excluded |= bit;
      }
      return;
    }
    if (chosen.length < best.length) best = chosen;
  }
  try {
    search(initial, []);
    return { indices: best, proven: true };
  } catch (error) {
    if (error !== capped) throw error;
    return { indices: best, proven: false };
  }
}
