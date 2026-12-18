import { periodKeys } from './period.js';
import { fetchWeeklyCash, fetchWeeklyXp } from './weekly-live.js';

// Monday 17:59 in Regina is Monday 23:59 UTC year-round.
export const AWARD_CRON = '59 23 * * MON';

async function readBoard(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error('Weekly leaderboard unavailable: ' + response.status);
  return response.json();
}

const PRIZES = [500, 300, 100];

async function creditBoard(db, podium, board, week, time) {
  const awards = new Map();
  PRIZES.forEach((amount, index) => {
    const id = podium[index];
    if (id && !awards.has(id)) awards.set(id, amount);
  });
  if (!awards.size) return 0;
  // Pay the full podium atomically. A retry must not recalculate a paid board.
  const values = [...awards].map(() => '(?, ?)').join(', ');
  const result = await db.prepare(
    `WITH prizes(player, amount) AS (VALUES ${values})
     INSERT INTO claims (steam_id, challenge_id, period_key, amount, claimed_at)
     SELECT player, ?, ?, amount, ? FROM prizes
     WHERE NOT EXISTS (SELECT 1 FROM claims WHERE challenge_id = ? AND period_key = ?)`
  ).bind(...[...awards].flat(), board, week, new Date(time).toISOString(), board, week).run();
  return result.meta.changes;
}

async function cashPodium(players, start) {
  const candidates = players.filter(p => p.weeklyCash?.start === start
    && Number.isFinite(p.weeklyCash.earned) && p.weeklyCash.earned > 0);
  // Match the homepage's public-wallet check and alphabetical tiebreak.
  const eligible = [];
  for (const entry of candidates) {
    const response = await fetch('https://wardogstracker.gg/api/v1/players/' + entry.steamId);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error('Could not verify weekly cash standings.');
    const { player } = await response.json();
    const name = player?.name || entry.note;
    if (Number.isFinite(player?.stats?.cash) && name && name !== entry.steamId) {
      eligible.push({ ...entry, name });
    }
  }
  eligible.sort((a, b) => b.weeklyCash.earned - a.weeklyCash.earned || a.name.localeCompare(b.name, 'en'));
  return eligible.slice(0, PRIZES.length).map(entry => entry.steamId);
}

export async function payWeeklyLeaders(env, time, pages) {
  const date = new Date(time);
  if (date.getUTCDay() !== 1 || date.getUTCHours() !== 23 || date.getUTCMinutes() !== 59) return;
  const week = periodKeys(date).weekly;
  const start = Date.parse(week.slice(5) + 'T18:00:00-06:00');
  const roster = await readBoard(env.ROSTER_URL || pages + '/players.json');
  const players = roster.players.filter(p => /^7656119\d{10}$/.test(p?.steamId));
  const xp = async () => {
    const { weeklyLeaders: leaders } = await fetchWeeklyXp();
    const podium = PRIZES.map((_, index) => {
      const entry = leaders.find(row => row.rank === index + 1);
      if (!entry || !/[1-9]/.test(entry.weekXp)) return null;
      return players.some(player => player.steamId === entry.steamId) ? entry.steamId : null;
    });
    return creditBoard(env.DB, podium, 'leader-clan-xp', week, time);
  };
  const cash = async () => {
    const cashResults = await fetchWeeklyCash(players, time);
    if (cashResults.some(result => result.error)) throw new Error('Could not refresh weekly cash standings.');
    const cashByPlayer = new Map(cashResults.map(result => [result.steamId, result.weeklyCash]));
    const podium = await cashPodium(players.map(player => ({ ...player, weeklyCash: cashByPlayer.get(player.steamId) })), start);
    return creditBoard(env.DB, podium, 'leader-cash', week, time);
  };
  // Allow the other board to finish even when one feed fails.
  const results = await Promise.allSettled([xp(), cash()]);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map(result => result.value);
}
