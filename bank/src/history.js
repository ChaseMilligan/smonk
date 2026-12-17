import { ROLE_METRICS } from './stats.js';

const number = value => Number.isFinite(value) ? value : null;

// Challenge counters default to zero. Missing history must stay distinguishable from zero.
function observation(stats) {
  const roles = {};
  const roleXp = {};
  for (const role of ROLE_METRICS) {
    roles[role] = number(stats.roles?.[role]?.level);
    roleXp[role] = number(stats.roles?.[role]?.xp);
  }
  return {
    careerXp: number(stats.careerXp),
    wardogLevel: number(stats.wardogLevel),
    unlocks: number(stats.unlocks),
    cash: number(stats.cash),
    gold: number(stats.gold),
    syncedAt: Number.isFinite(Date.parse(stats.syncedAt)) ? stats.syncedAt : null,
    roles,
    roleXp,
  };
}

// UTC midnight is the 6 PM Regina reset. Keep the first successful reading of each day.
export async function captureDay(db, steamId, stats, capturedAt) {
  const data = observation(stats);
  if (data.careerXp === null || data.wardogLevel === null) return;
  const timestamp = capturedAt.toISOString();
  await db.prepare(
    "INSERT INTO member_history (steam_id, day, captured_at, stats_json, smonk_dollars, source) " +
    "VALUES (?, ?, ?, ?, (SELECT COALESCE(SUM(amount), 0) FROM claims WHERE steam_id = ? AND claimed_at <= ?), 'tracker') " +
    "ON CONFLICT (steam_id, day) DO NOTHING"
  ).bind(steamId, timestamp.slice(0, 10), timestamp, JSON.stringify(data), steamId, timestamp).run();
}

export async function historyPage(db, steamId, before, limit) {
  const { results } = await db.prepare(
    'SELECT day, captured_at, stats_json, smonk_dollars, source FROM member_history ' +
    'WHERE steam_id = ? AND day < ? ORDER BY day DESC LIMIT ?'
  ).bind(steamId, before, limit + 1).all();
  const snapshots = results.slice(0, limit).map(row => {
    const data = JSON.parse(row.stats_json);
    return {
      day: row.day, capturedAt: row.captured_at, source: row.source,
      syncedAt: data.syncedAt ?? null, careerXp: data.careerXp, wardogLevel: data.wardogLevel,
      unlocks: data.unlocks, roles: data.roles, roleXp: data.roleXp ?? null,
      cash: data.cash ?? null, gold: data.gold ?? null, smonkDollars: row.smonk_dollars,
    };
  });
  return { snapshots, nextBefore: results.length > limit ? snapshots.at(-1).day : null };
}
