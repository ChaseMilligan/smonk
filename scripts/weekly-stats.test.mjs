import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseWeeklyStats } from './weekly-stats.mjs';

test('weekly reset with zero XP and a compact goal', () => {
  const stats = parseWeeklyStats('Clan XP this week 0 0 contributing Weekly challenge Resets Monday Earn 2M clan XP together 0 / 2M + 1.0M clan XP');
  assert.deepEqual(stats, {
    weekXp: '0', contributing: 0, challenge: 'Earn 2M clan XP together',
    challengeDone: 0, challengeGoal: 2000000, challengeReward: '1.0M',
  });
});

test('progress uses the same units as the goal', () => {
  const stats = parseWeeklyStats('Clan XP this week +750.5K 3 contributing Weekly challenge Resets Monday Earn 2M clan XP together 750.5K / 2,000,000 +1M clan XP');
  assert.equal(stats.challengeDone, 750500);
  assert.equal(stats.challengeGoal, 2000000);
});

test('level challenge retains plain counts', () => {
  const stats = parseWeeklyStats('Clan XP this week +728K 3 contributing Weekly challenge Resets Monday Gain 10 Driver levels together 5 / 10 + 1.0M clan XP');
  assert.equal(stats.challenge, 'Gain 10 Driver levels together');
  assert.equal(stats.challengeDone, 5);
  assert.equal(stats.challengeGoal, 10);
});
