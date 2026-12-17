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

function parseWeeklyLeaders(html) {
  const marker = html.indexOf('Top this week');
  if (marker < 0) return [];
  const section = html.slice(marker, marker + 16000);
  const rows = [...section.matchAll(/<div class="flex items-center justify-between[^\"]*">([\s\S]*?)<\/div>/g)];
  return rows.flatMap(([markup]) => {
    const profile = markup.match(/<a[^>]+href="\/profile\/(\d+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!profile) return [];
    const name = decode(profile[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const amount = decode(markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')).match(/\+\s*([\d,.]+\s*[KMB]?)/i);
    if (!name || !amount) return [];
    return [{
      rank: 0,
      steamId: profile[1],
      name,
      weekXp: '+' + amount[1].replace(/\s+/g, ''),
    }];
  }).slice(0, 3).map((leader, index) => ({ ...leader, rank: index + 1 }));
}

function parseMemberProfiles(html) {
  const profiles = new Map();
  for (const [, steamId, markup] of html.matchAll(/<a\b[^>]*href="\/profile\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const avatar = markup.match(/<img\b[^>]*src="(https:\/\/avatars\.steamstatic\.com\/[^\"]+)"/);
    if (!avatar || profiles.has(steamId)) continue;
    const frame = markup.match(/data-frame-tip="([^\"]+)"/);
    profiles.set(steamId, {
      steamId,
      avatarUrl: decode(avatar[1]),
      avatarFrame: frame ? decode(frame[1]) : null,
    });
  }
  return [...profiles.values()];
}

function parseClan(html) {
  const text = flatten(html);
  const summary = read(
    text,
    /(\d+) members · #(\d+) of (\d+) clans · ([^·]+?) · ([^·]+?) · since (\d{4}-\d{2}-\d{2})/,
    'summary'
  );
  const level = read(text, /Clan level (\d+) ([\d.]+[KMB]) XP to (?:level )?(\d+)/, 'level');
  // Read the level meter before flattening the page. XP remaining is rounded.
  const progress = html.match(/Clan level<\/span>\s*<span\b[^>]*>\s*<i\b[^>]*?\bwidth:\s*(\d+(?:\.\d+)?)%/i);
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
    levelProgress: progress ? Number(progress[1]) : null,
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
    weeklyLeaders: parseWeeklyLeaders(html),
    memberProfiles: parseMemberProfiles(html),
  };
}

function extractEscapedValue(html, marker) {
  const at = html.indexOf(marker);
  if (at < 0) throw new Error('Clan leaderboard payload changed.');
  const chunk = html.slice(at, at + 150000).replace(/\\"/g, '"');
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < chunk.length; i += 1) {
    const ch = chunk[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') depth += 1;
    else if (ch === '}' || ch === ']') {
      depth -= 1;
      if (depth === 0) return JSON.parse(chunk.slice(0, i + 1));
    }
  }
  throw new Error('Clan leaderboard payload changed.');
}

function formatCount(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function boardEntry(row, rank, weekXp) {
  return {
    rank,
    tag: row.tag || '',
    name: row.name,
    url: 'https://wardogstracker.gg/clan/' + (row.slug || row.id),
    level: row.clanLevel,
    clanXp: formatCount(row.clanXp),
    averageLevel: row.avgLevel == null ? '—' : String(row.avgLevel),
    members: row.members,
    weekXp: weekXp == null ? '—' : formatCount(weekXp),
  };
}

function attachNeighbors(clan, html) {
  const payload = extractEscapedValue(html, '{\\"season\\":null,\\"rows\\":');
  const rows = payload.rows;
  if (!Array.isArray(rows) || !rows.length) throw new Error('Clan leaderboard had no rows.');
  const week = payload.past && payload.past.week ? payload.past.week : {};
  const ranked = rows.slice().sort((a, b) => {
    if (a.clanLevel !== b.clanLevel) return b.clanLevel - a.clanLevel;
    if (a.clanXp !== b.clanXp) return b.clanXp - a.clanXp;
    return String(a.name).localeCompare(String(b.name));
  });
  const index = ranked.findIndex((row) => row.id === CLAN_SLUG);
  if (index < 0) {
    console.warn('SMONK was not on the clan leaderboard, so neighbors were skipped.');
    clan.place = null;
    clan.ahead = null;
    clan.behind = null;
    return;
  }
  clan.rank = index + 1;
  clan.clans = ranked.length;
  clan.place = boardEntry(ranked[index], index + 1, week[ranked[index].id]);
  clan.ahead = index > 0 ? boardEntry(ranked[index - 1], index, week[ranked[index - 1].id]) : null;
  clan.behind = index < ranked.length - 1
    ? boardEntry(ranked[index + 1], index + 2, week[ranked[index + 1].id])
    : null;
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
