import assert from 'node:assert';
import { exitFactor, valuePortfolio, gradeOf, exitContext, summarize } from '../assets/js/haircut.js';

// Major: deep reserve + volume -> ~full value
assert.ok(exitFactor({ positionUsd: 5000, reserveUsd: 1.5e10, volume24hUsd: 1.7e9 }) > 0.999);
// Long-tail bag bigger than the whole pool -> hard cut
assert.ok(exitFactor({ positionUsd: 10000, reserveUsd: 8000, volume24hUsd: 3000 }) < 0.35);
// No market at all -> floor
assert.strictEqual(exitFactor({ positionUsd: 100, reserveUsd: 0, volume24hUsd: 0 }), 0.02);
// Zero position -> 1
assert.strictEqual(exitFactor({ positionUsd: 0, reserveUsd: 0, volume24hUsd: 0 }), 1);
// Monotonic: bigger bag, worse factor
const small = exitFactor({ positionUsd: 100, reserveUsd: 50000, volume24hUsd: 20000 });
const big = exitFactor({ positionUsd: 20000, reserveUsd: 50000, volume24hUsd: 20000 });
assert.ok(small > big);
assert.strictEqual(gradeOf(0.99).label, 'SOLID');
assert.strictEqual(gradeOf(0.1).label, 'MIRAGE MONEY');

const v = valuePortfolio([
  { symbol: 'SOL', amount: 10, priceUsd: 57, reserveUsd: 1.5e10, volume24hUsd: 1.7e9 },
  { symbol: 'DUST', amount: 1e6, priceUsd: 0.01, reserveUsd: 4000, volume24hUsd: 900 },
]);
assert.ok(v.nominal > v.realizable);
assert.ok(v.realPct < 100 && v.realPct > 0);
assert.strictEqual(v.rows[0].symbol, 'DUST'); // sorted by nominal desc (10000 > 570)
// Grade boundaries match the UI legend exactly
assert.strictEqual(gradeOf(0.97).label, 'SOLID');
assert.strictEqual(gradeOf(0.969).label, 'MOSTLY REAL');
assert.strictEqual(gradeOf(0.85).label, 'MOSTLY REAL');
assert.strictEqual(gradeOf(0.55).label, 'THIN EXIT');
assert.strictEqual(gradeOf(0.25).label, 'TRAPPED');
assert.strictEqual(gradeOf(0.249).label, 'MIRAGE MONEY');
// Worked example shown in the UI methodology card:
// $8,000 bag, $6,000 reserve, $2,000 vol24 -> ~23.4% -> ~$1,868
const ex = exitFactor({ positionUsd: 8000, reserveUsd: 6000, volume24hUsd: 2000 });
assert.ok(Math.abs(ex - 0.2335) < 0.001, `example factor ${ex}`);
assert.ok(Math.abs(8000 * ex - 1868) < 10);
// Empty / zero portfolio never divides by zero
const empty = valuePortfolio([]);
assert.strictEqual(empty.nominal, 0);
assert.strictEqual(empty.realizable, 0);
assert.strictEqual(empty.realPct, 100);
// Factor is always within [0.02, 1], even for absurd inputs
for (const p of [1, 1e6, 1e12]) {
  const f = exitFactor({ positionUsd: p, reserveUsd: 10, volume24hUsd: 1 });
  assert.ok(f >= 0.02 && f <= 1);
}
// Illusion = nominal - realizable, per row and in total
for (const r of v.rows) assert.ok(Math.abs(r.illusion - (r.nominal - r.realizable)) < 1e-9);
assert.ok(Math.abs(v.rows.reduce((s, r) => s + r.illusion, 0) - v.mirage) < 1e-9);
// exitContext ratios + no-market infinities
const ctx = exitContext({ nominal: 8000, reserveUsd: 6000, volume24hUsd: 2000 });
assert.strictEqual(ctx.daysOfVolume, 4);
assert.ok(Math.abs(ctx.poolSharePct - 133.33) < 0.01);
const noCtx = exitContext({ nominal: 100, reserveUsd: 0, volume24hUsd: 0 });
assert.strictEqual(noCtx.daysOfVolume, Infinity);
assert.strictEqual(noCtx.poolSharePct, Infinity);
// summarize: counts + biggest illusion is the dust bag, not the major
const sum = summarize(v);
assert.strictEqual(sum.count, 2);
assert.strictEqual(sum.solidCount, 1);   // SOL
assert.strictEqual(sum.trappedCount, 1); // DUST (<55%)
assert.strictEqual(sum.mirageCount, 1);  // DUST (<25%)
assert.strictEqual(sum.biggestIllusion.symbol, 'DUST');
// All-solid portfolio: no trapped, biggest illusion still the largest gap
const solid = summarize(valuePortfolio([
  { symbol: 'USDC', amount: 1000, priceUsd: 1, reserveUsd: 1e10, volume24hUsd: 1e9 },
]));
assert.strictEqual(solid.trappedCount, 0);
assert.strictEqual(solid.mirageCount, 0);
// Empty portfolio summary never crashes
const emptySum = summarize(valuePortfolio([]));
assert.strictEqual(emptySum.count, 0);
assert.strictEqual(emptySum.biggestIllusion, null);
// Calculator presets (mirrored in the UI) land in the expected grades
assert.strictEqual(gradeOf(exitFactor({ positionUsd: 5000, reserveUsd: 5e7, volume24hUsd: 8e6 })).label, 'SOLID');
assert.strictEqual(gradeOf(exitFactor({ positionUsd: 8000, reserveUsd: 6000, volume24hUsd: 2000 })).label, 'MIRAGE MONEY');
assert.ok(exitFactor({ positionUsd: 25000, reserveUsd: 1200, volume24hUsd: 10 }) <= 0.03);
console.log('haircut tests: ALL PASS', { nominal: v.nominal.toFixed(2), realizable: v.realizable.toFixed(2), realPct: v.realPct.toFixed(1) });
