const CLAN_URL = 'https://wardogstracker.gg/clan/cmxk6s4dyeswkqwnhel1yvzns';
const OUT = new URL('../web/clan.json', import.meta.url);

function decode(html) {
  return html
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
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

const response = await fetch(CLAN_URL, {
  headers: { 'User-Agent': 'smonk-board/1.0 (+https://chasemilligan.github.io/smonk/)' },
});
if (!response.ok) throw new Error('Clan page returned HTTP ' + response.status);
const clan = parseClan(await response.text());
await import('node:fs/promises').then((fs) => fs.writeFile(OUT, JSON.stringify(clan, null, 2) + '\n'));
console.log(JSON.stringify(clan, null, 2));
