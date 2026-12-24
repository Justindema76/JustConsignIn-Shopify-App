import test from 'node:test';
import assert from 'node:assert/strict';
import { salesBuckets } from '../app/lib/salesBuckets.js';
import { itemEarnings } from '../app/lib/earnings.js';

const now = new Date(2026, 11, 23, 12);
const amount = (item) => item.salePrice;
const items = [
  { dateSold: '2026-12-23', salePrice: 75 },
  { dateSold: '2026-12-19', salePrice: 520 },
  { dateSold: '2026-12-19', salePrice: 18 },
  { dateSold: '2026-09-29', salePrice: 250 },
];

test('sales chart: a week is seven days ending today', () => {
  const bars = salesBuckets(items.slice(0, 3), 'week', amount, now);
  assert.equal(bars.length, 7);
  assert.equal(bars.at(-1).total, 75);
  assert.deepEqual([bars[2].total, bars[2].count], [538, 2]);
});

test('sales chart: every sale lands in a bar for a year and for all time', () => {
  for (const period of ['year', 'all']) {
    const bars = salesBuckets(items, period, amount, now);
    assert.equal(bars.reduce((sum, bar) => sum + bar.total, 0), 863, period);
  }
  const old = salesBuckets([...items, { dateSold: '2021-01-05', salePrice: 10 }], 'all', amount, now);
  assert.deepEqual([old[0].key, old.length, old.reduce((sum, bar) => sum + bar.total, 0)], ['2021', 6, 873]);
});

test('a label the seller pays for comes off what they are owed', () => {
  assert.equal(itemEarnings({ salePrice: 100, commissionPct: 75, labelCost: 9.94 }), 65.06);
});
