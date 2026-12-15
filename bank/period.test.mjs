import assert from 'node:assert/strict';
import { periodKeys } from './src/period.js';

const tuesday = periodKeys(new Date('2026-12-15T21:00:00Z'));
assert.equal(tuesday.daily, 'day:2026-12-15');
assert.equal(tuesday.weekly, 'week:2026-12-14');

const sundayNight = periodKeys(new Date('2026-12-20T07:30:00Z'));
assert.equal(sundayNight.daily, 'day:2026-12-20');
assert.equal(sundayNight.weekly, 'week:2026-12-14');

const nextMonday = periodKeys(new Date('2026-12-21T06:30:00Z'));
assert.equal(nextMonday.daily, 'day:2026-12-21');
assert.equal(nextMonday.weekly, 'week:2026-12-21');

console.log('period keys ok');
