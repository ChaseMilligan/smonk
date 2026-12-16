import assert from 'node:assert/strict';
import { measureChallenge, scaleCareerXpGoal, snapshotStats } from './src/stats.js';

const before = snapshotStats({
  careerXp: 100,
  wardogLevel: 10,
  unlocks: 4,
  roles: { driver: { level: 3, xp: 50 }, assault: { level: 1, xp: 0 } },
});
const after = snapshotStats({
  careerXp: 180,
  wardogLevel: 10,
  unlocks: 4,
  roles: { driver: { level: 4, xp: 80 }, assault: { level: 1, xp: 0 } },
});
assert.deepEqual(measureChallenge({ id: 'daily-xp', metric: 'careerXp', goal: 1 }, before, after), {
  id: 'daily-xp', delta: 80, goal: 1, ready: true,
});
assert.deepEqual(measureChallenge({ id: 'weekly-driver', metric: 'driver', goal: 1 }, before, before), {
  id: 'weekly-driver', delta: 0, goal: 1, ready: false,
});
assert.equal(measureChallenge({ id: 'weekly-driver', metric: 'driver', goal: 1 }, before, after).ready, true);
assert.deepEqual(measureChallenge({ id: 'daily-driver-xp', metric: 'driverXp', goal: 25 }, before, after), {
  id: 'daily-driver-xp', delta: 30, goal: 25, ready: true,
});
assert.equal(scaleCareerXpGoal(100000, 106.6), 107000);
assert.equal(scaleCareerXpGoal(100000, 40), 75000);
assert.equal(scaleCareerXpGoal(100000, 250), 150000);
console.log('stat checks ok');
