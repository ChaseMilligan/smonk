import { shopItems } from './shop.js';
import { periodKeys } from './period.js';

const fmt = n => n.toLocaleString('en-US');
const crosses = (a, b, step) => Number.isFinite(a) && Number.isFinite(b)
  && Math.floor(b / step) > Math.floor(a / step);
const day = 86400000;

export function compare(previous, players, readings, now) {
  const state = {};
  const stories = [];
  const add = (id, type, title, detail, other) => stories.push({ id, type, title, detail, other });
  for (const { steamId: id, steamAchievements } of players) {
    const old = previous[id];
    const stats = readings[id];
    if (!Number.isFinite(stats?.careerXp) || stats.careerXp < old?.xp) {
      if (old) state[id] = old;
      continue;
    }
    const roles = { ...old?.roles };
    for (const [key, role] of Object.entries(stats.roles || {})) {
      if (Number.isFinite(role?.level)) roles[key] = role.level;
    }
    const xp = stats.careerXp;
    const gain = xp - old?.xp;
    const current = state[id] = {
      xp, roles, level: stats.wardogLevel ?? old?.level, cash: stats.cash ?? old?.cash,
      achievements: steamAchievements ?? old?.achievements,
      items: stats.items ?? old?.items,
      lastGain: gain > 0 ? now : old?.lastGain ?? now,
      best: Math.max(old?.best || 0, gain || 0)
    };
    if (!old) continue;
    if (crosses(old.level, current.level, 10)) {
      add(id, 'Promotion', 'Moving up the ranks', 'Reached WARDOG level ' + current.level + '. Paperwork pending.');
    }
    for (const [key, level] of Object.entries(roles)) {
      if (crosses(old.roles[key], level, 10)) {
        add(id, 'Promotion', 'Specialist on duty', 'Reached level ' + level + ' in ' + key[0].toUpperCase() + key.slice(1) + '.');
      }
    }
    const delta = current.cash - old.cash;
    if (Math.abs(delta) >= 500000) {
      add(id, delta > 0 ? 'Windfall' : 'Spending', delta > 0 ? 'In the green' : 'Audit requested',
        'WARDOGS wallet ' + (delta > 0 ? 'up' : 'down') + ' $' + fmt(Math.abs(delta)) + ' since the last reading.'
        + (delta < 0 ? ' Finance would like the receipts.' : ''));
    }
    if (current.achievements > old.achievements) {
      const n = current.achievements - old.achievements;
      add(id, 'Medals', 'More brass for the uniform', n + ' new Steam achievement' + (n === 1 ? '' : 's') + '. ' + current.achievements + ' in total.');
    }
    if (gain > 0 && now - old.lastGain >= 14 * day) {
      add(id, 'Dispatch', 'Back on the radar', 'First recorded XP gain in ' + Math.floor((now - old.lastGain) / day) + ' days.');
    } else if (old.best > 0 && gain > old.best && gain >= 50000) {
      add(id, 'Record', 'Personal best', '+' + fmt(gain) + ' career XP between readings. Previous best +' + fmt(old.best) + '.');
    }
  }
  const ids = players.map(p => p.steamId);
  if (ids.length && ids.every(id => readings[id] && state[id] && previous[id]) && ids.length === Object.keys(previous).length) {
    const sum = data => ids.reduce((total, id) => total + data[id].xp, 0);
    if (crosses(sum(previous), sum(state), 1000000)) {
      add(null, 'Milestone', 'Another million in the books', 'The roster reached ' + fmt(sum(state)) + ' combined career XP.');
    }
    for (const key of ['cash', 'xp']) {
      if (!ids.every(id => Number.isFinite(previous[id][key]) && Number.isFinite(state[id][key]))) continue;
      const leader = data => ids.find(id => ids.every(x => x === id || data[id][key] > data[x][key]));
      const before = leader(previous);
      const after = leader(state);
      if (before && after && before !== after) {
        add(after, 'Leadership', 'Changing of the guard', 'Took first place in ' + (key === 'xp' ? 'career XP' : 'WARDOGS cash') + ' from ', before);
      }
    }
  }
  return { state, stories };
}

export async function publish(db, players, readings) {
  const row = await db.prepare("SELECT payload FROM intelligence WHERE stamp = 'state'").first();
  const previous = row ? JSON.parse(row.payload) : {};
  // Only announce first-in-clan items when every inventory is available.
  await Promise.allSettled(players.map(async ({steamId}) => {
    const stats = readings[steamId];
    if (!stats) return;
    const response = await fetch('https://wardogstracker.gg/api/v1/players/' + steamId + '/unlocks');
    if (!response.ok) return;
    const items = (await response.json()).unlocks?.items;
    if (items?.length) stats.items = Object.fromEntries(items.filter(x => x.gameId).map(x => [x.gameId, x.item?.name || x.gameId]));
  }));
  const now = Date.now();
  const {state, stories} = compare(previous, players, readings, now);
  const ids = players.map(p => p.steamId);
  if (ids.length > 1 && ids.every(id => readings[id]?.items && previous[id]?.items && state[id])) {
    const owned = new Set(ids.flatMap(id => Object.keys(previous[id].items)));
    for (const id of ids) {
      const rare = Object.keys(state[id].items).find(key => !owned.has(key) &&
        ids.every(x => x === id || !Object.hasOwn(state[x].items, key)));
      if (rare) stories.push({ id, type: 'Arsenal', title: 'First on the roster',
        detail: 'Unlocked ' + state[id].items[rare] + '. Only one of ' + ids.length + ' members currently owns it.' });
    }
  }
  const save = db.prepare('INSERT OR REPLACE INTO intelligence (stamp, payload) VALUES (?, ?)');
  const writes = [save.bind('state', JSON.stringify(state))];
  if (stories.length) writes.push(save.bind(new Date(now).toISOString(), JSON.stringify(stories)));
  await db.batch(writes);
}

export async function intelligence(db, roster) {
  const {results} = await db.prepare("SELECT stamp, payload FROM intelligence WHERE stamp <> 'state'").all();
  const stories = results.flatMap(({stamp, payload}) => JSON.parse(payload).map(s => ({...s, at: stamp})));
  const claims = await db.prepare(`SELECT steam_id, challenge_id, amount, claimed_at, period_key FROM claims
    WHERE (period_key = 'shop' AND amount <= -10000) OR challenge_id LIKE 'leader-%'
    OR period_key LIKE 'day:%' OR period_key LIKE 'week:%' ORDER BY claimed_at`).all();
  const weeks = new Map();
  for (const {steam_id:id, challenge_id:key, amount, claimed_at:at, period_key:period} of claims.results) {
    if (!roster.has(id)) continue;
    if (period === 'shop') {
      const item = shopItems.find(x => x.id === key);
      if (item) stories.push({id, at, type:'Shop', title:'High roller', detail:'Spent $' + fmt(-amount) + ' SMONK Dollars on ' + item.name + ' (' + item.slot + ').'});
    } else if (key.startsWith('leader-')) {
      if (amount === 500) stories.push({id, at, type:'Victory', title:'Weekly champion',
        detail:'Won the weekly ' + (key === 'leader-cash' ? 'cash' : 'clan XP') + ' board and earned $500 SMONK Dollars.'});
    } else {
      const group = id + periodKeys(new Date(at)).weekly;
      if (!weeks.has(group)) weeks.set(group, new Set());
      const periods = weeks.get(group);
      if (periods.has(period)) continue;
      periods.add(period);
      if (periods.size === 8) stories.push({id, at, type:'Victory', title:'Clean sweep', detail:'Claimed all seven dailies and the weekly challenge.'});
    }
  }
  return stories.filter(s => (!s.id || roster.has(s.id)) && (!s.other || roster.has(s.other)))
    .sort((a,b) => b.at.localeCompare(a.at));
}
