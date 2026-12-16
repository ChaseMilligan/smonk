import assert from 'node:assert/strict';
import { challengeForPeriod, periodKeys } from './src/period.js';

const tuesday = periodKeys(new Date('2026-12-15T21:00:00Z'));
assert.equal(tuesday.daily, 'day:2026-12-15');
assert.equal(tuesday.weekly, 'week:2026-12-14');

const sundayNight = periodKeys(new Date('2026-12-20T07:30:00Z'));
assert.equal(sundayNight.daily, 'day:2026-12-20');
assert.equal(sundayNight.weekly, 'week:2026-12-14');

const nextMonday = periodKeys(new Date('2026-12-21T06:30:00Z'));
assert.equal(nextMonday.daily, 'day:2026-12-21');
assert.equal(nextMonday.weekly, 'week:2026-12-14');

// Both winter and summer Mondays roll over at exactly 18:00 Regina time.
for (const monday of ['2026-12-21', '2026-07-06', '2026-12-28']) {
  const reset = Date.parse(monday + 'T18:00:00-06:00');
  const before = periodKeys(new Date(reset - 1));
  const after = periodKeys(new Date(reset));
  assert.equal(before.daily, 'day:' + monday);
  assert.equal(after.daily, 'day:' + new Date(reset).toISOString().slice(0, 10));
  assert.notEqual(before.weekly, after.weekly);
  assert.equal(after.weekly, 'week:' + monday);
}
assert.deepEqual(periodKeys(new Date('2026-12-31T18:00:00-06:00')), {
  daily: 'day:2027-01-01', weekly: 'week:2026-12-28',
});

const dailyChallenges = Array.from({ length: 3 }, (_, index) => ({ cadence: 'daily', id: 'daily-' + index }));
const weeklyChallenges = Array.from({ length: 3 }, (_, index) => ({ cadence: 'weekly', id: 'weekly-' + index }));
const monday = periodKeys(new Date('2026-12-14T18:00:00-06:00'));
const rotationTuesday = periodKeys(new Date('2026-12-15T18:00:00-06:00'));
const followingMonday = periodKeys(new Date('2026-12-21T18:00:00-06:00'));
assert.notEqual(challengeForPeriod(dailyChallenges, 'daily', monday).id, challengeForPeriod(dailyChallenges, 'daily', rotationTuesday).id);
assert.equal(challengeForPeriod(weeklyChallenges, 'weekly', monday).id, challengeForPeriod(weeklyChallenges, 'weekly', rotationTuesday).id);
assert.notEqual(challengeForPeriod(weeklyChallenges, 'weekly', monday).id, challengeForPeriod(weeklyChallenges, 'weekly', followingMonday).id);

console.log('period keys ok');
