import assert from 'node:assert/strict';
import { cashHistory, cashWeekStart, weeklyCash } from './weekly-cash.mjs';

for (const monday of ['2026-07-06', '2026-12-14']) {
  const reset = Date.parse(monday + 'T18:00:00-06:00');
  assert.equal(cashWeekStart(reset), reset);
  assert.equal(cashWeekStart(reset - 1), reset - 7 * 86400000);
  const syncs = [100, 150, 180, 90, 110, 500].map((cash, i) => ({ t: reset + i - 2, cash }));
  assert.equal(weeklyCash([...syncs, ...syncs].reverse(), reset + 2).earned, 50);
  assert.equal(weeklyCash(syncs.slice(2), reset + 2).earned, 20);
  assert.equal(weeklyCash(syncs, reset + 7 * 86400000).earned, 0);
}
assert.equal(weeklyCash([], Date.now()), null);
assert.equal(weeklyCash([{ t: 1, cash: null }], Date.now()), null);
assert.deepEqual(cashHistory('{"syncs":[{"t":42,"cash":9}]}'), [{ t: 42, cash: 9 }]);
