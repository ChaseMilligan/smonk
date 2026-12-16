import assert from 'node:assert/strict';
import { activeChallengeById } from './index.js';
import { periodKeys } from './period.js';

const keys = periodKeys(new Date('2026-12-16T18:00:00Z'));
const medic = { id: 'medic', cadence: 'daily', metric: 'medicXp', goal: 7500, reward: 100 };
const other = { ...medic, id: 'other' };
const catalog = { challenges: [other, medic] };
assert.deepEqual(activeChallengeById(catalog, keys, 'medic'), medic);
assert.equal(activeChallengeById(catalog, keys, 'other'), null);
