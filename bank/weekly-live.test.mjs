import assert from 'node:assert/strict';
import { fetchWeeklyCash, fetchWeeklyXp, parseWeeklyLeaders } from './src/weekly-live.js';

const steamId = '76561198045937278';
const html = 'Clan XP this week +45K 2 contributing Top this week<div class="flex items-center justify-between"><a href="/profile/' + steamId + '">A &amp; B</a> +12.3K</div>';
assert.deepEqual(parseWeeklyLeaders(html), [{ rank: 1, steamId, name: 'A & B', weekXp: '+12.3K' }]);
assert.throws(() => parseWeeklyLeaders('changed layout'));

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  if (url.includes('/clan/')) return new Response(html);
  if (url.endsWith(steamId)) return new Response('{"syncs":[{"t":1797292800000,"cash":10},{"t":1797292801000,"cash":30}]}');
  return new Response('', { status: 503 });
};
try {
  const xp = await fetchWeeklyXp();
  assert.equal(xp.weeklyLeaders[0].weekXp, '+12.3K');
  assert.equal(xp.weekXp, '45K');
  const cash = await fetchWeeklyCash([{ steamId }, { steamId: '76561198058722648' }], 1797292802000);
  assert.deepEqual(cash, [
    { steamId, weeklyCash: { start: 1797292800000, earned: 20 } },
    { steamId: '76561198058722648', error: true },
  ]);
} finally {
  globalThis.fetch = originalFetch;
}