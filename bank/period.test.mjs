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
assert.equal(nextMonday.weekly, 'week:2026-12-21');

const dailyChallenges = Array.from({ length: 3 }, (_, index) => ({ cadence: 'daily', id: 'daily-' + index }));
const weeklyChallenges = Array.from({ length: 3 }, (_, index) => ({ cadence: 'weekly', id: 'weekly-' + index }));
const monday = periodKeys(new Date('2026-12-14T18:00:00Z'));
const rotationTuesday = periodKeys(new Date('2026-12-15T18:00:00Z'));
const followingMonday = periodKeys(new Date('2026-12-21T18:00:00Z'));
assert.notEqual(challengeForPeriod(dailyChallenges, 'daily', monday).id, challengeForPeriod(dailyChallenges, 'daily', rotationTuesday).id);
assert.equal(challengeForPeriod(weeklyChallenges, 'weekly', monday).id, challengeForPeriod(weeklyChallenges, 'weekly', rotationTuesday).id);
assert.notEqual(challengeForPeriod(weeklyChallenges, 'weekly', monday).id, challengeForPeriod(weeklyChallenges, 'weekly', followingMonday).id);

console.log('period keys ok');
