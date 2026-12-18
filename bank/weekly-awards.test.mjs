import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { payWeeklyLeaders, AWARD_CRON } from './src/weekly-awards.js';

const sql = new DatabaseSync(':memory:');
sql.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
const DB = { prepare: query => ({ bind: (...args) => ({
  run: () => ({ meta: sql.prepare(query).run(...args) }),
}) }) };
assert.ok(readFileSync(new URL('wrangler.toml', import.meta.url), 'utf8').includes(AWARD_CRON));
const time = Date.parse('2026-12-21T17:59:00-06:00');
const start = Date.parse('2026-12-14T18:00:00-06:00');
const [a, b, c] = ['76561198045937278', '76561198058722648', '76561198044966918'];
const players = [a,b,c].map(steamId => ({ steamId, weeklyCash: { start, earned: 25 } }));
const winner = { steamId: b, rank: 1, weekXp: '+220K' };
const clan = { fetchedAt: new Date(time - 60000).toISOString(), weeklyLeaders: [winner] };
let failProfile = false;
const original = globalThis.fetch;
globalThis.fetch = async url => {
  if (url.endsWith('players.json')) return Response.json({ players });
  if (url.includes('/clan/')) {
    return new Response('Top this week' + clan.weeklyLeaders.map(entry =>
      '<div class="flex items-center justify-between"><a href="/profile/' + entry.steamId + '">Player</a> ' + entry.weekXp + '</div>'
    ).join(''));
  }
  const id = url.split('/').pop();
  if (url.includes('/profile/')) {
    if (failProfile) return new Response('', { status: 503 });
    const cash = players.find(player => player.steamId === id)?.weeklyCash;
    return new Response(JSON.stringify({ syncs: cash ? [
      { t: cash.start - 1, cash: 0 }, { t: cash.start, cash: cash.earned },
    ] : [] }));
  }
  return Response.json({ player: { name: id === b ? 'Alice' : 'Bob', stats: { cash: id === c ? null : 0 } } });
};
const run = () => payWeeklyLeaders({ DB }, time, 'https://example.org');
const totals = () => sql.prepare('SELECT steam_id, SUM(amount) AS amount FROM claims GROUP BY steam_id ORDER BY steam_id').all().map(r => [r.steam_id, r.amount]);
try {
  await payWeeklyLeaders({ DB }, time + 60000, 'https://example.org');
  assert.deepEqual(totals(), []);
  players[2].weeklyCash.earned = 900;
  assert.deepEqual(await run(), [1, 2]);
  assert.deepEqual(totals(), [[a, 300], [b, 1000]]);
  winner.steamId = a;
  players[0].weeklyCash.earned = 60;
  assert.deepEqual(await run(), [0, 0]);
  assert.deepEqual(totals(), [[a, 300], [b, 1000]]);
  sql.exec('DELETE FROM claims');
  players[0].weeklyCash.start = start - 604800000;
  assert.deepEqual(await run(), [1, 1]);
  assert.deepEqual(totals(), [[a, 500], [b, 500]]);
  sql.exec('DELETE FROM claims');
  players[1].weeklyCash.earned = 0;
  winner.weekXp = '+0';
  assert.deepEqual(await run(), [0, 0]);
  assert.deepEqual(totals(), []);
  // Three winners on both boards, with two players switching places.
  const d = '76561198066225274';
  players.push({ steamId: d, weeklyCash: { start, earned: 10 } });
  players[0].weeklyCash.start = start;
  players[0].weeklyCash.earned = 100;
  players[1].weeklyCash.earned = 80;
  clan.weeklyLeaders = [b, a, d].map((steamId, i) => ({ rank: i + 1, steamId, weekXp: '+5K' }));
  assert.deepEqual(await run(), [3, 3]);
  assert.deepEqual(totals(), [[a, 800], [b, 800], [d, 200]]);
  clan.weeklyLeaders[2].steamId = c;
  players[3].weeklyCash.earned = 200;
  assert.deepEqual(await run(), [0, 0]);
  assert.deepEqual(totals(), [[a, 800], [b, 800], [d, 200]]);
  sql.exec('DELETE FROM claims');
  clan.weeklyLeaders[1].steamId = b;
  players[3].weeklyCash.earned = 0;
  assert.deepEqual(await run(), [2, 2]);
  assert.deepEqual(totals(), [[c, 100], [a, 500], [b, 800]]);
  sql.exec('DELETE FROM claims');
  failProfile = true;
  await assert.rejects(run(), /Could not refresh weekly cash standings/);
  const awardedBoards = sql.prepare('SELECT DISTINCT challenge_id FROM claims').all().map(row => row.challenge_id);
  assert.deepEqual(awardedBoards, ['leader-clan-xp']);
} finally {
  globalThis.fetch = original;
  sql.close();
}
