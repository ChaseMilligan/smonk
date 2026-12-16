import { readFile, writeFile } from 'node:fs/promises';
import { cashHistory, weeklyCash } from './weekly-cash.mjs';

const path = new URL('../web/players.json', import.meta.url);
const roster = JSON.parse(await readFile(path, 'utf8'));
const now = Date.now();
for (const player of roster.players) {
  delete player.weeklyCash;
  if (!/^7656119\d{10}$/.test(player.steamId)) continue;
  try {
    const response = await fetch('https://wardogstracker.gg/profile/' + player.steamId, {
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error('Tracker returned HTTP ' + response.status);
    const summary = weeklyCash(cashHistory(await response.text()), now);
    if (summary) player.weeklyCash = summary;
  } catch (error) {
    console.warn('Weekly cash unavailable for', player.steamId, error.message);
  }
}
console.log('Public cash histories:', roster.players.filter(p => p.weeklyCash).length);
await writeFile(path, JSON.stringify(roster, null, 2) + '\n');
