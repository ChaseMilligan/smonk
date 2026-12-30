const ROLES = [
  ['assault', 'Assault'],
  ['medic', 'Medic'],
  ['recon', 'Recon'],
  ['support', 'Support'],
  ['driver', 'Driver'],
  ['pilot', 'Pilot'],
];

const GROUPS = [
  ['weapons', 'Weapons'],
  ['vehicles', 'Vehicles'],
  ['gear', 'Gear'],
  ['attachments', 'Attachments'],
  ['ammunition', 'Ammunition'],
  ['unmatched', 'Unmatched'],
];

let unlockFilter = '';
let unlockSearch = '';
let unlockPercent = '';
const page = document.body.dataset.page || 'home';
const memberId = new URLSearchParams(window.location.search).get('steam') || '';
let snapshot = null;
let clanData = null;
let liveWeekly = null;
let lastFetchedAt = null;
let loading = false;
let carouselScroll = 0;
let leaderCarouselScroll = 0;

const board = document.querySelector('#board');
const freshnessEl = document.querySelector('#freshness');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(value);
}

function formatWhen(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function clanLink(clan) {
  if (!clan) return '';
  if (typeof clan === 'string') return esc(clan);
  const label = [clan.tag ? '[' + clan.tag + ']' : '', clan.name || clan.slug || ''].filter(Boolean).join(' ');
  if (!label) return '';
  const href = safeUrl(clan.url);
  return href ? '<a href="' + esc(href) + '">' + esc(label) + '</a>' : esc(label);
}

function numeric(player, key) {
  const stats = player.stats;
  if (key === 'level') return stats ? stats.wardogLevel : null;
  if (key === 'xp') return stats ? stats.careerXp : null;
  if (key === 'cash') return stats ? stats.cash : null;
  if (key === 'gold') return stats ? stats.gold : null;
  if (key === 'unlocks') return stats ? stats.unlocks : null;
  if (key === 'value') return player.unlockValue ? player.unlockValue.cash : null;
  if (key === 'achievements') return player.achievements;
  if (key === 'rank') return player.leaderboardRank;
  if (key === 'synced') return stats && stats.syncedAt ? Date.parse(stats.syncedAt) : null;
  if (key.startsWith('role:')) {
    const role = key.slice(5);
    return stats && stats.roles && stats.roles[role] ? stats.roles[role].level : null;
  }
  return null;
}

function cell(player, key) {
  if (player.error && !player.stats && key !== 'name' && key !== 'achievements') {
    return { text: '—', title: player.error, hidden: false };
  }
  const stats = player.stats;
  if (key === 'cash' || key === 'gold') {
    if (!stats) return { text: '—', title: 'Not synced yet', hidden: false };
    if (stats[key] == null) return { text: 'Hidden', title: 'Hidden by the player', hidden: true };
    return { text: formatNumber(stats[key]), title: '', hidden: false };
  }
  if (key === 'value') {
    if (player.unlockValue && player.unlockValue.cash != null) {
      return { text: formatNumber(player.unlockValue.cash), title: '', hidden: false };
    }
    if (!player.stats && !player.unlocks) return { text: '—', title: 'Not synced yet', hidden: false };
    return { text: 'Hidden', title: 'Hidden by the player', hidden: true };
  }
  if (key === 'rank') {
    if (player.leaderboardRank == null) return { text: '—', title: 'Hidden from leaderboards', hidden: false };
    const total = player.leaderboardPlayers == null ? '' : ' of ' + formatNumber(player.leaderboardPlayers);
    return { text: '#' + formatNumber(player.leaderboardRank), title: 'Rank ' + player.leaderboardRank + total, hidden: false };
  }
  if (key === 'synced') {
    return { text: formatWhen(stats && stats.syncedAt), title: stats && stats.syncedAt ? stats.syncedAt : 'Not synced yet', hidden: false };
  }
  const value = numeric(player, key);
  if (value == null || Number.isNaN(value)) {
    return { text: '—', title: stats ? '' : 'Not synced yet', hidden: false };
  }
  return { text: formatNumber(value), title: '', hidden: false };
}

function rosterOrder(players) {
  return players.slice().sort((a, b) => {
    const av = numeric(a, 'level');
    const bv = numeric(b, 'level');
    const aMissing = av == null || Number.isNaN(av);
    const bMissing = bv == null || Number.isNaN(bv);
    if (aMissing && bMissing) return a.name.localeCompare(b.name);
    if (aMissing) return 1;
    if (bMissing) return -1;
    if (bv !== av) return bv - av;
    return a.name.localeCompare(b.name);
  });
}

function memberHref(player) {
  return 'member.html?steam=' + encodeURIComponent(player.steamId);
}

const LEADER_ICONS = {
  level: 'progression',
  xp: 'growth',
  cash: 'cash',
  gold: 'gold-nuggets',
  unlocks: 'key',
  value: 'emerald',
  achievements: 'achievement',
  rank: 'laurels-trophy',
  'role:assault': 'ak47',
  'role:medic': 'ambulance',
  'role:recon': 'binoculars',
  'role:support': 'healing-shield',
  'role:driver': 'steering-wheel',
  'role:pilot': 'jet-fighter',
};

function leaderIcon(key) {
  return '<img class="leader-icon" src="assets/stat-' + LEADER_ICONS[key] + '.png" alt="">';
}

function dogRankIcon() {
  return '<span class="leader-rank-icon" aria-hidden="true"></span>';
}

function rankBadge(rank, label) {
  if (rank > 3) return '<b class="rank-number">#' + esc(String(rank)) + '</b>';
  const place = Number(rank);
  const title = label || 'Rank ' + place;
  return '<span class="rank-medal place-' + place + '" role="img" aria-label="' + esc(title) + '">' + dogRankIcon() + '</span>';
}

const LEADERS = [
  ['level', 'Wardog level', 'high'],
  ['xp', 'Career XP', 'high'],
  ['cash', 'Cash', 'high'],
  ['gold', 'Gold', 'high'],
  ['unlocks', 'Unlocks', 'high'],
  ['value', 'Unlock value', 'high'],
  ['achievements', 'Achievements', 'high'],
  ['rank', 'Global rank', 'low'],
].concat(ROLES.map(([key, label]) => ['role:' + key, label, 'high']));

function statLeaders(players, key, direction) {
  const scored = [];
  for (const player of players) {
    const value = numeric(player, key);
    if (value == null || Number.isNaN(value) || value === 0) continue;
    const shown = cell(player, key);
    if (shown.hidden) continue;
    scored.push({ player, value, text: shown.text });
  }
  scored.sort((a, b) => {
    if (a.value !== b.value) return direction === 'low' ? a.value - b.value : b.value - a.value;
    return a.player.name.localeCompare(b.player.name);
  });
  return scored.slice(0, 3);
}

function renderLeaders(players) {
  const cards = LEADERS.map(([key, label, direction]) => {
    const ranked = statLeaders(players, key, direction);
    if (!ranked.length) return '';
    const steps = ranked.map((item, index) => {
      const place = index + 1;
      return '<a class="leader-entry place-' + place + '" href="' + esc(memberHref(item.player)) + '">'
        + '<span class="leader-rank" role="img" aria-label="Rank ' + place + ', wolf howl">' + dogRankIcon() + '</span>'
        + avatar(item.player)
        + '<span class="leader-details"><strong>' + styledName(item.player.steamId, item.player.name) + '</strong>'
        + '<em>' + esc(item.text) + '</em></span></a>';
    }).join('');
    return '<article class="leader"><h3 class="leader-label">' + leaderIcon(key) + '<span>' + esc(label) + '</span></h3><div class="podium">' + steps + '</div></article>';
  }).join('');
  if (!cards) return '';
  return '<section id="leaders" class="leaders carousel"><div class="carousel-head"><h2>Stat leaders</h2><div class="carousel-actions">'
    + '<button type="button" class="nav-button" data-scroll="prev" aria-label="Show previous stat leaders">Prev</button>'
    + '<button type="button" class="nav-button" data-scroll="next" aria-label="Show next stat leaders">Next</button>'
    + '</div></div><div class="leader-grid scroller" tabindex="0" aria-label="Stat leader categories">'
    + cards + '</div></section>';
}

function avatar(player, size = 64, preview) {
  const url = safeUrl(player.avatarUrl);
  const face = url
    ? '<img src="' + esc(url) + '" alt="">'
    : '<span class="avatar-fallback" aria-hidden="true">' + esc((player.name || '?').slice(0, 1).toUpperCase()) + '</span>';
  const frameId = preview || bankState.styles[player.steamId]?.frame;
  if (!Object.hasOwn(SHOP_FRAMES, frameId)) return face;
  const pad = Math.max(3, Math.round(size * 0.09));
  return '<span class="avatar-frame frame-' + frameId + '" style="background:' + esc(SHOP_FRAMES[frameId]) + ';padding:' + pad + 'px">' + face + '</span>';
}

function memberAvatar(steamId, name) {
  const players = snapshot && Array.isArray(snapshot.players) ? snapshot.players : [];
  const player = players.find((item) => item.steamId === String(steamId));
  const clanMember = clanData && Array.isArray(clanData.memberProfiles)
    ? clanData.memberProfiles.find((item) => item.steamId === String(steamId))
    : null;
  return avatar({
    steamId,
    name: player && player.name ? player.name : name,
    avatarUrl: player && player.avatarUrl ? player.avatarUrl : (clanMember && clanMember.avatarUrl),
  }, 32);
}

function clanTag(player) {
  const clan = player.clan;
  if (!clan) return '';
  if (typeof clan === 'string') return clan;
  return clan.tag ? '[' + clan.tag + ']' : (clan.name || '');
}

function renderCard(player, topLevel) {
  const level = cell(player, 'level');
  const xp = cell(player, 'xp');
  const cash = cell(player, 'cash');
  const gold = cell(player, 'gold');
  const unlocks = cell(player, 'unlocks');
  const rank = cell(player, 'rank');
  const affiliation = clanTag(player);
  const ourTag = clanData?.tag || 'SMNK';
  const ourName = clanData?.name || 'SMONK ONE WEED';
  const ours = [ourTag, '[' + ourTag + ']', ourName, '[' + ourTag + '] ' + ourName];
  const tag = ours.some((label) => label.toUpperCase() === affiliation.toUpperCase()) ? '' : affiliation;
  const onTop = topLevel != null && numeric(player, 'level') === topLevel;
  const facts = [
    ['Rank', rank],
    ['Cash', cash],
    ['Gold', gold],
    ['Unlocks', unlocks],
  ].map(([label, shown]) => {
    return '<span><small>' + esc(label) + '</small><strong class="' + (shown.hidden ? 'hidden-val' : '') + '">' + esc(shown.text) + '</strong></span>';
  }).join('');
  const problem = player.error ? '<span class="card-problem">' + esc(player.error) + '</span>' : '';

  return '<a class="member-card' + (player.error ? ' is-missing' : '') + '" href="' + esc(memberHref(player)) + '">'
    + '<span class="card-id">' + avatar(player) + '<span><span class="card-name">' + styledName(player.steamId, player.name) + '</span>'
    + (tag ? '<span class="card-tag">' + esc(tag) + '</span>' : '') + '</span>'
    + (onTop ? '<span class="badge">On top</span>' : '') + '</span>'
    + '<span class="card-level ' + (level.hidden ? 'hidden-val' : '') + '">' + esc(level.text) + '</span>'
    + '<span class="card-level-label">Wardog level</span>'
    + '<span class="card-xp">' + esc(xp.text) + ' career XP</span>'
    + '<span class="card-facts">' + facts + '</span>'
    + problem
    + '<span class="card-sync">Synced ' + esc(cell(player, 'synced').text) + '</span>'
    + '</a>';
}

function renderCarousel(players) {
  const ordered = rosterOrder(players);
  const levels = ordered.map((player) => numeric(player, 'level')).filter((value) => value != null && !Number.isNaN(value));
  const topLevel = levels.length ? Math.max(...levels) : null;
  return '<section id="roster" class="carousel">'
    + '<div class="carousel-head"><h2>Clan roster</h2><div class="carousel-actions">'
    + '<button type="button" class="nav-button" data-scroll="prev" aria-label="Show previous members">Prev</button>'
    + '<button type="button" class="nav-button" data-scroll="next" aria-label="Show next members">Next</button>'
    + '</div></div>'
    + '<div class="scroller" tabindex="0" aria-label="SMNK members">'
    + ordered.map((player) => renderCard(player, topLevel)).join('')
    + '</div></section>';
}

function unlockOwnership(players) {
  const owners = new Map();
  let total = 0;
  for (const player of players) {
    if (!player.unlocks || player.unlockError) continue;
    total++;
    const ids = new Set(player.unlocks.items.map((item) => item.gameId.toLowerCase()));
    for (const id of ids) {
      if (id) owners.set(id, (owners.get(id) || 0) + 1);
    }
  }
  return { owners, total };
}

function unlockPercentage(count, total) {
  return count ? String(Math.round(100 * count / total)) : '';
}

function unlockCard(item, ownership) {
  const name = item.name || item.gameId || 'Unknown item';
  const href = safeUrl(item.url);
  const image = safeUrl(item.imageUrl);
  const count = ownership.owners.get(item.gameId.toLowerCase());
  const percent = unlockPercentage(count, ownership.total);
  const rate = count
    ? '<span>' + percent + '% · ' + count + '/' + ownership.total + '</span>'
    : '';
  const art = image ? '<img loading="lazy" src="' + esc(image) + '" alt="">' : leaderIcon('unlocks');
  const content = '<div class="unlock-art">' + art + '</div>'
    + '<div class="unlock-meta">' + esc(item.type || 'Unmatched') + rate + '</div>'
    + '<strong>' + esc(name) + (href ? '<span aria-hidden="true"> ↗</span>' : '') + '</strong>';
  return href
    ? '<a class="unlock-card" data-percent="' + percent + '" href="' + esc(href) + '">' + content + '</a>'
    : '<div class="unlock-card" data-percent="' + percent + '">' + content + '</div>';
}

function renderCosmetics(player) {
  const items = player.cosmetics;
  const heading = '<section id="cosmetics" class="cosmetics"><h2>Cosmetics</h2>';
  if (!items?.length) {
    return heading + '<p class="synced">' + (items ? 'No cosmetics owned.' : 'Cosmetics unavailable.')
      + '</p></section>';
  }
  const equipped = items.filter((item) => item.equipped).length;
  const cards = items.map((item) => {
    const image = safeUrl(item.imageUrl);
    const link = safeUrl(item.url);
    const art = image ? '<img loading="lazy" src="' + esc(image) + '" alt="">' : leaderIcon('achievements');
    const price = item.gold != null
      ? formatNumber(item.gold) + (item.gold === 1 ? ' gold bar' : ' gold bars')
      : esc(item.source || 'Price unavailable');
    const cash = item.cashToday != null ? '$' + formatNumber(item.cashToday) + ' cash today' : '';
    const owners = item.owners == null ? '—' : formatNumber(item.owners);
    const facts = '<div class="cosmetic-facts"><span>' + price + '</span>'
      + (cash ? '<span>' + cash + '</span>' : '')
      + '<span>Tracked owners <b>' + owners + '</b></span></div>';
    const content = '<div class="unlock-art">' + art
      + (item.equipped ? '<span class="equipped">Equipped</span>' : '') + '</div>'
      + '<div class="unlock-meta">' + esc(item.type) + '</div>'
      + '<strong>' + esc(item.name) + (link ? '<span aria-hidden="true"> ↗</span>' : '') + '</strong>' + facts;
    return link ? '<a class="unlock-card" href="' + esc(link) + '">' + content + '</a>'
      : '<div class="unlock-card">' + content + '</div>';
  }).join('');
  return heading + '<div class="unlock-summary"><span>' + items.length + ' owned · ' + equipped + ' equipped</span>'
    + '<a href="https://wardogstracker.gg/profile/' + encodeURIComponent(player.steamId) + '/skins">View on Tracker ↗</a></div>'
    + '<div class="unlock-group">' + cards + '</div></section>';
}

function renderUnlocks(player, players) {
  if (player.error && !player.unlocks) return '';
  const heading = '<section id="unlocks" class="unlocks"><h2>Unlocks</h2>';
  if (!player.unlocks) {
    return heading + '<p class="synced">' + (player.unlockError ? 'Unlocks unavailable.' : 'Hidden by the player.') + '</p></section>';
  }
  const { items, total, matched, unmatched } = player.unlocks;
  const summary = [
    formatNumber(total ?? items.length) + ' total',
    matched != null ? formatNumber(matched) + ' matched' : '',
    unmatched != null ? formatNumber(unmatched) + ' unmatched' : '',
  ].filter(Boolean).join(' · ');
  const value = player.unlockValue?.cash != null
    ? formatNumber(player.unlockValue.cash) + ' cash across ' + formatNumber(player.unlockValue.itemsCounted || 0) + ' priced items'
    : 'Unlock value hidden';
  const intro = heading + '<div class="unlock-summary"><span>' + summary + '</span><span>' + value + '</span></div>';
  if (!items.length) return intro + '</section>';

  const ownership = unlockOwnership(players);
  const percentages = new Set(items.map((item) =>
    unlockPercentage(ownership.owners.get(item.gameId.toLowerCase()), ownership.total)
  ));
  if (!percentages.has(unlockPercent)) unlockPercent = '';
  const options = [...percentages].filter(Boolean).sort((a, b) => a - b).map((percent) =>
    '<option value="' + percent + '"' + (percent === unlockPercent ? ' selected' : '') + '>' + percent + '% unlocked</option>'
  ).join('');
  const groups = new Map(GROUPS.map(([key, label]) => [key, { label, items: [] }]));
  for (const item of items) {
    const key = item.group || 'unmatched';
    if (!groups.has(key)) groups.set(key, { label: key, items: [] });
    groups.get(key).items.push(item);
  }
  const filters = [['', 'All', items.length]];
  const cards = [];
  for (const [key, group] of groups) {
    if (!group.items.length) continue;
    filters.push([key, group.label, group.items.length]);
    group.items.sort((a, b) => String(a.name || a.gameId).localeCompare(String(b.name || b.gameId)));
    cards.push('<div class="unlock-group" data-group="' + esc(key) + '">' + group.items.map((item) => unlockCard(item, ownership)).join('') + '</div>');
  }
  const buttons = filters.map(([key, label, count]) =>
    '<button type="button" data-filter="' + esc(key) + '" aria-pressed="' + (key === unlockFilter) + '">'
      + esc(label) + ' <span>' + count + '</span></button>').join('');
  return intro + '<p class="synced">Unlock rates show how many roster members own each item. Only public collections are counted.</p>'
    + '<div class="unlock-tools"><div class="unlock-filters" role="group" aria-label="Unlock categories">'
    + buttons + '</div><select aria-label="Filter by unlock percentage">'
    + '<option value="">All percentages</option>' + options + '</select>'
    + '<input type="search" aria-label="Search unlocks" placeholder="Search unlocks" value="' + esc(unlockSearch) + '"></div>'
    + '<p class="synced" role="status" hidden>No matching unlocks.</p>' + cards.join('') + '</section>';
}

function filterUnlocks() {
  const section = board.querySelector('.unlocks');
  if (!section?.querySelector('.unlock-tools')) return;
  const query = unlockSearch.trim().toLowerCase();
  let found = false;
  for (const button of section.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === unlockFilter));
  }
  for (const group of section.querySelectorAll('.unlock-group')) {
    group.hidden = !!unlockFilter && group.dataset.group !== unlockFilter;
    if (group.hidden) continue;
    for (const card of group.children) {
      card.hidden = (unlockPercent !== '' && card.dataset.percent !== unlockPercent)
        || !card.querySelector('strong').textContent.toLowerCase().includes(query);
      if (!card.hidden) found = true;
    }
  }
  section.querySelector('[role="status"]').hidden = found;
}

// Cumulative XP by level, shared by all roles. https://wardogstracker.gg/roles/medic
const ROLE_LEVEL_XP = [
  0, 200, 750, 1250, 3000, 6250, 9250, 13000, 17250, 22500,
  36750, 49000, 62250, 76500, 91250, 118250, 142500, 172000, 200750, 235250,
  275000, 299000, 326750, 353750, 384500, 419750, 454750, 493750, 530750, 570250,
  625000, 693000, 777000, 869000, 975000, 1125000, 1168500, 1216000, 1262000, 1311500,
  1365000, 1415500, 1470000, 1523000, 1580000, 1643500, 1700000, 1760000, 1818500, 1881000,
  1950000, 1995000, 2042500, 2089000, 2138500, 2193000, 2240500, 2290500, 2340000, 2391500,
  2449500, 2499500, 2552500, 2604000, 2659000, 2720500, 2774000, 2830000, 2885000, 2943000,
  3008500, 3065000, 3124500, 3182500, 3244500, 3320500, 3394000, 3481500, 3565500, 3659500,
  3765500, 3856000, 3955000, 4051500, 4157500, 4289500, 4397500, 4514000, 4627000, 4750000,
  4907500, 5038000, 5178500, 5315500, 5464000, 5655000, 5816500, 5990000, 6159000, 6341000,
  6600000,
];

function renderRole(key, label, role) {
  const level = role?.level;
  const xp = role?.xp;
  const start = ROLE_LEVEL_XP[level];
  const next = ROLE_LEVEL_XP[level + 1];
  const maxed = level === ROLE_LEVEL_XP.length - 1;
  const known = Number.isInteger(level) && Number.isFinite(xp) && xp >= start && xp < next;
  const width = maxed ? 100 : known ? 100 * (xp - start) / (next - start) : null;
  const remaining = maxed ? 'Max level' : known
    ? formatNumber(next - xp) + ' XP to Lv ' + (level + 1) : 'Progress unavailable';
  const bar = width == null ? '' : '<div class="role-track" role="progressbar" aria-label="' + label
    + ' level progress" aria-valuenow="' + Math.floor(width) + '" aria-valuetext="' + remaining
    + '"><i style="width:' + width + '%"></i></div>';
  return '<div class="role">' + leaderIcon('role:' + key)
    + '<strong>' + label + '</strong><span>Lv ' + (level == null ? '—' : formatNumber(level)) + '</span>'
    + bar + '<em>' + (xp == null ? '—' : formatNumber(xp) + ' XP total') + '</em><em>' + remaining + '</em></div>';
}

function renderDossier(player, players) {
  const profile = safeUrl(player.profileUrl);
  const twitch = safeUrl(player.twitch);
  const links = [
    profile ? '<a href="' + esc(profile) + '">Tracker profile</a>' : '',
    twitch ? '<a href="' + esc(twitch) + '">Twitch</a>' : '',
    clanLink(player.clan),
  ].filter(Boolean).join(' · ');

  const tiles = [
    ['xp', 'Career XP'], ['achievements', 'Achievements'], ['unlocks', 'Unlocks'],
    ['value', 'Unlock value'], ['cash', 'Cash'], ['gold', 'Gold'],
  ].map(([key, label]) => {
    const stat = cell(player, key);
    return '<div class="stat">' + leaderIcon(key) + '<span>' + label + '</span>'
      + '<strong class="' + (stat.hidden ? 'hidden-val' : '') + '">' + esc(stat.text) + '</strong></div>';
  }).join('');

  const roleStats = player.stats?.roles || {};
  const roles = ROLES.map(([key, label]) => renderRole(key, label, roleStats[key])).join('');

  const synced = player.stats && player.stats.syncedAt
    ? 'Last synced to WARDOGS Tracker · ' + formatWhen(player.stats.syncedAt)
    : 'This player has not synced stats yet.';
  const problem = player.error
    ? '<p class="notice">' + esc(player.error) + '</p>'
    : (player.unlockError ? '<p class="notice">' + esc(player.unlockError) + '</p>' : '');

  return '<article class="dossier" id="player-' + esc(player.steamId) + '">'
    + '<header class="dossier-head"><div class="identity">' + avatar(player, 104)
    + '<div><span class="profile-label">[SMNK] &nbsp; / &nbsp; Member profile</span>'
    + '<h1>' + styledName(player.steamId, player.name) + '</h1>'
    + '<p class="meta-links">' + (player.note && player.note !== player.name ? esc(player.note) + ' · ' : '') + links + '</p>'
    + '</div></div><div class="profile-record">'
    + '<div><span>Wardog level</span><strong>' + esc(cell(player, 'level').text) + '</strong></div>'
    + '<div><span>Leaderboard</span><strong>' + esc(cell(player, 'rank').text) + '</strong></div>'
    + '</div></header>'
    + problem
    + '<div class="stat-grid">' + tiles + '</div>'
    + '<h2 id="roles" class="role-title">Role breakdown</h2><p class="role-caption">Progress toward the next level in each role</p><div class="role-grid">' + roles + '</div>'
    + '<p class="synced">' + esc(synced) + '</p>'
    + renderUnlocks(player, players)
    + renderCosmetics(player)
    + '</article>';
}

function render() {
  renderBank();
  if (!snapshot) {
    freshnessEl.textContent = 'No snapshot yet.';
    board.innerHTML = '';
    return;
  }

  const updated = formatWhen(snapshot.fetchedAt);
  const next = formatWhen(snapshot.nextRefreshAt);
  const problem = snapshot.refreshError ? ' Last refresh failed: ' + snapshot.refreshError : '';
  const justUpdated = new URLSearchParams(window.location.search).get('updated');
  const signedIn = justUpdated === '1'
    ? 'Your stats were just read from WARDOGS. '
    : (justUpdated === 'stale' ? 'Signed in, but WARDOGS did not return a new read. Showing the last saved stats. ' : '');
  freshnessEl.textContent = signedIn + 'Read from WARDOGS Tracker ' + updated + '. This page checks again around ' + next + '.' + problem;

  const players = Array.isArray(snapshot.players) ? snapshot.players : [];
  if (page !== 'member' && clanData) renderClan(clanData);
  if (page === 'member') {
    renderMember(players);
    return;
  }

  if (players.length === 0) {
    board.innerHTML = '<section class="empty"><h2>SMNK is clear</h2>'
      + '<p>Nobody on the roster has synced with WARDOGS Tracker yet.</p></section>';
    return;
  }

  board.innerHTML = renderCarousel(players) + renderLeaders(players);
  board.querySelectorAll('.scroller').forEach((scroller) => {
    const isLeaders = scroller.classList.contains('leader-grid');
    scroller.scrollLeft = isLeaders ? leaderCarouselScroll : carouselScroll;
    bindCarousel(scroller, (scrollLeft) => {
      if (isLeaders) leaderCarouselScroll = scrollLeft;
      else carouselScroll = scrollLeft;
    });
  });
}

function renderMember(players) {
  renderSyncPanel(readSession());
  const player = players.find((item) => item.steamId === memberId);
  if (!player) {
    document.title = 'Not on the roster · SMNK';
    board.innerHTML = '<section class="empty"><h2>Not on the SMNK roster</h2>'
      + '<p>That SteamID is not on this board. <a href="./">Back to the clan</a>.</p></section>';
    return;
  }
  document.title = player.name + ' · SMNK';
  board.innerHTML = renderDossier(player, players);
  if (typeof profileHistory === 'function') profileHistory(board.querySelector('.dossier'));
  if (bankRoot) board.querySelector('.dossier').insertBefore(bankRoot, board.querySelector('.unlocks, .cosmetics'));
  filterUnlocks();
}

const API = 'https://wardogstracker.gg/api/v1';
const POLL_MS = 15 * 60 * 1000;
const EXTRA_KEY = 'smonk-extra-players';
const HIDDEN_KEY = 'smonk-hidden-players';
const ROLES_KEYS = ['assault', 'medic', 'recon', 'support', 'driver', 'pilot'];

function readStored(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeStored(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

async function apiGet(path) {
  let last = { ok: false, status: 0, data: {} };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(API + path, { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    last = { ok: response.ok, status: response.status, data };
    if (response.ok || (response.status !== 429 && response.status < 500)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return last;
}

function blankPlayer(entry) {
  return {
    steamId: entry.steamId,
    note: entry.note || '',
    name: entry.note || entry.steamId,
    avatarUrl: null,
    profileUrl: 'https://wardogstracker.gg/profile/' + entry.steamId,
    twitch: null,
    clan: null,
    error: null,
    stats: null,
    weeklyCash: entry.weeklyCash,
    achievements: entry.steamAchievements ?? null,
    cosmetics: Array.isArray(entry.cosmetics) ? entry.cosmetics : null,
    leaderboardRank: null,
    leaderboardPlayers: null,
    unlocks: null,
    unlockValue: null,
  };
}

function applyPlayer(base, player) {
  base.name = player.name || base.name;
  base.avatarUrl = player.avatarUrl || null;
  base.profileUrl = player.profileUrl || base.profileUrl;
  base.twitch = player.twitch || null;
  base.clan = player.clan || null;
  base.leaderboardRank = player.leaderboardRank ?? null;
  base.leaderboardPlayers = player.leaderboardPlayers ?? null;
  base.error = null;
  const stats = player.stats;
  if (stats && typeof stats === 'object') {
    const roles = {};
    for (const role of ROLES_KEYS) {
      const roleStats = stats.roles && stats.roles[role] ? stats.roles[role] : {};
      roles[role] = { level: roleStats.level ?? null, xp: roleStats.xp ?? null };
    }
    base.stats = {
      wardogLevel: stats.wardogLevel ?? null,
      careerXp: stats.careerXp ?? null,
      cash: Object.prototype.hasOwnProperty.call(stats, 'cash') ? stats.cash : null,
      gold: Object.prototype.hasOwnProperty.call(stats, 'gold') ? stats.gold : null,
      unlocks: stats.unlocks ?? null,
      syncedAt: stats.syncedAt ?? null,
      roles,
    };
  }
  return base;
}

function applyUnlocks(base, payload) {
  const unlocks = payload && payload.unlocks;
  if (unlocks && typeof unlocks === 'object') {
    const items = Array.isArray(unlocks.items) ? unlocks.items.map((entry) => {
      const item = entry && entry.item && typeof entry.item === 'object' ? entry.item : {};
      return {
        gameId: entry && entry.gameId ? String(entry.gameId) : '',
        name: item.name || null,
        group: item.group || null,
        type: item.type || null,
        url: item.url || null,
        imageUrl: item.imageUrl || null,
      };
    }) : [];
    base.unlocks = {
      total: unlocks.total ?? null,
      matched: unlocks.matched ?? null,
      unmatched: unlocks.unmatched ?? null,
      items,
    };
    base.unlockError = null;
  }
  base.unlockValue = payload && payload.unlockValue ? {
    cash: payload.unlockValue.cash ?? null,
    itemsCounted: payload.unlockValue.itemsCounted ?? null,
  } : null;
  return base;
}

async function collectPlayer(entry) {
  const base = blankPlayer(entry);
  const [playerResponse, unlockResponse] = await Promise.all([
    apiGet('/players/' + entry.steamId),
    apiGet('/players/' + entry.steamId + '/unlocks'),
  ]);
  if (!playerResponse.ok) {
    base.error = playerResponse.status === 404
      ? 'This profile is private, hidden, or not on WARDOGS Tracker.'
      : 'WARDOGS Tracker returned HTTP ' + playerResponse.status + '.';
  } else {
    applyPlayer(base, playerResponse.data.player || {});
  }
  if (!unlockResponse.ok) {
    base.unlockError = 'Could not load unlocks.';
  } else {
    applyUnlocks(base, unlockResponse.data);
  }
  return base;
}

async function mapPool(items, limit, mapper) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await mapper(items[current]);
    }
  }
  const workers = [];
  const count = Math.min(limit, items.length);
  for (let i = 0; i < count; i += 1) workers.push(worker());
  await Promise.all(workers);
  return results;
}

async function loadRoster() {
  const response = await fetch('players.json', { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not load the SMNK roster.');
  const data = await response.json();
  const hidden = new Set(readStored(HIDDEN_KEY));
  const extras = readStored(EXTRA_KEY);
  const seen = new Set();
  const roster = [];
  for (const entry of [].concat(data.players || [], extras)) {
    if (!entry || !entry.steamId || hidden.has(entry.steamId) || seen.has(entry.steamId)) continue;
    seen.add(entry.steamId);
    roster.push({ steamId: String(entry.steamId), note: entry.note || '', weeklyCash: entry.weeklyCash, steamAchievements: entry.steamAchievements, cosmetics: entry.cosmetics });
  }
  return roster;
}

async function loadSnapshot() {
  if (loading) return;
  loading = true;
  try {
    const roster = await loadRoster();
    const players = await mapPool(roster, 4, collectPlayer);
    const fetchedAt = new Date().toISOString();
    snapshot = {
      fetchedAt,
      nextRefreshAt: new Date(Date.now() + POLL_MS).toISOString(),
      source: 'WARDOGS Tracker',
      sourceUrl: 'https://wardogstracker.gg',
      players,
    };
    lastFetchedAt = fetchedAt;
    renderAccount();
    render();
  } catch (error) {
    if (!snapshot) {
      freshnessEl.textContent = error.message || 'Could not load the squad snapshot.';
    }
  } finally {
    loading = false;
  }
}

function bindCarousel(scroller, rememberScroll) {
  let pointerId = null;
  let startX = 0;
  let startScroll = 0;
  let dragged = false;

  scroller.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    pointerId = event.pointerId;
    startX = event.clientX;
    startScroll = scroller.scrollLeft;
    dragged = false;
  });

  scroller.addEventListener('pointermove', (event) => {
    if (pointerId !== event.pointerId) return;
    const dx = event.clientX - startX;
    if (Math.abs(dx) < 8) return;
    dragged = true;
    scroller.classList.add('is-dragging');
    if (!scroller.hasPointerCapture(event.pointerId)) {
      scroller.setPointerCapture(event.pointerId);
    }
    scroller.scrollLeft = startScroll - dx;
  });

  const endDrag = (event) => {
    if (pointerId !== event.pointerId) return;
    pointerId = null;
    scroller.classList.remove('is-dragging');
    rememberScroll(scroller.scrollLeft);
  };
  scroller.addEventListener('pointerup', endDrag);
  scroller.addEventListener('pointercancel', endDrag);
  scroller.addEventListener('click', (event) => {
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    dragged = false;
  }, true);
  scroller.addEventListener('scroll', () => {
    rememberScroll(scroller.scrollLeft);
  }, { passive: true });
}

board.addEventListener('click', (event) => {
  const scrollButton = event.target.closest('[data-scroll]');
  if (scrollButton) {
    const carousel = scrollButton.closest('.carousel');
    const scroller = carousel && carousel.querySelector('.scroller');
    const card = scroller && scroller.firstElementChild;
    if (!scroller || !card) return;
    const gap = parseFloat(getComputedStyle(scroller).columnGap) || 14;
    const distance = card.getBoundingClientRect().width + gap;
    scroller.scrollBy({
      left: scrollButton.dataset.scroll === 'next' ? distance : -distance,
      behavior: 'smooth',
    });
  }
});

board.addEventListener('click', (event) => {
  const button = event.target.closest('.unlock-filters button');
  if (!button) return;
  unlockFilter = button.dataset.filter;
  filterUnlocks();
});

board.addEventListener('change', (event) => {
  if (!event.target.matches('.unlock-tools select')) return;
  unlockPercent = event.target.value;
  filterUnlocks();
});

board.addEventListener('input', (event) => {
  if (!event.target.matches('.unlock-tools input')) return;
  unlockSearch = event.target.value;
  filterUnlocks();
});

let rankMode = 'level';
try { if (localStorage.getItem('smonk-rank') === 'average') rankMode = 'average'; } catch {}

function renderClan(clan) {
  const root = document.querySelector('#clan');
  if (!root || !clan || !clan.name) return;
  const title = document.querySelector('#clan-title');
  title.textContent = clan.name;
  const url = safeUrl(clan.url);
  if (url) title.href = url;
  if (clan.tag) document.querySelector('.brand .mark').textContent = '[' + clan.tag + ']';
  const description = document.querySelector('#clan-description');
  description.textContent = clan.about || '';
  description.hidden = !description.textContent.trim();

  const progress = clan.levelProgress;
  const meter = Number.isFinite(progress) && progress >= 0 && progress <= 100
    ? '<div class="clan-level-meter"><progress max="100" value="' + progress
      + '" aria-label="Clan progress to level ' + esc(String(clan.nextLevel)) + '"></progress>'
      + '<small>' + (progress < 100 ? Math.min(99, Math.round(progress)) : 100) + '%</small></div>'
    : '';
  const switcher = clan.byAverage && clan.place
    ? '<div class="rank-mode" role="group" aria-label="Rank clans by">'
      + '<button type="button" data-rank="level">Clan level</button>'
      + '<button type="button" data-rank="average">Average level</button></div>'
    : '';
  const tiles = [
    ['Clan level', String(clan.level), meter],
    ['Rank', ''],
    ['Members', formatNumber(clan.members)],
    ['Average level', String(clan.averageLevel)],
    ['Highest level', formatNumber(clan.highestLevel)],
    ['Career XP', formatNumber(clan.careerXp)],
    ['This week', '+' + (liveWeekly?.weekXp ?? clan.weekXp)],
    ['To level ' + clan.nextLevel, clan.xpToNext + ' XP'],
  ].map(([label, value, extra = '']) => {
    return '<div class="clan-stat"' + (label === 'Rank' ? ' id="clan-rank" aria-live="polite"' : '') + '><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong>' + extra + '</div>';
  }).join('');
  const since = clan.since || '';
  const done = Number(clan.challengeDone);
  const goal = Number(clan.challengeGoal);
  const safeDone = Number.isFinite(done) ? done : 0;
  const safeGoal = Number.isFinite(goal) && goal > 0 ? goal : 0;
  const pct = safeGoal ? Math.max(0, Math.min(100, Math.round((safeDone / safeGoal) * 100))) : 0;
  const challengeTitle = clan.challenge || 'Weekly clan challenge';
  root.hidden = false;
  root.innerHTML = ''
    + '<section class="challenge">'
    + '<p class="clan-kicker">Weekly clan challenge</p>'
    + '<h2>' + esc(challengeTitle) + '</h2>'
    + '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + esc(String(safeGoal)) + '" aria-valuenow="' + esc(String(safeDone)) + '" aria-label="' + esc(challengeTitle) + '">'
    + '<span style="width:' + pct + '%"></span></div>'
    + '<p class="challenge-meta"><strong>' + formatNumber(safeDone) + ' / ' + formatNumber(safeGoal) + '</strong>'
    + '<span>' + pct + '% · +' + esc(clan.challengeReward || '') + ' clan XP</span></p>'
    + '</section>'
    + '<div class="overview-head"><h2>Clan stats</h2><p class="clan-meta">' + esc(clan.region || '') + (clan.language ? ' · ' + esc(clan.language) : '')
    + (since ? ' · since ' + esc(since) : '') + '</p>'
    + '</div><div class="clan-stats">' + tiles + '</div>'
    + '<div class="standings-head"><h2 class="standings-title">Standings</h2>' + switcher + '</div>' + renderStandings(clan)
    + '<p class="clan-note">' + esc(clan.recruitingNote || clan.recruiting || '') + '</p>';

  function showRank() {
    const average = Boolean(clan.byAverage && rankMode === 'average');
    const board = average ? clan.byAverage : clan;
    const rank = root.querySelector('#clan-rank');
    rank.querySelector('span').textContent = average ? 'Avg. level rank' : 'Clan level rank';
    rank.querySelector('strong').textContent = '#' + formatNumber(board.rank) + ' / ' + formatNumber(board.clans);
    for (const button of root.querySelectorAll('[data-rank]')) {
      button.setAttribute('aria-pressed', String(button.dataset.rank === (average ? 'average' : 'level')));
    }
    const around = root.querySelector('.around-us');
    if (!around) return;
    around.querySelector('.standings-note').textContent = average ? 'Clans with a published average' : 'By clan level';
    around.querySelector('ol').innerHTML = [board.ahead, board.place, board.behind]
      .map(entry => standingRow(entry, entry === board.place, average)).join('');
  }
  for (const button of root.querySelectorAll('[data-rank]')) {
    button.onclick = () => {
      rankMode = button.dataset.rank;
      try { localStorage.setItem('smonk-rank', rankMode); } catch {}
      showRank();
    };
  }
  showRank();
}

function standingRow(entry, ours, average) {
  if (!entry || !entry.name) return '';
  const tag = entry.tag ? '[' + entry.tag + '] ' : '';
  const details = [entry.clanXp + ' XP', entry.members + ' members'];
  if (average) details.unshift('Level ' + entry.level);
  else if (entry.averageLevel && entry.averageLevel !== '—') details.push('avg ' + entry.averageLevel);
  return '<li class="' + (ours ? 'us' : '') + '"><a href="' + esc(safeUrl(entry.url)) + '">'
    + '<b class="standing-rank">#' + esc(String(entry.rank)) + '</b>'
    + '<span class="standing-name"><strong>' + esc(tag + entry.name) + '</strong>'
    + '<em>' + esc(details.join(' · ')) + '</em></span>'
    + '<span class="standing-avg"><small>' + (average ? 'Average' : 'Level') + '</small>' + esc(String(average ? entry.averageLevel : entry.level)) + '</span>'
    + '</a></li>';
}

function weeklyLeaderRow(entry, label = 'Weekly XP', value = entry.weekXp) {
  if (!entry || !entry.name) return '';
  const name = String(entry.name).replace(/^\*\*(.*)\*\*$/, '$1');
  return '<li><a href="' + esc(memberHref({ steamId: entry.steamId })) + '">'
    + '<span class="standing-rank-slot">' + rankBadge(entry.rank, label + ' rank ' + entry.rank) + '</span>'
    + '<span class="member-list-avatar" aria-hidden="true">' + memberAvatar(entry.steamId, name) + '</span>'
    + '<span class="standing-name"><strong>' + styledName(entry.steamId, name) + '</strong></span>'
    + '<span class="standing-avg"><small>' + esc(label) + '</small>' + esc(String(value)) + '</span>'
    + '</a></li>';
}

function renderCashLeaders(players) {
  const start = challengePeriodIndexes().weeklyReset - 7 * 86400000;
  const liveCash = new Map((liveWeekly?.weeklyCash || []).map((entry) => [entry.steamId, entry]));
  players = players.map((player) => {
    const entry = liveCash.get(player.steamId);
    return entry && !entry.error ? { ...player, weeklyCash: entry.weeklyCash } : player;
  });
  const eligible = players.filter((player) => player.weeklyCash?.start === start
    && Number.isFinite(player.stats?.cash) && player.name && player.name !== player.steamId);
  const leaders = eligible.filter((player) => player.weeklyCash.earned > 0)
    .sort((a, b) => b.weeklyCash.earned - a.weeklyCash.earned || a.name.localeCompare(b.name, 'en'))
    .slice(0, 3);
  const rows = leaders.map((player, index) => weeklyLeaderRow({
    ...player, rank: index + 1,
  }, 'Cash', '$' + formatNumber(player.weeklyCash.earned))).join('');
  const empty = !snapshot ? 'Loading earnings…' : eligible.length
    ? 'No cash gains recorded yet this week.' : 'Waiting for public cash syncs.';
  return '<section class="standings weekly-standings cash-leaders">'
    + '<p class="clan-kicker">Weekly cash</p>'
    + '<p class="standings-note">Estimated WARDOGS earnings</p>'
    + (rows ? '<ol>' + rows + '</ol>' : '<p class="standings-note">' + empty + '</p>')
    + '</section>';
}

function renderStandings(clan) {
  const weeklyRows = (liveWeekly?.weeklyLeaders ?? clan.weeklyLeaders ?? []).map((entry) => weeklyLeaderRow(entry)).join('');
  const around = clan.place
    ? '<section class="standings around-us"><p class="clan-kicker">Around us</p>'
      + '<p class="standings-note"></p><ol></ol></section>'
    : '';
  const weekly = weeklyRows
    ? '<section class="standings weekly-standings"><p class="clan-kicker">Weekly clan XP</p>'
      + '<p class="standings-note">XP earned by members</p>'
      + '<ol>' + weeklyRows + '</ol></section>'
    : '';
  const cash = renderCashLeaders(snapshot?.players || []);
  return '<div class="clan-rankings">' + around + weekly + cash + '</div>'
    + '<details class="weekly-prizes"><summary><span>Weekly SMONK prizes</span>'
    + '<span>1st <b>$500</b></span><span>2nd <b>$300</b></span><span>3rd <b>$100</b></span>'
    + '</summary><p>Each board pays $MONK on Monday at 5:59 PM Regina time, one minute before reset. Place on both to collect both prizes.</p>'
    + '<p>Cash estimates count wallet increases between syncs. Spending between syncs can hide earnings.</p></details>';
}

async function loadClan() {
  const root = document.querySelector('#clan');
  if (!root && page !== 'member') return;
  try {
    const response = await fetch('clan.json', { cache: 'no-store' });
    if (!response.ok) return;
    clanData = await response.json();
    if (root) renderClan(clanData);
    renderAccount();
    renderBank();
  } catch {
    if (root) root.hidden = true;
  }
}

async function loadWeekly() {
  if (page !== 'home' || !bankState.api) return;
  try {
    const response = await fetch(bankEndpoint('/weekly'), { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    liveWeekly = {
      weeklyLeaders: data.weeklyLeaders ?? liveWeekly?.weeklyLeaders ?? null,
      weekXp: data.weekXp ?? liveWeekly?.weekXp ?? null,
      weeklyCash: data.weeklyCash ?? liveWeekly?.weeklyCash ?? null,
    };
    if (clanData) renderClan(clanData);
  } catch {
    return;
  }
}

const SESSION_KEY = 'smonk-session';
const bankRoot = document.querySelector('#bank');
const bankState = {
  checkingBonus: true,
  api: '',
  challenges: [],
  balances: [],
  styles: {},
  shop: [],
  shopping: false,
  shopOpen: false,
  shopMessage: '',
  me: null,
  error: '',
};

const SHOP_FRAMES = {
  red: '#ff394d',
  orange: '#ff7800',
  ember: '#ffad85',
  yellow: '#ffe331',
  toxic: '#80ff00',
  green: '#14c65b',
  mint: '#6affa9',
  teal: '#00aa9c',
  aurora: '#66e7ff',
  blue: '#3085ff',
  indigo: '#5150e9',
  violet: '#ad5cff',
  magenta: '#f538cf',
  pink: '#ff94bc',
  brown: '#aa683f',
  white: '#ffffff',
  grey: '#9299a3',
  black: '#000000',
  circuit: 'url("assets/frame-circuit.svg") center / cover no-repeat #062a32',
  copper: 'repeating-linear-gradient(120deg,#58251b 0%,#e5884e 7%,#ffe7b4 10%,#c16437 14%,#491f19 21%)',
  rally: 'linear-gradient(135deg,#ff273f 0 24%,transparent 24% 76%,#ff273f 76%), repeating-conic-gradient(#f9f7ee 0 25%,#19191b 25% 50%) 0 0 / 18% 18%',
  hazmat: 'repeating-linear-gradient(135deg,#ffce24 0 6px,#1a1916 6px 12px)',
  tartan: 'repeating-linear-gradient(90deg,#151227aa 0 4px,transparent 4px 8px,#ffdc9377 8px 9px,transparent 9px 14px), repeating-linear-gradient(#b51e38 0 5px,#4a0c29 5px 9px,#e54b49 9px 14px)',
  carbon: 'repeating-conic-gradient(#929fae 0 25%,#333e51 25% 50%) 0 0 / 7px 7px',
  lagoon: 'repeating-linear-gradient(115deg,#006070 0,#02e1bd 5px,#d6ffff 6px,#009eb7 9px,#023752 14px)',
  honeycomb: 'url("assets/frame-honeycomb.svg") center / 14px 24px repeat #532907',
  synth: 'repeating-linear-gradient(90deg,#2a0f5980 0 2px,transparent 2px 8px), linear-gradient(150deg,#ffd254,#ff536d 35%,#cc32ff 65%,#603aff)',
  serpent: 'linear-gradient(135deg,#ffdd72,#05694a,#82ffd2,#005137)',
  corsair: 'linear-gradient(135deg,#eef6fc,#202539,#9d102c,#161624)',
  tempest: 'linear-gradient(45deg,#384cf7,#97eeff,#3435ca,#fafdaa)',
  royal: 'repeating-linear-gradient(115deg,#7c4210,#ffe085 8%,#fffaca 12%,#c68017 19%,#7c4210 24%)',
  frost: 'repeating-conic-gradient(from 12deg,#163d99,#4cb9ff 10deg,#e1ffff 18deg,#3879ce 24deg,#163d99 30deg)',
  fenrir: 'linear-gradient(135deg,#adff32,#0d2314,#87ef35)',
  phoenix: 'linear-gradient(155deg,#ffb235,#7d0824,#ff5918)',
  eclipse: 'linear-gradient(135deg,#94eeff,#451083,#eabaff)',
  nova: 'conic-gradient(#5d2aa6,#fb72da,#422398,#50edff,#7314af,#ff85ef,#442496,#5d2aa6)',
};

function nameStyle(id) {
  const frame = ({ lime: 'toxic', ice: 'aurora', peach: 'ember' })[id] || id?.slice(5);
  const colour = SHOP_FRAMES[frame];
  if (!/^#[a-f0-9]{6}$/i.test(colour)) return '';
  const backing = ['black', 'indigo'].includes(frame) ? ';background-color:#fff;padding:0 3px;border-radius:3px' : '';
  return 'color:' + colour + backing;
}

function styledName(steamId, name, preview, base = bankState.styles[steamId]) {
  const styles = { ...base };
  if (preview) styles[preview.slot] = preview.id;
  const style = nameStyle(styles.colour);
  const classes = [styles.font, styles.effect].filter(id => /^(font|effect)-[a-z0-9-]+$/.test(id));
  if (!style && !classes.length) return esc(name);
  return '<span class="' + classes.join(' ') + '" style="' + style + '">' + esc(name) + '</span>';
}

const shopView = { slot: 'frame', tier: '', filter: '', page: 0, picks: {} };
const shopSlots = { frame: 'Frames', colour: 'Colours', font: 'Fonts', effect: 'Animations' };

function renderShop(session) {
  if (!bankState.shop.length) return '';
  const me = session && bankState.me?.steamId === session.steamId ? bankState.me : null;
  const player = snapshot?.players.find(item => item.steamId === session?.steamId);
  const name = session?.name || player?.name || 'Your name';
  const equipped = bankState.styles[session?.steamId] || {};
  const { slot, tier, picks } = shopView;
  const look = { ...equipped, ...picks };
  const owned = item => me?.owned?.includes(item.id);
  const items = bankState.shop.filter(item => item.slot === slot
    && (slot !== 'frame' || !tier || item.tier === tier)
    && (!me || !shopView.filter || (shopView.filter === 'owned' ? owned(item)
      : !owned(item) && item.price <= me.dollars)));
  const size = 8;
  const pages = Math.ceil(items.length / size);
  const index = Math.max(0, Math.min(shopView.page, pages - 1));
  shopView.page = index;
  const selected = bankState.shop.find(item => item.id === look[slot]);
  const face = frame => avatar({ avatarUrl: player?.avatarUrl, name }, 64, frame);
  const options = (values, value) => Object.entries(values).map(([key, label]) =>
    '<option value="' + key + '"' + (value === key ? ' selected' : '') + '>' + label + '</option>').join('');
  const tabs = Object.entries(shopSlots).map(([key, label]) =>
    '<button type="button" data-slot="' + key + '" aria-pressed="' + (slot === key) + '">' + label + '</button>').join('');
  let action = '';
  if (!session) action = '<a class="claim" href="auth/start.html">Sign in to shop</a>';
  else if (!me) action = 'Balance unavailable';
  else if (selected) {
    const mode = equipped[slot] === selected.id ? 'remove' : owned(selected) ? 'equip' : 'buy';
    const short = mode === 'buy' && me.dollars < selected.price;
    const label = short ? '$' + formatNumber(selected.price - me.dollars) + ' short'
      : mode === 'buy' ? 'Buy for $' + formatNumber(selected.price) : mode === 'equip' ? 'Equip' : 'Remove';
    action = '<button type="button" class="claim" data-shop="' + esc(selected.id) + '" data-action="' + mode + '"'
      + (bankState.shopping || short ? ' disabled' : '') + '>' + label + '</button>';
  }
  const cards = items.slice(index * size, (index + 1) * size).map(item => {
    const preview = slot === 'frame' ? '<span class="frame-preview">' + face(item.id) + '</span>'
      : '<strong>' + styledName(session?.steamId, name, item, look) + '</strong>';
    const status = equipped[slot] === item.id ? 'Equipped' : owned(item) ? 'Owned' : '$' + formatNumber(item.price);
    return '<button type="button" class="shop-item' + (item.tier === 'Ultra Premium' ? ' ultra-item' : '') + '"'
      + ' data-try="' + esc(item.id) + '" aria-pressed="' + (look[slot] === item.id) + '">'
      + '<span class="shop-preview" aria-hidden="true">' + preview + '</span>'
      + '<b>' + esc(item.name) + '</b><small>' + (item.tier ? esc(item.tier) + ' · ' : '') + status + '</small></button>';
  }).join('');
  const tiers = { '': 'All tiers', Solid: 'Solid', Deluxe: 'Deluxe', Premium: 'Premium', 'Ultra Premium': 'Ultra Premium' };
  return '<details class="shop"' + (bankState.shopOpen ? ' open' : '') + '><summary>SMONK Shop'
    + '<span>' + (me ? '$' + formatNumber(me.dollars) + ' available' : bankState.shop.length + ' items') + '</span></summary>'
    + '<div class="shop-tabs">' + tabs + '</div><div class="shop-layout">'
    + '<section class="shop-look"><div class="shop-model"><span class="frame-preview">' + face(look.frame) + '</span>'
    + '<strong>' + styledName(session?.steamId, name, null, look) + '</strong></div>'
    + '<div class="shop-choice"><b>' + (selected ? esc(selected.name) : 'Select an item to preview') + '</b>'
    + action + '<button type="button" data-reset-look>Reset preview</button></div>'
    + '<p role="status">' + esc(bankState.shopMessage) + '</p></section>'
    + '<div class="shop-catalogue"><div class="shop-tools">'
    + (slot === 'frame' ? '<select aria-label="Frame tier" data-filter="tier">' + options(tiers, tier) + '</select>' : '')
    + (me ? '<select aria-label="Inventory" data-filter="filter">' + options({ '': 'All items', owned: 'Owned', affordable: 'Can afford' }, shopView.filter) + '</select>' : '')
    + '<small>' + items.length + (items.length === 1 ? ' item' : ' items') + '</small></div>'
    + (cards ? '<div class="shop-grid">' + cards + '</div>' : '<p>No matching items. <button type="button" data-clear-shop>Clear filters</button></p>')
    + (pages > 1 ? '<div class="shop-pages"><button type="button" data-turn="-1"' + (!index ? ' disabled' : '') + '>Previous</button>'
      + (index + 1) + ' / ' + pages + '<button type="button" data-turn="1"' + (index + 1 === pages ? ' disabled' : '') + '>Next</button></div>' : '')
    + '</div></div><p>Try a frame, colour, font and animation together. Select an item to try it on before buying.</p></details>';
}

function updateShop(control) {
  const { slot, try: id, filter, turn } = control.dataset;
  const shop = control.closest('.shop');
  const focus = [...control.attributes].find(attr => attr.name.startsWith('data-'));
  bankState.shopOpen = true;
  bankState.shopMessage = '';
  if (slot) shopView.slot = slot;
  if (id) shopView.picks[shopView.slot] = id;
  if (filter) shopView[filter] = control.value;
  if (control.hasAttribute('data-reset-look')) shopView.picks = {};
  if (control.hasAttribute('data-clear-shop')) shopView.filter = shopView.tier = '';
  if (turn) shopView.page += Number(turn);
  else if (slot || filter || control.hasAttribute('data-clear-shop')) shopView.page = 0;
  shop.outerHTML = renderShop(readSession());
  const target = bankRoot.querySelector('[' + focus.name + '="' + CSS.escape(focus.value) + '"]:enabled')
    || bankRoot.querySelector('.shop [aria-pressed="true"]');
  target?.focus({ preventScroll: true });
  if (turn) bankRoot.querySelector('.shop-tabs').scrollIntoView({ block: 'start' });
}

async function useShop(button) {
  const session = readSession();
  const id = button.dataset.shop;
  const action = button.dataset.action;
  const item = bankState.shop.find(entry => entry.id === id);
  if (!session || !item || bankState.shopping || session.steamId !== bankState.me?.steamId) return;
  if (action === 'buy' && !window.confirm('Buy ' + item.name + ' for ' + formatNumber(item.price) + ' $MONK?')) return;
  bankState.shopping = true;
  bankState.shopOpen = true;
  button.disabled = true;
  try {
    const response = await fetch(bankEndpoint('/shop'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.token },
      body: JSON.stringify({ id, action }),
    });
    const data = await response.json();
    if (response.status === 401) sessionStorage.removeItem(SESSION_KEY);
    if (Array.isArray(data.owned) && bankState.me?.steamId === session.steamId) {
      Object.assign(bankState.me, { dollars: data.dollars, owned: data.owned });
      bankState.styles[session.steamId] = data.equipped;
      const balance = bankState.balances.find(row => row.steamId === session.steamId);
      if (balance) balance.dollars = data.dollars;
    }
    if (response.ok && action !== 'buy') delete shopView.picks[item.slot];
    bankState.shopMessage = response.ok
      ? item.name + ({ buy: ' purchased. Select Equip to wear it.', equip: ' equipped.', remove: ' removed.' })[action]
      : data.error || 'Shop unavailable.';
  } catch {
    bankState.shopMessage = 'Could not confirm the change. Refresh to check your inventory.';
  } finally {
    bankState.shopping = false;
    renderAccount();
    render();
  }
}

function renderSyncPanel(session) {
  const panel = document.querySelector('.sync-panel');
  if (!panel) return;
  if (page === 'member') {
    panel.hidden = !snapshot?.players.some(player => player.steamId === memberId)
      || Boolean(session && session.steamId !== memberId);
    if (panel.hidden) return;
  }
  const link = panel.querySelector('a');
  link.href = page === 'member' && session ? 'auth/start.html?steam=' + encodeURIComponent(memberId) : 'auth/start.html';
  panel.querySelector('h2').textContent = session ? 'Update your stats' : 'Sign in to update your stats';
  link.textContent = session ? 'Update my stats' : 'Sign in with Steam';
  panel.querySelector('p').textContent = session
    ? 'Close WARDOGS before updating your stats.'
    : 'Close WARDOGS before signing in with Steam.';
  const reward = panel.querySelector('.sync-reward');
  const me = session && bankState.me?.steamId === session.steamId ? bankState.me : null;
  const today = 'day:' + new Date().toISOString().slice(0, 10);
  const available = me?.periods?.daily === today ? me.bonusAvailable : undefined;
  reward.classList.toggle('available', available === true);
  if (!session) reward.textContent = 'Earn 50 $MONK on your first successful update each day.';
  else if (available === true) reward.textContent = '50 $MONK available on your next successful update.';
  else if (available === false) reward.textContent = '50 $MONK already collected. Resets daily at 6 PM Regina time.';
  else reward.textContent = bankState.checkingBonus
    ? 'Checking your 50 $MONK bonus…'
    : 'Could not verify your 50 $MONK bonus. Refresh to try again.';
}

function renderAccount() {
  const link = document.querySelector('#account');
  if (!link) return;
  const session = readSession();
  renderSyncPanel(session);
  if (!session) {
    link.className = 'account';
    link.href = 'auth/start.html';
    link.textContent = 'Sign in';
    return;
  }
  const fromBank = bankState.me && bankState.me.steamId === session.steamId ? bankState.me.name : '';
  const name = String(session.name || fromBank || 'My profile').replace(/[\u0000-\u001f]/g, '').trim() || 'My profile';
  link.className = 'account is-in';
  link.href = 'member.html?steam=' + encodeURIComponent(session.steamId);
  const portrait = document.createElement('span');
  portrait.className = 'member-list-avatar';
  portrait.setAttribute('aria-hidden', 'true');
  portrait.innerHTML = memberAvatar(session.steamId, name);
  const state = document.createElement('span');
  state.className = 'account-status';
  state.textContent = 'Signed in';
  const who = document.createElement('strong');
  who.innerHTML = styledName(session.steamId, name);
  link.replaceChildren(portrait, state, who);
}

function readSession() {
  try {
    const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (!value || typeof value.token !== 'string' || !/^7656119\d{10}$/.test(value.steamId || '')) return null;
    if (value.exp && Number(value.exp) * 1000 < Date.now()) return null;
    return value;
  } catch {
    return null;
  }
}

function bankEndpoint(path) {
  return bankState.api.replace(/\/$/, '') + path;
}

function namedPlayer(steamId) {
  const players = snapshot && Array.isArray(snapshot.players) ? snapshot.players : [];
  const player = players.find((item) => item.steamId === steamId);
  if (player && player.name) return player.name;
  const session = readSession();
  if (session && session.steamId === steamId && session.name) return session.name;
  return steamId;
}

function dollarRows() {
  const amounts = new Map(bankState.balances.map((row) => [row.steamId, Number(row.dollars) || 0]));
  const players = snapshot && Array.isArray(snapshot.players) ? snapshot.players : [];
  const rows = players.map((player) => ({
    steamId: player.steamId,
    name: player.name || player.steamId,
    dollars: amounts.get(player.steamId) || 0,
  }));
  for (const balance of bankState.balances) {
    if (!rows.some((row) => row.steamId === balance.steamId)) {
      rows.push({
        steamId: balance.steamId,
        name: namedPlayer(balance.steamId),
        dollars: Number(balance.dollars) || 0,
      });
    }
  }
  const namedRows = rows.filter((row) => String(row.name).trim() !== String(row.steamId));
  namedRows.sort((a, b) => b.dollars - a.dollars || a.name.localeCompare(b.name));
  return namedRows;
}

function challengeProgress(challenge) {
  const rows = bankState.me && Array.isArray(bankState.me.progress) ? bankState.me.progress : [];
  return rows.find((item) => item.id === challenge.id) || null;
}

function challengePeriodIndexes(now = new Date()) {
  // Match bank/src/period.js. Monday 6 PM in Regina is Tuesday 00:00 UTC.
  const dayIndex = Math.floor(now.getTime() / 86400000);
  const mondayIndex = dayIndex - 1 - ((now.getUTCDay() + 5) % 7);
  const weekIndex = Math.floor(mondayIndex / 7);
  return {
    dayIndex, weekIndex,
    dailyReset: (dayIndex + 1) * 86400000,
    weeklyReset: (mondayIndex + 8) * 86400000,
  };
}

function updateChallengeTimers() {
  const now = Date.now();
  for (const timer of bankRoot.querySelectorAll('[data-reset]')) {
    const remaining = Math.max(0, Math.ceil((Number(timer.dataset.reset) - now) / 1000));
    const days = Math.floor(remaining / 86400);
    const clock = [Math.floor(remaining / 3600) % 24, Math.floor(remaining / 60) % 60, remaining % 60]
      .map((part) => String(part).padStart(2, '0')).join(':');
    timer.textContent = (days ? days + 'd ' : '') + clock;
  }
}

function challengeForPeriod(challenges, periodIndex) {
  if (!challenges.length) return [];
  const index = ((periodIndex % challenges.length) + challenges.length) % challenges.length;
  return [challenges[index]];
}

function effectiveChallenge(challenge, averageLevel) {
  if (challenge.metric !== 'careerXp') return challenge;
  const level = Number(averageLevel) || 100;
  const factor = Math.min(1.5, Math.max(0.75, level / 100));
  const goal = Math.max(1000, Math.round((challenge.goal * factor) / 1000) * 1000);
  return { ...challenge, goal };
}

function challengeCard(challenge, showPersonal) {
  const session = readSession();
  const personal = showPersonal && session && bankState.me?.steamId === session.steamId;
  const reward = '$' + formatNumber(challenge.reward);
  const claimed = personal && Array.isArray(bankState.me.claims) && bankState.me.claims.includes(challenge.id);
  const progress = personal ? challengeProgress(challenge) : null;
  const goal = progress ? progress.goal : challenge.goal;
  const title = challenge.metric === 'careerXp' ? 'Earn ' + formatNumber(goal) + ' career XP' : challenge.title;
  const detail = challenge.metric === 'careerXp'
    ? 'XP target is tuned to the current clan average level.'
    : (challenge.detail || '');
  let action = '<span class="claim-wait">Bank offline</span>';
  if (!showPersonal || !session) {
    action = '';
  } else if (bankState.api && claimed) {
    action = '<span class="claim-done">Claimed</span>';
  } else if (bankState.api && progress && progress.ready) {
    action = '<button type="button" class="claim" data-claim="' + esc(challenge.id) + '">Claim ' + esc(reward) + '</button>';
  } else if (bankState.api) {
    action = '<button type="button" class="claim" data-claim="' + esc(challenge.id) + '">Check stats</button>';
  }
  const meter = progress
    ? '<progress max="' + esc(progress.goal) + '" value="' + esc(progress.delta) + '" aria-label="' + esc(title) + '"></progress><p class="challenge-progress">' + (progress.fresh
      ? 'Tracking from this sync.'
      : esc(formatNumber(progress.delta)) + ' / ' + esc(formatNumber(progress.goal))) + '</p>'
    : '';
  return '<article class="dollar-challenge"><div style="width:100%;"><h4>' + esc(title) + '</h4><p>' + esc(detail) + '</p>'
    + meter + '</div><div class="dollar-reward"><strong>' + esc(reward) + '</strong>' + action + '</div></article>';
}

function renderBank() {
  renderIntel();
  if (!bankRoot) return;
  const session = readSession();
  const isMember = page === 'member';
  if (isMember && !snapshot?.players.some((player) => player.steamId === memberId)) {
    bankRoot.hidden = true;
    return;
  }
  const visitor = isMember && session && session.steamId !== memberId;
  const accountId = isMember ? memberId : session?.steamId;
  const balance = bankState.balances.find((row) => row.steamId === accountId);
  const dollars = accountId && bankState.me?.steamId === accountId
    ? bankState.me.dollars : balance?.dollars;
  const period = challengePeriodIndexes();
  const averageLevel = clanData && clanData.averageLevel ? clanData.averageLevel : 100;
  const dailies = challengeForPeriod(bankState.challenges.filter((item) => item.cadence === 'daily'), period.dayIndex)
    .map((item) => effectiveChallenge(item, averageLevel));
  const weeklies = challengeForPeriod(bankState.challenges.filter((item) => item.cadence === 'weekly'), period.weekIndex)
    .map((item) => effectiveChallenge(item, averageLevel));
  if (!dailies.length && !weeklies.length && !bankState.error) {
    bankRoot.hidden = true;
    return;
  }
  const wallet = accountId
    ? '<div class="member-balance"><span>' + (visitor || !session ? 'Member balance' : 'Your balance')
      + '</span><strong>' + (dollars == null && bankState.error ? '—' : '$' + formatNumber(dollars || 0)) + '</strong></div>'
    : '';
  const intro = isMember ? '' : '<p>I made up $MONK so we could flex on each other. Finish challenges, watch the number go up, get a little dopamine. Every successful manual stats update earns $50. Spend it on frames, name colours, fonts and animations.</p>';
  const link = visitor
    ? '<a href="member.html?steam=' + encodeURIComponent(session.steamId) + '#bank">View my challenges →</a>'
    : (!session ? '<a href="auth/start.html">Sign in with Steam to earn $MONK →</a>' : '');
  const challenges = (items, label, reset, deadline) => items.map((item) =>
    '<div class="bank-column"><div class="bank-time"><div><h3>' + label + '</h3><span>' + reset + '</span></div>'
    + '<strong role="timer" aria-label="Time until ' + label.toLowerCase() + ' reset" data-reset="' + deadline + '"></strong></div>'
    + challengeCard(item, !visitor) + '</div>').join('');
  bankRoot.hidden = false;
  bankRoot.innerHTML = '<div class="bank-head"><div><h2>$MONK</h2>' + intro + link + '</div>' + wallet + '</div>'
    + (bankState.error ? '<p class="bank-error">' + esc(bankState.error) + '</p>' : '')
    + '<div class="bank-columns">'
    + challenges(dailies, 'Daily challenge', 'Resets at 6 PM Regina time', period.dailyReset)
    + challenges(weeklies, 'Weekly challenge', 'Resets Monday at 6 PM Regina time', period.weeklyReset)
    + '</div>';
  if (!visitor) bankRoot.insertAdjacentHTML('beforeend', renderShop(session));
  updateChallengeTimers();
  if (isMember) return;
  const boardRows = dollarRows().map((row, index) => {
    return '<li><a href="member.html?steam=' + encodeURIComponent(row.steamId) + '">' + rankBadge(index + 1, 'Dollar board rank ' + (index + 1))
      + '<span class="member-list-avatar" aria-hidden="true">' + memberAvatar(row.steamId, row.name) + '</span><strong>'
      + styledName(row.steamId, row.name) + '</strong><em>$' + formatNumber(row.dollars) + '</em></a></li>';
  }).join('');
  bankRoot.insertAdjacentHTML('beforeend', '<div class="bank-column dollar-heading"><h3>Dollar board</h3>'
    + (boardRows ? '<ol class="dollar-board">' + boardRows + '</ol>' : '<p>No balances yet.</p>')
    + '</div>');
}

async function claimChallenge(id, button) {
  const session = readSession();
  if (!session || !bankState.api) return;
  button.disabled = true;
  try {
    const response = await fetch(bankEndpoint('/claims'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + session.token,
      },
      body: JSON.stringify({ challengeId: id }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) sessionStorage.removeItem(SESSION_KEY);
    if (data && (Array.isArray(data.claims) || Array.isArray(data.progress))) {
      bankState.me = {
        ...bankState.me,
        owned: bankState.me?.owned || [],
        steamId: session.steamId,
        dollars: Number(data.dollars) || 0,
        claims: Array.isArray(data.claims) ? data.claims : (bankState.me && bankState.me.claims) || [],
        progress: Array.isArray(data.progress) ? data.progress : (bankState.me && bankState.me.progress) || [],
      };
      const existing = bankState.balances.find((row) => row.steamId === session.steamId);
      if (existing) existing.dollars = bankState.me.dollars;
      else bankState.balances.push({ steamId: session.steamId, dollars: bankState.me.dollars });
    }
    bankState.error = response.ok || response.status === 409 || response.status === 422
      ? ''
      : (data.error || 'Could not claim that.');
  } catch {
    bankState.error = 'Could not reach the dollar bank.';
  }
  renderBank();
  renderAccount();
}

const intelRoot = document.querySelector('#intel');
let dispatches;
let seenAt = '';
const seenKey = 'smonk-intel-' + (page === 'member' ? memberId : 'home');
try { seenAt = localStorage.getItem(seenKey) || ''; } catch {}

function intelName(id) {
  return snapshot?.players.find(p => p.steamId === id)?.name ||
    clanData?.memberProfiles?.find(p => p.steamId === id)?.name || 'Clan member';
}

function intelTime(at) {
  const seconds = Math.max(0, (Date.now() - Date.parse(at)) / 1000);
  for (const [unit, duration] of [['day',86400], ['hour',3600], ['minute',60]]) {
    if (seconds >= duration) return new Intl.RelativeTimeFormat('en').format(-Math.floor(seconds / duration), unit);
  }
  return 'Just now';
}

function renderIntel() {
  if (!intelRoot || !dispatches) return;
  const personal = page === 'member';
  const rows = dispatches.filter(s => !personal || s.id === memberId || s.other === memberId);
  intelRoot.hidden = personal && !rows.length;
  if (intelRoot.hidden) return;
  if (!intelRoot.children.length) {
    intelRoot.innerHTML = '<header><h2>' + (personal ? 'Service History' : 'SMONK Intelligence') +
      '</h2><button type="button" aria-expanded="false">View all ' + (personal ? 'history' : 'intelligence') +
      '</button></header><input hidden type="search" aria-label="Search dispatches" placeholder="Search dispatches…"><div class="dispatches"></div>';
    const button = intelRoot.querySelector('button');
    const search = intelRoot.querySelector('input');
    const label = button.textContent;
    button.onclick = () => {
      search.hidden = !search.hidden;
      button.setAttribute('aria-expanded', String(!search.hidden));
      button.textContent = search.hidden ? label : 'Close archive';
      search.value = '';
      if (!search.hidden) search.focus();
      renderIntel();
    };
    search.oninput = renderIntel;
  }
  const input = intelRoot.querySelector('input');
  const query = input.value.trim().toLowerCase();
  const matches = input.hidden ? rows.slice(0, 5) : rows.filter(s =>
    [s.type, s.title, s.detail, s.at.slice(0,10), intelName(s.id), s.other && intelName(s.other)].join(' ').toLowerCase().includes(query));
  const link = id => '<a href="member.html?steam=' + encodeURIComponent(id) + '">' + styledName(id, intelName(id)) + '</a>';
  intelRoot.querySelector('.dispatches').innerHTML = matches.map(s => {
    const face = s.id ? memberAvatar(s.id, intelName(s.id)) : '<img src="favicon.svg" width="32" alt="">';
    const fresh = seenAt && s.at > seenAt ? '<b>New</b>' : '';
    return '<article data-type="' + esc(s.type) + '"><span class="member-list-avatar">' + face +
      '</span><div><small>' + esc(s.type) + fresh + '</small><strong>' + esc(s.title) +
      '</strong><p>' + (s.id ? link(s.id) + ' · ' : '') + esc(s.detail) + (s.other ? link(s.other) + '.' : '') +
      '</p></div><time datetime="' + esc(s.at) + '" title="' + esc(new Date(s.at).toLocaleString()) + '">' +
      esc(intelTime(s.at)) + '</time></article>';
  }).join('') || '<p>' + (query ? 'No matching dispatches.' : 'Awaiting the first field report.') + '</p>';
  if (rows.length) {
    try { localStorage.setItem(seenKey, rows[0].at); } catch {}
  }
}

async function loadIntel() {
  if (!intelRoot || !bankState.api) return;
  try {
    const response = await fetch(bankEndpoint('/intelligence'), { cache: 'no-store' });
    if (!response.ok) return;
    dispatches = await response.json();
    renderIntel();
  } catch { /* Keep the last successful bulletin during outages. */ }
}

async function loadBank() {
  if (!bankRoot) return;
  try {
    const [configResponse, challengeResponse] = await Promise.all([
      fetch('bank.json', { cache: 'no-store' }),
      fetch('challenges.json', { cache: 'no-store' }),
    ]);
    const config = configResponse.ok ? await configResponse.json() : {};
    const catalog = challengeResponse.ok ? await challengeResponse.json() : {};
    const api = config && typeof config.api === 'string' ? config.api.trim().replace(/\/$/, '') : '';
    bankState.api = api.startsWith('https://') ? api : '';
    const metrics = new Set(['careerXp', 'wardogLevel', 'unlocks', 'assault', 'medic', 'recon', 'support', 'driver', 'pilot', 'assaultXp', 'medicXp', 'reconXp', 'supportXp', 'driverXp', 'pilotXp']);
    bankState.challenges = Array.isArray(catalog.challenges) ? catalog.challenges.filter((item) => {
      return item && (item.cadence === 'daily' || item.cadence === 'weekly')
        && Number.isInteger(item.reward) && item.reward > 0
        && metrics.has(item.metric) && Number.isInteger(item.goal) && item.goal > 0;
    }) : [];
    if (bankState.api) {
      loadWeekly();
      loadIntel();
      const balancesResponse = await fetch(bankEndpoint('/balances'), { cache: 'no-store' });
      if (balancesResponse.ok) {
        const body = await balancesResponse.json();
        bankState.balances = Array.isArray(body.balances) ? body.balances : [];
        bankState.shop = body.shop || [];
        bankState.styles = {};
        for (const { steamId, slot, id } of body.equipment || []) {
          bankState.styles[steamId] ??= {};
          bankState.styles[steamId][slot] = id;
        }
      }
      const session = readSession();
      if (session) {
        const meResponse = await fetch(bankEndpoint('/me'), {
          cache: 'no-store',
          headers: { authorization: 'Bearer ' + session.token },
        });
        if (meResponse.ok) bankState.me = await meResponse.json();
        else if (meResponse.status === 401) sessionStorage.removeItem(SESSION_KEY);
      }
    }
  } catch {
    bankState.error = 'Could not load $MONK.';
  }
  bankState.checkingBonus = false;
  if (snapshot) render();
  else renderBank();
  renderAccount();
}

if (bankRoot) {
  bankRoot.addEventListener('change', event => {
    if (event.target.matches('.shop [data-filter]')) updateShop(event.target);
  });
  bankRoot.addEventListener('toggle', event => {
    if (event.target.matches('.shop')) bankState.shopOpen = event.target.open;
  }, true);
  bankRoot.addEventListener('click', (event) => {
    const control = event.target.closest('.shop button:is([data-slot],[data-try],[data-reset-look],[data-clear-shop],[data-turn])');
    if (control) return updateShop(control);
    const shopButton = event.target.closest('[data-shop]');
    if (shopButton) return useShop(shopButton);
    const button = event.target.closest('[data-claim]');
    if (!button) return;
    claimChallenge(button.getAttribute('data-claim'), button);
  });
}

function showUpdateBonus() {
  const session = readSession();
  if (!session || sessionStorage.getItem('smonk-bonus') !== session.steamId) return;
  sessionStorage.removeItem('smonk-bonus');
  const notice = document.createElement('p');
  notice.className = 'update-bonus';
  notice.setAttribute('role', 'status');
  notice.textContent = 'Stats updated! 50 $MONK added to your balance.';
  document.querySelector('header')?.after(notice);
}

renderAccount();
showUpdateBonus();
loadClan();
loadBank();
loadSnapshot();
setInterval(loadClan, POLL_MS);
setInterval(loadWeekly, POLL_MS);
setInterval(loadSnapshot, POLL_MS);
setInterval(loadIntel, POLL_MS);

function scheduleChallengeReset() {
  // Refresh progress as well as the cards, including after a background tab wakes.
  const dayMs = 86400000;
  setTimeout(() => {
    if (page === 'home' && clanData) renderClan(clanData);
    bankState.me = null;
    bankState.checkingBonus = true;
    renderSyncPanel(readSession());
    bankState.error = '';
    renderBank();
    loadBank();
    scheduleChallengeReset();
  }, dayMs - (Date.now() % dayMs));
}

if (bankRoot) {
  scheduleChallengeReset();
  setInterval(updateChallengeTimers, 1000);
}
