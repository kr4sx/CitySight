import test from "node:test";
import assert from "node:assert/strict";
import { minimumSetCover } from "../../src/lib/optimization/v2/minimum-set-cover";

test("bounded equal-cost kernel agrees with exhaustive search on sparse incidence matrices", () => {
  let seed = 63842;
  function rand() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; }
  for (let n = 2; n < 10; n++) {
    const all = Array.from({length: n}, (_, i) => i);
    for (let k = 0; k < 24; k++) {
      const rows = all.map((_, r) => [...new Set([r, ...all.filter(() => rand() < .32)])]);
      const result = minimumSetCover(rows, n, all);
      let oracle = n;
      for (let mask = 0; mask < (1 << n); mask++) {
        if (rows.every(row => row.some(i => mask & (1 << i)))) {
          oracle = Math.min(oracle, all.filter(i => mask & (1 << i)).length);
        }
      }
      assert.equal(result.proven, true);
      assert.equal(result.indices.length, oracle);
      assert.ok(rows.every(row => row.some(i => result.indices.includes(i))));
    }
  }
});

test("oversized audit preserves its feasible incumbent without an optimality claim", () => {
  assert.deepEqual(minimumSetCover([[0]], 701, [0]), {indices:[0],proven:false});
  assert.deepEqual(minimumSetCover([], 5, [1]), {indices:[],proven:true});
});
