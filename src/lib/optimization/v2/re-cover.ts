import { minimumSetCover } from "./minimum-set-cover";
import type { Context } from "./context";
import type { LayoutBin } from "./contracts";

/** Try a second set cover of exactly the positive cells the first solution serves.
 * Rarely served cells receive higher priority. Only accept a strictly cheaper
 * layout which retains every one of those cells, all bin identities and separation. */
export function reCover(c: Context, original: LayoutBin[], counts: Uint16Array, row: (b:LayoutBin)=>number[]) {
  const existing = original.filter(b => b.existingBinId);
  const max = original.length - existing.length - 1;
  const sep = c.scenario.minSeparationM ?? 20;
  const needed = Uint8Array.from(counts,n => n ? 1 : 0);
  for (const b of existing) for (const j of row(b)) needed[j] = 0;
  const sites = c.g.sites.filter(s => c.inArea(s)
    && existing.every(b=>c.metric(b.coordinate,s.coordinate)>=sep))
    .map(s=>({site:s, cells:row(s).filter(j=>needed[j]), active:true})).filter(s=>s.cells.length);
  // Limit this optional refinement independently of the primary search.
  if (sites.reduce((sum,s)=>sum+s.cells.length,0) * max > 4e6) return null;
  const frequency = new Uint16Array(counts.length);
  for (const s of sites) for (const j of s.cells) frequency[j]++;
  const layout = [...existing];
  let serial = 0, outstanding = needed.reduce((a,b)=>a+b,0);
  for (let i=0;i<max && outstanding;i++) {
    let highest=0, best: (typeof sites)[number] | undefined;
    for (const s of sites) {
      if (!s.active) continue;
      c.work.add("search",s.cells.length);
      let gain=0;
      for (const j of s.cells) if (needed[j]) gain+=1/frequency[j];
      if (gain>highest) { highest=gain; best=s; }
    }
    if (!best || c.work.searchNearlySpent) return null;
    let id: string;
    do { id="new:"+ ++serial; } while(c.originals.has(id));
    layout.push({id,coordinate:best.site.coordinate});
    for (const j of best.cells) if (needed[j]) { needed[j]=0; outstanding--; }
    for (const s of sites) if (s.active && c.metric(best.site.coordinate,s.site.coordinate)<sep) s.active=false;
  }
  return outstanding ? null : layout;
}

/** Exact count proof applies to complete coverage of the relaxed finite-site
 * union, never to a target above it. Any accepted relaxation witness is
 * checked against the original geometry and separation constraints. */
export function compactFullUnion(c: Context, layout: LayoutBin[], covered: Uint16Array, row: (b: LayoutBin)=>number[]) {
  if (c.scenario.policy.mode !== "add" || c.g.sites.length > 700 || covered.length > 1200) return null;
  const sep = c.scenario.minSeparationM ?? 20;
  const originals = c.g.existing, sites = c.g.sites.filter(b => c.inArea(b));
  const baseline = new Uint8Array(covered.length);
  for (const b of originals) for (const j of row(b)) baseline[j] = 1;
  const incidence: number[][] = Array.from({length:covered.length},()=>[]);
  for (let i=0; i<sites.length; i++) {
    for (const j of row(sites[i])) {
      if (!covered[j]) return null;
      if (!baseline[j]) incidence[j].push(i);
    }
  }
  const byCoordinate = new Map(sites.map((s,i)=>[s.coordinate.join(","),i]));
  const incumbent = layout.filter(b=>!b.existingBinId).map(b=>byCoordinate.get(b.coordinate.join(",")) ?? -1);
  if (incumbent.includes(-1)) return null;
  const rows = incidence.filter(r=>r.length);
  const solution = minimumSetCover(rows, sites.length, incumbent);
  const selected = new Set(solution.indices);
  if (solution.indices.length > incumbent.length || rows.some(r=>!r.some(i=>selected.has(i)))) return null;
  const replacement: LayoutBin[] = [...originals];
  let serial = 0;
  for (const i of selected) {
    const site = sites[i];
    if (!site || (c.g.placement(c.g.plane.project(site.coordinate))?.d ?? Infinity)>1 ||
      replacement.some(other=>c.metric(other.coordinate,site.coordinate)<sep)) return null;
    let id: string;
    do { id="new:"+ ++serial; } while (c.originals.has(id));
    replacement.push({id,coordinate:site.coordinate});
  }
  return {layout: replacement, proven:solution.proven};
}
