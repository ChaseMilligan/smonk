const CLAN_URL = 'https://wardogstracker.gg/clan/cmxk6s4dyeswkqwnhel1yvzns';
const BOARD_URL = 'https://wardogstracker.gg/leaderboards/clans';
const CLAN_SLUG = 'cmxk6s4dyeswkqwnhel1yvzns';
const OUT = new URL('../web/clan.json', import.meta.url);

function decode(html) {
  return html
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&mdash;|&#8212;/g, '—')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)));
}

function flatten(html) {
  const start = html.search(/class="v3-bleed/);
  if (start < 0) throw new Error('Clan page layout changed.');
  return decode(html.slice(start, start + 90000))
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function read(text, pattern, label) {
  const match = text.match(pattern);
  if (!match) throw new Error('Could not read ' + label + ' from the clan page.');
  return match;
}

function parseClan(html) {
  const text = flatten(html);
  const summary = read(
    text,
    /(\d+) members · #(\d+) of (\d+) clans · ([^·]+?) · ([^·]+?) · since (\d{4}-\d{2}-\d{2})/,
    'summary'
  );
  const level = read(text, /Clan level (\d+) ([\d.]+[KMB]) XP to (?:level )?(\d+)/, 'level');
  const week = read(text, /Clan XP this week \+?([\d.]+[KMB]) (\d+) contributing/, 'weekly XP');
  const stats = read(
    text,
    /Average level ([\d.]+) Highest level (\d+) Total career XP ([\d,]+)/,
    'averages'
  );
  const challenge = read(
    text,
    /Weekly challenge Resets Monday (.+?) (\d+) \/ (\d+) \+? ?([\d.]+[KMB]) clan XP/,
    'challenge'
  );
  const about = read(
    text,
    /Recruiting (Open|On request|Invite only) (.+?) About (.+?) Stats,/,
    'about'
  );

  return {
    name: 'SMONK ONE WEED',
    tag: 'SMNK',
    url: CLAN_URL,
    members: Number(summary[1]),
    rank: Number(summary[2]),
    clans: Number(summary[3]),
    region: summary[4].trim(),
    language: summary[5].trim(),
    since: summary[6],
    level: Number(level[1]),
    xpToNext: level[2],
    nextLevel: Number(level[3]),
    weekXp: week[1],
    contributing: Number(week[2]),
    averageLevel: Number(stats[1]),
    highestLevel: Number(stats[2]),
    careerXp: Number(stats[3].replace(/,/g, '')),
    challenge: challenge[1].trim(),
    challengeDone: Number(challenge[2]),
    challengeGoal: Number(challenge[3]),
    challengeReward: challenge[4],
    recruiting: about[1],
    recruitingNote: about[2].trim(),
    about: about[3].trim(),
    fetchedAt: new Date().toISOString(),
    source: 'WARDOGS Tracker',
    sourceUrl: CLAN_URL,
  };
}

function stripTags(value) {
  return decode(value)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseMovement(cell) {
  const title = decode((cell.match(/title="([^"]*)"/) || [])[1] || '');
  const up = title.match(/Up (\d+)/);
  const down = title.match(/Down (\d+)/);
  if (up) return { direction: 'up', places: Number(up[1]) };
  if (down) return { direction: 'down', places: Number(down[1]) };
  return { direction: 'flat', places: 0 };
}

function parseBoard(html) {
  const start = html.indexOf('<table');
  const end = html.indexOf('</table>', start);
  if (start < 0 || end < 0) throw new Error('Clan leaderboard layout changed.');
  const rows = html.slice(start, end).split('<tr').slice(1);
  const clans = [];
  for (const row of rows) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1]);
    if (cells.length < 7) continue;
    const link = cells[1].match(/href="\/clan\/([^"]+)"/);
    const rank = Number((cells[0].match(/text-ink-dim">(\d+)</) || [])[1]);
    if (!link || !rank) continue;
    const tagSpan = cells[1].match(/font-mono[\s\S]*?>([\s\S]*?)<\/span>/);
    const names = [...cells[1].matchAll(/<span class="truncate[^"]*">([\s\S]*?)<\/span>/g)];
    const week = stripTags(cells[6]).replace(/^\+/, '');
    clans.push({
      rank,
      tag: tagSpan ? stripTags(tagSpan[1]).replace(/^\[|\]$/g, '') : '',
      name: names.length ? stripTags(names[0][1]) : stripTags(cells[1]),
      url: 'https://wardogstracker.gg/clan/' + link[1],
      averageLevel: stripTags(cells[2]),
      level: Number(stripTags(cells[3])),
      members: Number(stripTags(cells[5])),
      weekXp: week || '—',
      movement: parseMovement(cells[0]),
    });
  }
  if (!clans.length) throw new Error('Clan leaderboard had no rows.');
  return clans;
}

function attachNeighbors(clan, html) {
  const board = parseBoard(html);
  const index = board.findIndex((row) => row.url.endsWith('/' + CLAN_SLUG));
  const total = html.match(/(\d+)\s*clans/);
  if (total) clan.clans = Number(total[1]);
  if (index < 0) {
    console.warn('SMONK is outside the first page of the clan leaderboard, so neighbors were skipped.');
    clan.ahead = null;
    clan.behind = null;
    return;
  }
  const place = board[index];
  clan.rank = place.rank;
  clan.place = place;
  clan.ahead = index > 0 ? board[index - 1] : null;
  clan.behind = index < board.length - 1 ? board[index + 1] : null;
}

const headers = { 'User-Agent': 'smonk-board/1.0 (+https://chasemilligan.github.io/smonk/)' };
const response = await fetch(CLAN_URL, { headers });
if (!response.ok) throw new Error('Clan page returned HTTP ' + response.status);
const clan = parseClan(await response.text());
const board = await fetch(BOARD_URL, { headers });
if (!board.ok) throw new Error('Clan leaderboard returned HTTP ' + board.status);
attachNeighbors(clan, await board.text());
await import('node:fs/promises').then((fs) => fs.writeFile(OUT, JSON.stringify(clan, null, 2) + '\n'));
console.log(JSON.stringify(clan, null, 2));
