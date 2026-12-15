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

const openPanels = new Set();
const page = document.body.dataset.page || 'home';
const memberId = new URLSearchParams(window.location.search).get('steam') || '';
let snapshot = null;
let lastFetchedAt = null;
let loading = false;
let carouselScroll = 0;

const board = document.querySelector('#board');
const statusEl = document.querySelector('#status');
const freshnessEl = document.querySelector('#freshness');
const form = document.querySelector('#add-form');
const formError = document.querySelector('#form-error');
const addButton = document.querySelector('#add-button');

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

function prettyKey(value) {
  return String(value).replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
}

function clanLink(clan) {
  if (!clan) return '';
  if (typeof clan === 'string') return esc(clan);
  const label = [clan.tag ? '[' + clan.tag + ']' : '', clan.name || clan.slug || ''].filter(Boolean).join(' ');
  if (!label) return '';
  const href = safeUrl(clan.url);
  return href ? '<a href="' + esc(href) + '">' + esc(label) + '</a>' : esc(label);
}

function frameLabel(frame) {
  if (!frame) return '';
  if (typeof frame === 'string') return prettyKey(frame);
  return frame.name || prettyKey(frame.key || '');
}

function frameName(player) {
  const frame = player.avatarFrame;
  if (!frame) return '';
  if (typeof frame !== 'string') return frameLabel(frame);
  const earned = player.frames && Array.isArray(player.frames.earned) ? player.frames.earned : [];
  const match = earned.find((item) => item && item.key === frame);
  return match && match.name ? match.name : prettyKey(frame);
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
  if (player.error && !player.stats && key !== 'name') {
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

function sparkline(values) {
  if (!Array.isArray(values) || values.length < 2) return '';
  const width = 240;
  const height = 36;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - ((value - min) / span) * (height - 4) - 2;
    return x.toFixed(1) + ',' + y.toFixed(1);
  }).join(' ');
  return '<svg class="spark" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Players online over the last 24 hours"><polyline points="' + points + '"></polyline></svg>';
}

function renderStatus(status) {
  if (!status) {
    statusEl.innerHTML = '<p class="status-detail">Game status unavailable.</p>';
    return;
  }
  const health = ['ok', 'degraded', 'down', 'unknown'].includes(status.overall) ? status.overall : 'unknown';
  const count = status.players == null ? '—' : formatNumber(status.players);
  const usual = status.usualPlayers == null ? '' : 'Usually about ' + formatNumber(status.usualPlayers) + ' this hour';
  const servers = status.officialServers == null ? '' : formatNumber(status.officialServers) + ' official servers';
  const page = safeUrl(status.page) || 'https://wardogstracker.gg/status';
  statusEl.innerHTML = ''
    + '<div class="status-row"><span class="status-label"><i class="dot ' + health + '"></i> Servers ' + esc(health) + '</span>'
    + '<a href="' + esc(page) + '">Status</a></div>'
    + '<div class="status-count">' + count + '</div>'
    + '<p class="status-meta">in game now' + (servers ? ' · ' + esc(servers) : '') + '</p>'
    + (usual ? '<p class="status-detail">' + esc(usual) + '</p>' : '')
    + '<p class="status-detail">Login ' + esc(status.login || 'unknown') + '</p>'
    + sparkline(status.playersHourly);
}

function avatar(player, large) {
  const url = safeUrl(player.avatarUrl);
  if (url) return '<img src="' + esc(url) + '" alt="">';
  const letter = esc((player.name || '?').slice(0, 1).toUpperCase());
  return '<span class="avatar-fallback" aria-hidden="true">' + letter + '</span>';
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
  const tag = clanTag(player);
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
    + '<span class="card-id">' + avatar(player) + '<span><span class="card-name">' + esc(player.name) + '</span>'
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
  return '<section class="carousel">'
    + '<div class="carousel-head"><h2>The clan</h2><div class="carousel-actions">'
    + '<button type="button" class="nav-button" data-scroll="prev" aria-label="Show previous members">Prev</button>'
    + '<button type="button" class="nav-button" data-scroll="next" aria-label="Show next members">Next</button>'
    + '</div></div>'
    + '<div class="scroller" tabindex="0" aria-label="SMNK members">'
    + ordered.map((player) => renderCard(player, topLevel)).join('')
    + '</div></section>';
}

function statTile(label, text, hidden) {
  return '<div class="stat"><span>' + esc(label) + '</span><strong class="' + (hidden ? 'hidden-val' : '') + '">' + esc(text) + '</strong></div>';
}

function renderFrames(player) {
  const frames = player.frames;
  if (!frames) return '';
  const earned = Array.isArray(frames.earned) ? frames.earned : [];
  const equippedKey = frames.equipped;
  const equipped = earned.find((frame) => frame && (frame.key === equippedKey || frame.name === equippedKey));
  const equippedText = equipped ? frameLabel(equipped) : frameLabel(equippedKey) || 'None equipped';
  const items = earned.map((frame) => {
    const flag = frame.permanent ? 'Permanent' : 'Seasonal';
    return '<li><strong>' + esc(frameLabel(frame)) + '</strong> · ' + esc(flag)
      + (frame.how ? '<small>' + esc(frame.how) + '</small>' : '') + '</li>';
  }).join('');
  return '<section class="frames"><h3>Frames</h3><p class="synced">Equipped · ' + esc(equippedText) + '</p>'
    + (items ? '<ul class="frame-list">' + items + '</ul>' : '') + '</section>';
}

function renderUnlocks(player) {
  if (player.error && !player.unlocks) return '';
  if (!player.unlocks) {
    return '<section class="unlocks"><h3>Unlocks</h3><p class="synced">Hidden by the player.</p></section>';
  }
  const summary = [
    player.unlocks.total != null ? formatNumber(player.unlocks.total) + ' total' : '',
    player.unlocks.matched != null ? formatNumber(player.unlocks.matched) + ' matched' : '',
    player.unlocks.unmatched != null ? formatNumber(player.unlocks.unmatched) + ' unmatched' : '',
  ].filter(Boolean).join(' · ');
  const value = player.unlockValue && player.unlockValue.cash != null
    ? formatNumber(player.unlockValue.cash) + ' cash across ' + formatNumber(player.unlockValue.itemsCounted || 0) + ' priced items'
    : 'Unlock value hidden';

  const grouped = new Map();
  for (const item of player.unlocks.items || []) {
    const group = item.group || 'unmatched';
    if (!grouped.has(group)) grouped.set(group, []);
    grouped.get(group).push(item);
  }
  const known = new Set(GROUPS.map(([key]) => key));
  const order = GROUPS.map(([key, label]) => [key, label]).concat(
    [...grouped.keys()].filter((key) => !known.has(key)).sort().map((key) => [key, key])
  );

  const sections = order.map(([key, label]) => {
    const items = grouped.get(key);
    if (!items || items.length === 0) return '';
    items.sort((a, b) => String(a.name || a.gameId).localeCompare(String(b.name || b.gameId)));
    const panelKey = player.steamId + ':' + key;
    const chips = items.map((item) => {
      const name = item.name || item.gameId || 'Unknown';
      const href = safeUrl(item.url);
      const level = item.level && item.level > 1 ? '<i>lvl ' + esc(item.level) + '</i>' : '';
      const title = esc(item.gameId || '');
      const inner = esc(name) + level;
      return href
        ? '<a class="chip" href="' + esc(href) + '" title="' + title + '">' + inner + '</a>'
        : '<span class="chip" title="' + title + '">' + inner + '</span>';
    }).join('');
    return '<details class="group" data-panel="' + esc(panelKey) + '"' + (openPanels.has(panelKey) ? ' open' : '') + '>'
      + '<summary>' + esc(label) + ' · ' + items.length + '</summary><div class="chips">' + chips + '</div></details>';
  }).join('');

  return '<section class="unlocks"><h3>Unlocks</h3><p class="synced">' + esc(summary) + '</p>'
    + '<p class="synced">' + esc(value) + '</p>' + sections + '</section>';
}

function renderDossier(player) {
  const profile = safeUrl(player.profileUrl);
  const twitch = safeUrl(player.twitch);
  const frame = frameName(player);
  const links = [
    profile ? '<a href="' + esc(profile) + '">Tracker profile</a>' : '',
    twitch ? '<a href="' + esc(twitch) + '">Twitch</a>' : '',
    clanLink(player.clan),
    frame ? 'Frame ' + esc(frame) : '',
  ].filter(Boolean).join(' · ');

  const shown = {
    level: cell(player, 'level'),
    xp: cell(player, 'xp'),
    cash: cell(player, 'cash'),
    gold: cell(player, 'gold'),
    unlocks: cell(player, 'unlocks'),
    value: cell(player, 'value'),
    achievements: cell(player, 'achievements'),
    rank: cell(player, 'rank'),
  };

  const tiles = [
    statTile('Wardog level', shown.level.text, shown.level.hidden),
    statTile('Career XP', shown.xp.text, shown.xp.hidden),
    statTile('Cash', shown.cash.text, shown.cash.hidden),
    statTile('Gold', shown.gold.text, shown.gold.hidden),
    statTile('Unlocks', shown.unlocks.text, shown.unlocks.hidden),
    statTile('Unlock value', shown.value.text, shown.value.hidden),
    statTile('Achievements', shown.achievements.text, shown.achievements.hidden),
    statTile('Leaderboard', shown.rank.text, shown.rank.hidden),
  ].join('');

  const roles = ROLES.map(([key, label]) => {
    const role = player.stats && player.stats.roles ? player.stats.roles[key] : null;
    const level = role && role.level != null ? formatNumber(role.level) : '—';
    const xp = role && role.xp != null ? formatNumber(role.xp) + ' XP' : '—';
    return '<div class="role"><span>' + label + '</span><strong>' + level + '</strong><em>' + xp + '</em></div>';
  }).join('');

  const synced = player.stats && player.stats.syncedAt
    ? 'Last synced to WARDOGS Tracker · ' + formatWhen(player.stats.syncedAt)
    : 'This player has not synced stats yet.';
  const problem = player.error
    ? '<p class="notice">' + esc(player.error) + '</p>'
    : (player.unlockError ? '<p class="notice">' + esc(player.unlockError) + '</p>' : '');

  return '<article class="dossier" id="player-' + esc(player.steamId) + '">'
    + '<div class="dossier-head"><div class="identity">' + avatar(player, true)
    + '<div><h2><a href="' + esc(profile || '#player-' + player.steamId) + '">' + esc(player.name) + '</a></h2>'
    + '<p class="meta-links">' + (player.note && player.note !== player.name ? esc(player.note) + ' · ' : '') + links + '</p>'
    + '</div></div>'
    + '<button type="button" class="remove" data-remove="' + esc(player.steamId) + '">Remove</button></div>'
    + problem
    + '<div class="stat-grid">' + tiles + '</div>'
    + '<div class="role-grid">' + roles + '</div>'
    + '<p class="synced">' + esc(synced) + '</p>'
    + renderFrames(player)
    + renderUnlocks(player)
    + '</article>';
}

function render() {
  renderStatus(snapshot && snapshot.status);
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
  if (page === 'member') {
    renderMember(players);
    return;
  }

  if (players.length === 0) {
    board.innerHTML = '<section class="empty"><h2>SMNK is clear</h2>'
      + '<p>Add a SteamID64. They need to have signed in on WARDOGS Tracker at least once. Private profiles are never returned.</p></section>';
    return;
  }

  board.innerHTML = renderCarousel(players);
  const scroller = board.querySelector('.scroller');
  if (scroller) {
    scroller.scrollLeft = carouselScroll;
    bindCarousel(scroller);
  }
}

function renderMember(players) {
  const player = players.find((item) => item.steamId === memberId);
  const title = document.querySelector('#member-title');
  if (!player) {
    if (title) title.textContent = 'Not on the roster';
    document.title = 'Not on the roster · SMNK';
    board.innerHTML = '<section class="empty"><h2>Not on the SMNK roster</h2>'
      + '<p>That SteamID is not on this board. <a href="./">Back to the clan</a>.</p></section>';
    return;
  }
  const syncLink = document.querySelector('.sync-button');
  if (syncLink) syncLink.href = 'auth/start.html?steam=' + encodeURIComponent(player.steamId);
  if (title) title.textContent = player.name;
  document.title = player.name + ' · SMNK';
  board.innerHTML = renderDossier(player);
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

function normalizeSteamId(raw) {
  const match = String(raw).match(/(7656119\d{10})/);
  if (!match) throw new Error('Enter a SteamID64 (17 digits) or a WARDOGS / Steam profile URL.');
  return match[1];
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
    avatarFrame: null,
    profileUrl: 'https://wardogstracker.gg/profile/' + entry.steamId,
    twitch: null,
    clan: null,
    error: null,
    stats: null,
    achievements: null,
    leaderboardRank: null,
    leaderboardPlayers: null,
    unlocks: null,
    unlockValue: null,
    frames: null,
  };
}

function applyPlayer(base, player) {
  base.name = player.name || base.name;
  base.avatarUrl = player.avatarUrl || null;
  base.avatarFrame = player.avatarFrame || null;
  base.profileUrl = player.profileUrl || base.profileUrl;
  base.twitch = player.twitch || null;
  base.clan = player.clan || null;
  base.achievements = player.achievements ?? null;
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
        level: entry && entry.level != null ? entry.level : null,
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
  base.frames = payload && payload.frames ? payload.frames : null;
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

function collectStatus(data) {
  if (!data) return null;
  const servers = data.servers || {};
  const login = data.login || {};
  return {
    overall: data.overall || 'unknown',
    summary: servers.summary || '',
    detail: servers.detail || '',
    players: servers.players ?? null,
    usualPlayers: servers.usualPlayers ?? null,
    officialServers: servers.officialServers ?? null,
    login: login.health || 'unknown',
    loginSummary: login.summary || '',
    playersHourly: Array.isArray(data.playersHourly) ? data.playersHourly : [],
    checkedAt: servers.checkedAt || null,
    page: data.page || 'https://wardogstracker.gg/status',
  };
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
    roster.push({ steamId: String(entry.steamId), note: entry.note || '' });
  }
  return roster;
}

async function loadSnapshot() {
  if (loading) return;
  loading = true;
  try {
    const roster = await loadRoster();
    const [statusResponse, players] = await Promise.all([
      apiGet('/status'),
      mapPool(roster, 4, collectPlayer),
    ]);
    const fetchedAt = new Date().toISOString();
    snapshot = {
      fetchedAt,
      nextRefreshAt: new Date(Date.now() + POLL_MS).toISOString(),
      source: 'WARDOGS Tracker',
      sourceUrl: 'https://wardogstracker.gg',
      status: statusResponse.ok ? collectStatus(statusResponse.data) : null,
      players,
    };
    lastFetchedAt = fetchedAt;
    render();
  } catch (error) {
    if (!snapshot) {
      freshnessEl.textContent = error.message || 'Could not load the squad snapshot.';
    }
  } finally {
    loading = false;
  }
}

function showFormError(message) {
  if (!formError) return;
  formError.textContent = message;
  formError.hidden = false;
}

function bindCarousel(scroller) {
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
    carouselScroll = scroller.scrollLeft;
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
    carouselScroll = scroller.scrollLeft;
  }, { passive: true });
}

if (form) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    formError.hidden = true;
    addButton.disabled = true;
    addButton.textContent = 'Adding';
    try {
      const steamId = normalizeSteamId(document.querySelector('#steam-id').value);
      const note = document.querySelector('#note').value.trim().slice(0, 40);
      const hidden = readStored(HIDDEN_KEY).filter((id) => id !== steamId);
      writeStored(HIDDEN_KEY, hidden);
      const extras = readStored(EXTRA_KEY).filter((entry) => entry && entry.steamId !== steamId);
      extras.push({ steamId, note });
      writeStored(EXTRA_KEY, extras);
      const player = await collectPlayer({ steamId, note });
      if (!snapshot) snapshot = { players: [], fetchedAt: new Date().toISOString(), nextRefreshAt: new Date(Date.now() + POLL_MS).toISOString(), status: null };
      snapshot.players = (snapshot.players || []).filter((item) => item.steamId !== steamId).concat(player);
      snapshot.fetchedAt = new Date().toISOString();
      form.reset();
      render();
    } catch (error) {
      showFormError(error.message || 'Could not add that player.');
    } finally {
      addButton.disabled = false;
      addButton.textContent = 'Add';
    }
  });
}

board.addEventListener('click', async (event) => {
  const scrollButton = event.target.closest('[data-scroll]');
  if (scrollButton) {
    const scroller = board.querySelector('.scroller');
    const card = scroller && scroller.querySelector('.member-card');
    if (!scroller || !card) return;
    const distance = card.getBoundingClientRect().width + 14;
    scroller.scrollBy({
      left: scrollButton.dataset.scroll === 'next' ? distance : -distance,
      behavior: 'smooth',
    });
    return;
  }

  const removeButton = event.target.closest('[data-remove]');
  if (!removeButton) return;
  if (!removeButton.classList.contains('confirm')) {
    board.querySelectorAll('.remove.confirm').forEach((button) => {
      button.classList.remove('confirm');
      button.textContent = 'Remove';
    });
    removeButton.classList.add('confirm');
    removeButton.textContent = 'Confirm';
    return;
  }

  removeButton.disabled = true;
  try {
    const steamId = removeButton.dataset.remove;
    const hidden = readStored(HIDDEN_KEY);
    if (!hidden.includes(steamId)) hidden.push(steamId);
    writeStored(HIDDEN_KEY, hidden);
    writeStored(EXTRA_KEY, readStored(EXTRA_KEY).filter((entry) => !entry || entry.steamId !== steamId));
    if (snapshot) snapshot.players = (snapshot.players || []).filter((item) => item.steamId !== steamId);
    if (page === 'member') {
      window.location.href = './';
      return;
    }
    render();
  } catch (error) {
    showFormError(error.message || 'Could not remove that player.');
    removeButton.disabled = false;
  }
});

board.addEventListener('toggle', (event) => {
  const panel = event.target;
  if (!panel.dataset || !panel.dataset.panel) return;
  if (panel.open) openPanels.add(panel.dataset.panel);
  else openPanels.delete(panel.dataset.panel);
}, true);

function renderClan(clan) {
  const root = document.querySelector('#clan');
  if (!root || !clan || !clan.name) return;
  const tiles = [
    ['Clan level', String(clan.level)],
    ['Rank', '#' + formatNumber(clan.rank) + ' / ' + formatNumber(clan.clans)],
    ['Members', formatNumber(clan.members)],
    ['Average level', String(clan.averageLevel)],
    ['Highest level', formatNumber(clan.highestLevel)],
    ['Career XP', formatNumber(clan.careerXp)],
    ['This week', '+' + clan.weekXp],
    ['To level ' + clan.nextLevel, clan.xpToNext + ' XP'],
  ].map(([label, value]) => {
    return '<div class="clan-stat"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>';
  }).join('');
  const since = clan.since || '';
  root.hidden = false;
  root.innerHTML = ''
    + '<div class="clan-head"><div><p class="clan-kicker">[' + esc(clan.tag) + ']</p>'
    + '<h2><a href="' + esc(safeUrl(clan.url)) + '">' + esc(clan.name) + '</a></h2>'
    + '<p class="clan-about">' + esc(clan.about || '') + '</p></div>'
    + '<p class="clan-meta">' + esc(clan.region || '') + (clan.language ? ' · ' + esc(clan.language) : '')
    + (since ? ' · since ' + esc(since) : '') + '</p></div>'
    + '<div class="clan-stats">' + tiles + '</div>'
    + '<div class="clan-challenge"><p><strong>' + esc(clan.challenge || 'Weekly challenge') + '</strong> · '
    + esc(String(clan.challengeDone)) + ' / ' + esc(String(clan.challengeGoal))
    + ' · +' + esc(clan.challengeReward) + ' clan XP</p>'
    + '<p>' + esc(clan.recruitingNote || clan.recruiting || '') + '</p></div>';
}

async function loadClan() {
  const root = document.querySelector('#clan');
  if (!root) return;
  try {
    const response = await fetch('clan.json', { cache: 'no-store' });
    if (!response.ok) return;
    renderClan(await response.json());
  } catch {
    root.hidden = true;
  }
}

loadClan();
loadSnapshot();
setInterval(loadSnapshot, POLL_MS);
