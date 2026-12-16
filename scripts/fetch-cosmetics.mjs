import { readFile, writeFile } from 'node:fs/promises';

const rosterPath = new URL('../web/players.json', import.meta.url);
const tracker = 'https://wardogstracker.gg';

function decode(text) {
  return text.replace(/&#(x[\da-f]+|\d+);/gi, (_, code) =>
    String.fromCodePoint(Number(code.startsWith('x') ? '0' + code : code)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function collection(html) {
  const page = html.replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '');
  if (page.includes('>No cosmetics<')) return [];
  const items = [];
  // The public skins page lists badges separately from other cosmetics.
  for (const [, section] of page.matchAll(/<section [^>]*aria-label="(?:Badges|Cosmetics)"[^>]*>([\s\S]*?)<\/section>/g)) {
    const expected = section.match(/(\d+) owned/);
    const start = items.length;
    for (const card of section.split(/title="Meta\.Cosmetic\./).slice(1)) {
      const labels = [...card.matchAll(/<span class="truncate[^"]*">([^<]+)<\/span>/g)];
      if (labels.length < 2) throw new Error('Missing cosmetic label');
      const image = card.match(/src="(\/images\/game\/skins\/[^"]+)"/);
      const link = card.match(/href="(\/database\/skins\/[^"]+)"/);
      items.push({
        name: decode(labels[0][1]),
        type: decode(labels[1][1]),
        equipped: card.includes('>Equipped</span>'),
        imageUrl: image ? tracker + image[1] : null,
        url: link ? tracker + link[1] : null,
      });
    }
    if (!expected || items.length - start !== Number(expected[1])) throw new Error('Unexpected cosmetic count');
  }
  if (!items.length) throw new Error('No public collection found');
  return items;
}

const roster = JSON.parse(await readFile(rosterPath, 'utf8'));
for (const player of roster.players) {
  delete player.cosmetics;
  if (!/^7656119\d{10}$/.test(player.steamId)) continue;
  try {
    const response = await fetch(tracker + '/profile/' + player.steamId + '/skins', {
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error('Tracker returned HTTP ' + response.status);
    player.cosmetics = collection(await response.text());
  } catch (error) {
    console.warn('Cosmetics unavailable for', player.steamId, error.message);
  }
}
// Item pages publish tracker-wide ownership and the current cash equivalent.
async function itemDetails(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Item returned HTTP ' + response.status);
    const text = (await response.text())
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    if (!attempt && !text.includes('players own it') && text.includes('Loading')) continue;
    const number = (pattern) => {
      const match = text.match(pattern);
      return match ? Number(match[1].replaceAll(',', '')) : null;
    };
    const source = text.match(/how to get it (.+?) gold shop now/i)?.[1];
    return {
      owners: number(/players own it ([\d,]+)/i),
      gold: number(/price ([\d,]+) gold/i),
      cashToday: number(/([\d,]+) cash today/i),
      source: text.includes('only available from the Event') ? 'Event exclusive' : source,
    };
  }
}

const details = new Map();
for (const player of roster.players) {
  for (const item of player.cosmetics || []) {
    // Some badges only have an image link on the profile.
    const slug = item.imageUrl?.match(/\/skins\/([a-z0-9-]+)\.webp$/)?.[1];
    const url = item.url || (slug && tracker + '/database/skins/' + slug);
    if (!url) continue;
    if (!details.has(url)) {
      try {
        details.set(url, await itemDetails(url));
      } catch (error) {
        console.warn('Cosmetic details unavailable for', url, error.message);
        details.set(url, null);
      }
    }
    const info = details.get(url);
    if (info) Object.assign(item, info);
  }
}
await writeFile(rosterPath, JSON.stringify(roster, null, 2) + '\n');
