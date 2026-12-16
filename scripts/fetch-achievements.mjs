import { readFile, writeFile } from 'node:fs/promises';

const path = new URL('../web/players.json', import.meta.url);
const roster = JSON.parse(await readFile(path, 'utf8'));
let available = 0;
for (const player of roster.players) {
  delete player.steamAchievements;
  if (!/^7656119\d{10}$/.test(player.steamId)) continue;
  try {
    const url = 'https://steamcommunity.com/profiles/' + player.steamId + '/achievements/1867240?l=english';
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Steam returned HTTP ' + response.status);
    const html = await response.text();
    // Steam can show the game's global list without disclosing the player's progress.
    const match = html.match(/>\s*Achievements:\s*(\d+)\s*\/\s*(\d+)\s*</i);
    if (!match || Number(match[2]) === 0 || Number(match[1]) > Number(match[2])) continue;
    player.steamAchievements = Number(match[1]);
    available++;
  } catch (error) {
    console.warn('Steam achievements unavailable:', error.message);
  }
}
console.log('Public Steam achievement totals:', available, 'of', roster.players.length);
// Enrich only the Pages build copy of the roster.
await writeFile(path, JSON.stringify(roster, null, 2) + '\n');
