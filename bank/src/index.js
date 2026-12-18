import { publish, intelligence } from './intelligence.js';
import { captureDay, historyPage } from './history.js';
import { AWARD_CRON, payWeeklyLeaders } from './weekly-awards.js';
import { inventory, rewardUpdate, updateBonusAvailable, shopAction, shopItems } from './shop.js';
import { challengeForPeriod, periodKeys } from './period.js';
import { knownMetric, measureChallenge, scaleCareerXpGoal, snapshotStats } from './stats.js';
import { fetchWeeklyCash, fetchWeeklyXp } from './weekly-live.js';

const TRACKER_TOKEN = 'https://wardogstracker.gg/api/v1/connect/token';
const PAGES = 'https://smonk.valhallamc.ca';
const SESSION_SECONDS = 14 * 24 * 60 * 60;

let catalogCache = { at: 0, challenges: null, roster: null, averageLevel: 100 };

function allowedOrigin(origin) {
  if (origin === 'https://chasemilligan.github.io') return origin;
  if (origin === 'https://smonk.valhallamc.ca' || origin === 'http://smonk.valhallamc.ca') return origin;
  if (origin === 'http://localhost' || origin === 'http://127.0.0.1') return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return origin;
  return '';
}

function json(body, status, origin) {
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  };
  if (origin) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-headers'] = 'authorization, content-type';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers.vary = 'Origin';
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(signature));
}

async function signSession(env, payload) {
  const body = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  return body + '.' + await hmac(env.SESSION_SECRET, body);
}

async function readSession(env, request) {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const parts = token.split('.');
  if (parts.length !== 2 || !env.SESSION_SECRET) return null;
  const expected = await hmac(env.SESSION_SECRET, parts[0]);
  if (expected.length !== parts[1].length) return null;
  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= expected.charCodeAt(index) ^ parts[1].charCodeAt(index);
  }
  if (mismatch !== 0) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!/^7656119\d{10}$/.test(payload.steamId || '')) return null;
    return payload;
  } catch {
    return null;
  }
}

async function loadCatalog(env) {
  if (catalogCache.challenges && Date.now() - catalogCache.at < 60_000) return catalogCache;
  const challengesUrl = env.CHALLENGES_URL || PAGES + '/challenges.json';
  const rosterUrl = env.ROSTER_URL || PAGES + '/players.json';
  const clanUrl = env.CLAN_URL || PAGES + '/clan.json';
  const [challengesResponse, rosterResponse, clanResponse] = await Promise.all([
    fetch(challengesUrl, { cf: { cacheTtl: 60 } }),
    fetch(rosterUrl, { cf: { cacheTtl: 60 } }),
    fetch(clanUrl, { cf: { cacheTtl: 60 } }).catch(() => null),
  ]);
  if (!challengesResponse.ok || !rosterResponse.ok) {
    throw new Error('Could not read the challenge list.');
  }
  const challengesBody = await challengesResponse.json();
  const rosterBody = await rosterResponse.json();
  const clanBody = clanResponse && clanResponse.ok ? await clanResponse.json().catch(() => ({})) : {};
  const averageLevel = Number(clanBody.averageLevel);
  const challenges = Array.isArray(challengesBody.challenges) ? challengesBody.challenges : [];
  const roster = new Set(
    (Array.isArray(rosterBody.players) ? rosterBody.players : [])
      .map((entry) => entry && entry.steamId)
      .filter((steamId) => /^7656119\d{10}$/.test(steamId || ''))
  );
  catalogCache = {
    at: Date.now(),
    challenges,
    roster,
    players: rosterBody.players,
    averageLevel: Number.isFinite(averageLevel) && averageLevel > 0 ? averageLevel : 100,
  };
  return catalogCache;
}

export function activeChallengeById(catalog, keys, id) {
  const active = activeChallenges(catalog.challenges.filter(openChallenge), keys, catalog.averageLevel);
  return active.find((entry) => entry && entry.id === id) || null;
}

function activeChallenges(challenges, keys = periodKeys(), averageLevel = 100) {
  return ['daily', 'weekly']
    .map((cadence) => challengeForPeriod(challenges, cadence, keys))
    .filter(Boolean)
    .map((challenge) => effectiveChallenge(challenge, averageLevel));
}

function effectiveChallenge(challenge, averageLevel) {
  if (challenge.metric !== 'careerXp') return challenge;
  return { ...challenge, goal: scaleCareerXpGoal(challenge.goal, averageLevel) };
}

function validReward(value) {
  return Number.isInteger(value) && value > 0 && value <= 100000;
}

function openChallenge(challenge) {
  return challenge
    && (challenge.cadence === 'daily' || challenge.cadence === 'weekly')
    && validReward(challenge.reward)
    && knownMetric(challenge.metric)
    && Number.isInteger(challenge.goal)
    && challenge.goal > 0;
}

async function fetchTrackerStats(steamId, optional = false) {
  const response = await fetch('https://wardogstracker.gg/api/v1/players/' + steamId, {
    headers: {
      accept: 'application/json',
      'user-agent': 'smonk-bank/1.0 (+https://smonk.valhallamc.ca/)',
    },
  });
  if (optional && response.status === 404) return null;
  if (!response.ok) throw new Error('Could not read WARDOGS stats.');
  const body = await response.json();
  const player = body.player || body;
  if (optional && !player?.stats) return null;
  if (!player || !player.stats) throw new Error('WARDOGS Tracker did not return stats.');
  return player.stats;
}

async function baselineFor(env, steamId, periodKey, live) {
  const existing = await env.DB.prepare(
    'SELECT stats_json FROM baselines WHERE steam_id = ? AND period_key = ?'
  ).bind(steamId, periodKey).first();
  if (existing && existing.stats_json) {
    const stats = JSON.parse(existing.stats_json);
    if (!stats.roleXp) {
      stats.roleXp = live.roleXp;
      await env.DB.prepare(
        'UPDATE baselines SET stats_json = ?, captured_at = ? WHERE steam_id = ? AND period_key = ?'
      ).bind(JSON.stringify(stats), new Date().toISOString(), steamId, periodKey).run();
    }
    return { stats, fresh: false };
  }
  try {
    await env.DB.prepare(
      'INSERT INTO baselines (steam_id, period_key, stats_json, captured_at) VALUES (?, ?, ?, ?)'
    ).bind(steamId, periodKey, JSON.stringify(live), new Date().toISOString()).run();
    return { stats: live, fresh: true };
  } catch (error) {
    if (!/UNIQUE|constraint/i.test(String(error && error.message || error))) throw error;
    const raced = await env.DB.prepare(
      'SELECT stats_json FROM baselines WHERE steam_id = ? AND period_key = ?'
    ).bind(steamId, periodKey).first();
    return { stats: JSON.parse(raced.stats_json), fresh: false };
  }
}

async function progressFor(env, steamId, challenges, averageLevel, keys) {
  const live = snapshotStats(await fetchTrackerStats(steamId));
  const daily = await baselineFor(env, steamId, keys.daily, live);
  const weekly = await baselineFor(env, steamId, keys.weekly, live);
  return activeChallenges(challenges.filter(openChallenge), keys, averageLevel).map((challenge) => {
    const baseline = challenge.cadence === 'weekly' ? weekly : daily;
    const measured = measureChallenge(challenge, baseline.stats, live);
    return { ...measured, fresh: baseline.fresh };
  });
}

async function seedBaselines(env) {
  const catalog = await loadCatalog(env);
  const failures = [];
  const readings = {};
  for (const steamId of catalog.roster) {
    try {
      const stats = await fetchTrackerStats(steamId, true);
      if (!stats) { readings[steamId] = null; continue; }
      readings[steamId] = stats;
      const capturedAt = new Date();
      const keys = periodKeys(capturedAt);
      const live = snapshotStats(stats);
      const results = await Promise.allSettled([
        baselineFor(env, steamId, keys.daily, live),
        baselineFor(env, steamId, keys.weekly, live),
        captureDay(env.DB, steamId, stats, capturedAt),
      ]);
      for (const result of results) {
        if (result.status === 'rejected') failures.push(result.reason);
      }
    } catch (error) {
      failures.push(error);
    }
  }
  await publish(env.DB, catalog.players.filter(p => catalog.roster.has(p.steamId) && readings[p.steamId] !== null), readings);
  if (failures.length) throw new AggregateError(failures, 'Some scheduled stats could not be recorded.');
}

async function getHistory(request, env, origin, params) {
  const session = await readSession(env, request);
  if (!session) return json({ error: 'Sign in to view your history.' }, 401, origin);
  const limit = Number(params.get('limit') ?? 30);
  const before = params.get('before') ?? '9999-12-31';
  if (!Number.isInteger(limit) || limit < 1 || limit > 365 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(before) || !Number.isFinite(Date.parse(before)) ||
      new Date(before).toISOString().slice(0, 10) !== before) {
    return json({ error: 'Use a limit of 1–365 and a valid YYYY-MM-DD date.' }, 400, origin);
  }
  if (!(await loadCatalog(env)).roster.has(session.steamId)) {
    return json({ error: 'That Steam account is not on the SMNK roster.' }, 403, origin);
  }
  return json(await historyPage(env.DB, session.steamId, before, limit), 200, origin);
}

async function dollarsFor(env, steamId) {
  const row = await env.DB.prepare(
    'SELECT COALESCE(SUM(amount), 0) AS dollars FROM claims WHERE steam_id = ?'
  ).bind(steamId).first();
  return Number(row && row.dollars) || 0;
}

async function currentClaims(env, steamId, keys) {
  const result = await env.DB.prepare(
    'SELECT challenge_id FROM claims WHERE steam_id = ? AND period_key IN (?, ?)'
  ).bind(steamId, keys.daily, keys.weekly).all();
  return (result.results || []).map((row) => row.challenge_id);
}

async function exchangeCode(env, code, redirectUri) {
  const response = await fetch(TRACKER_TOKEN, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: 'Bearer ' + env.TRACKER_KEY,
      'user-agent': 'smonk-bank/1.0 (+https://smonk.valhallamc.ca/)',
    },
    body: JSON.stringify({ code, redirect_uri: redirectUri }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const codeName = data && (data.errorCode || data.error);
    const message = codeName === 'invalid_grant'
      ? 'That sign-in expired. Close WARDOGS and try again.'
      : 'WARDOGS Tracker could not finish the sign-in.';
    return { ok: false, status: response.status || 502, error: message };
  }
  const player = data.player && typeof data.player === 'object' ? data.player : {};
  const steamId = String(player.steamId || data.steamId || '');
  if (!/^7656119\d{10}$/.test(steamId)) {
    return { ok: false, status: 502, error: 'WARDOGS Tracker did not return a player.' };
  }
  const name = String(player.name || '').replace(/[\u0000-\u001f]/g, '').slice(0, 40);
  const synced = data.synced === true && !data.syncError;
  return { ok: true, steamId, name, synced, syncedAt: synced ? player.stats?.syncedAt : null };
}

async function postSession(request, env, origin) {
  if (!env.TRACKER_KEY || !env.SESSION_SECRET) {
    return json({ error: 'The dollar bank is not configured yet.' }, 503, origin);
  }
  const body = await request.json().catch(() => null);
  const code = body && typeof body.code === 'string' ? body.code.trim() : '';
  const redirectUri = body && typeof body.redirectUri === 'string' ? body.redirectUri.trim() : '';
  const redirectOk = redirectUri === 'https://chasemilligan.github.io/smonk/auth/callback.html'
    || redirectUri === 'https://smonk.valhallamc.ca/auth/callback.html'
    || redirectUri === 'http://smonk.valhallamc.ca/auth/callback.html'
    || redirectUri === 'http://localhost/wdt/auth/callback.html';
  if (!code || !redirectOk) return json({ error: 'Sign-in did not finish. Try again.' }, 400, origin);
  const exchanged = await exchangeCode(env, code, redirectUri);
  if (!exchanged.ok) return json({ error: exchanged.error }, exchanged.status, origin);
  const catalog = await loadCatalog(env);
  if (!catalog.roster.has(exchanged.steamId)) {
    return json({ error: 'That Steam account is not on the SMNK roster.' }, 403, origin);
  }
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const token = await signSession(env, { steamId: exchanged.steamId, name: exchanged.name, exp });
  const bonus = await rewardUpdate(env.DB, exchanged.steamId, exchanged.syncedAt);
  return json({ token, steamId: exchanged.steamId, name: exchanged.name, exp, bonus, synced: exchanged.synced }, 200, origin);
}

async function postShop(request, env, origin) {
  const session = await readSession(env, request);
  if (!session) return json({ error: 'Sign in to use the shop.' }, 401, origin);
  const { steamId } = session;
  if (!(await loadCatalog(env)).roster.has(steamId)) {
    return json({ error: 'Only SMNK members can use the shop.' }, 403, origin);
  }
  const body = await request.json().catch(() => null);
  const error = await shopAction(env.DB, steamId, body?.action, body?.id);
  const [dollars, owned, equipment] = await Promise.all([
    dollarsFor(env, steamId),
    inventory(env.DB, steamId),
    env.DB.prepare('SELECT slot, item_id FROM shop_equipment WHERE steam_id = ?').bind(steamId).all(),
  ]);
  const equipped = Object.fromEntries(equipment.results.map(row => [row.slot, row.item_id]));
  return json({ error, dollars, owned, equipped }, error ? 409 : 200, origin);
}

async function getBalances(env, origin) {
  const result = await env.DB.prepare(
    'SELECT steam_id AS steamId, SUM(amount) AS dollars FROM claims GROUP BY steam_id'
  ).all();
  const balances = (result.results || []).map((row) => ({
    steamId: row.steamId,
    dollars: Number(row.dollars) || 0,
  }));
  const equipment = await env.DB.prepare('SELECT steam_id AS steamId, slot, item_id AS id FROM shop_equipment').all();
  return json({ balances, equipment: equipment.results, shop: shopItems }, 200, origin);
}

async function getMe(request, env, origin) {
  const session = await readSession(env, request);
  if (!session) return json({ error: 'Sign in to claim.' }, 401, origin);
  const keys = periodKeys();
  const catalog = await loadCatalog(env);
  const [dollars, claims, progress, owned, bonusAvailable] = await Promise.all([
    dollarsFor(env, session.steamId),
    currentClaims(env, session.steamId, keys),
    progressFor(env, session.steamId, catalog.challenges, catalog.averageLevel, keys),
    inventory(env.DB, session.steamId),
    updateBonusAvailable(env.DB, session.steamId, keys.daily.slice(4)),
  ]);
  return json({
    steamId: session.steamId,
    name: session.name || '',
    dollars,
    claims,
    progress,
    periods: keys,
    bonusAvailable,
    owned,
  }, 200, origin);
}

async function postClaim(request, env, origin) {
  const session = await readSession(env, request);
  if (!session) return json({ error: 'Sign in to claim.' }, 401, origin);
  const body = await request.json().catch(() => null);
  const challengeId = body && typeof body.challengeId === 'string' ? body.challengeId.trim() : '';
  const catalog = await loadCatalog(env);
  const keys = periodKeys();
  if (!catalog.roster.has(session.steamId)) {
    return json({ error: 'That Steam account is not on the SMNK roster.' }, 403, origin);
  }
  const challenge = activeChallengeById(catalog, keys, challengeId);
  if (!openChallenge(challenge)) return json({ error: 'That challenge is not open.' }, 404, origin);
  const periodKey = challenge.cadence === 'weekly' ? keys.weekly : keys.daily;
  const progress = await progressFor(env, session.steamId, catalog.challenges, catalog.averageLevel, keys);
  const current = progress.find((item) => item.id === challenge.id);
  if (!current || !current.ready) {
    const dollars = await dollarsFor(env, session.steamId);
    const claims = await currentClaims(env, session.steamId, keys);
    const note = current && current.fresh
      ? 'Tracking starts from this sync. Play, sync again, then check.'
      : (current ? current.delta + ' / ' + current.goal + ' so far.' : 'That stat has not moved yet.');
    return json({ error: note, dollars, claims, progress }, 422, origin);
  }
  try {
    await env.DB.prepare(
      'INSERT INTO claims (steam_id, challenge_id, period_key, amount, claimed_at) VALUES (?, ?, ?, ?, ?)'
    ).bind(session.steamId, challenge.id, periodKey, challenge.reward, new Date().toISOString()).run();
  } catch (error) {
    const message = String(error && error.message || error);
    if (!/UNIQUE|constraint/i.test(message)) throw error;
    const dollars = await dollarsFor(env, session.steamId);
    const claims = await currentClaims(env, session.steamId, keys);
    return json({ error: 'Already claimed.', dollars, claims, progress }, 409, origin);
  }
  const dollars = await dollarsFor(env, session.steamId);
  const claims = await currentClaims(env, session.steamId, keys);
  return json({ ok: true, dollars, claims, progress }, 200, origin);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(event.cron === AWARD_CRON
      ? payWeeklyLeaders(env, event.scheduledTime, PAGES)
      : seedBaselines(env));
  },
  async fetch(request, env) {
    const origin = allowedOrigin(request.headers.get('origin') || '');
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: origin ? {
          'access-control-allow-origin': origin,
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-max-age': '86400',
          vary: 'Origin',
        } : {},
      });
    }
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' && url.pathname === '/') {
        return json({ ok: true, periods: periodKeys() }, 200, origin);
      }
      if (request.method === 'POST' && url.pathname === '/session') return await postSession(request, env, origin);
      if (request.method === 'GET' && url.pathname === '/balances') return await getBalances(env, origin);
      if (request.method === 'GET' && url.pathname === '/weekly') {
        const { players } = await loadCatalog(env);
        const [xp, cash] = await Promise.allSettled([fetchWeeklyXp(), fetchWeeklyCash(players || [])]);
        return json({
          weeklyLeaders: xp.status === 'fulfilled' ? xp.value.weeklyLeaders : null,
          weekXp: xp.status === 'fulfilled' ? xp.value.weekXp : null,
          weeklyCash: cash.status === 'fulfilled' ? cash.value : null,
        }, 200, origin);
      }
      if (request.method === 'GET' && url.pathname === '/intelligence') {
        return json(await intelligence(env.DB, (await loadCatalog(env)).roster), 200, origin);
      }
      if (request.method === 'GET' && url.pathname === '/history') return await getHistory(request, env, origin, url.searchParams);
      if (request.method === 'GET' && url.pathname === '/me') return await getMe(request, env, origin);
      if (request.method === 'POST' && url.pathname === '/shop') return await postShop(request, env, origin);
      if (request.method === 'POST' && url.pathname === '/claims') return await postClaim(request, env, origin);
      return json({ error: 'Not found.' }, 404, origin);
    } catch (error) {
      return json({ error: error.message || 'The dollar bank failed.' }, 500, origin);
    }
  },
};
