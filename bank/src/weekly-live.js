import { cashHistory, weeklyCash } from '../../scripts/weekly-cash.mjs';

const CLAN_URL = 'https://wardogstracker.gg/clan/cmxk6s4dyeswkqwnhel1yvzns';

export function decode(html) {
  return html.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&mdash;|&#8212;/g, '—').replace(/&ndash;|&#8211;/g, '–')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)));
}

export function parseWeeklyLeaders(html) {
  const marker = html.indexOf('Top this week');
  if (marker < 0) throw new Error('Weekly clan XP is unavailable.');
  const rows = [...html.slice(marker, marker + 16000).matchAll(/<div class="flex items-center justify-between[^"]*">([\s\S]*?)<\/div>/g)];
  return rows.flatMap(([markup]) => {
    const profile = markup.match(/<a[^>]+href="\/profile\/(\d+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!profile) return [];
    const name = decode(profile[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const amount = decode(markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')).match(/\+\s*([\d,.]+\s*[KMB]?)/i);
    if (!name || !amount) return [];
    return [{ steamId: profile[1], name, weekXp: '+' + amount[1].replace(/\s+/g, '') }];
  }).slice(0, 3).map((leader, index) => ({ ...leader, rank: index + 1 }));
}

export async function fetchWeeklyXp() {
  const response = await fetch(CLAN_URL, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Could not fetch weekly clan XP.');
  const html = await response.text();
  const text = decode(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const total = text.match(/Clan XP this week \+?([\d.]+[KMB]) \d+ contributing/);
  return { weeklyLeaders: parseWeeklyLeaders(html), weekXp: total ? total[1] : null };
}

export async function fetchWeeklyCash(players, now = Date.now()) {
  const results = [];
  let index = 0;
  async function collect() {
    while (index < players.length) {
      const current = index++;
      results[current] = await readPlayer(players[current]);
    }
  }
  async function readPlayer(player) {
    if (!/^7656119\d{10}$/.test(player?.steamId || '')) return null;
    try {
      const response = await fetch('https://wardogstracker.gg/profile/' + player.steamId, {
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 404) return { steamId: player.steamId, weeklyCash: null };
      if (!response.ok) throw new Error('Tracker returned HTTP ' + response.status);
      return { steamId: player.steamId, weeklyCash: weeklyCash(cashHistory(await response.text()), now) };
    } catch {
      return { steamId: player.steamId, error: true };
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, players.length) }, collect));
  return results.filter(Boolean);
}