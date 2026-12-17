import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { captureDay, historyPage } from './src/history.js';
import worker from './src/index.js';

const sql = new DatabaseSync(':memory:');
const DB = {
  batch: queries => queries.map(q => q.run()),
  prepare: query => ({
    first: () => sql.prepare(query).get(),
    all: () => ({ results: sql.prepare(query).all() }),
    bind: (...args) => {
    const stmt = sql.prepare(query);
    return {
      run: () => ({ meta: stmt.run(...args) }),
      all: () => ({ results: stmt.all(...args) }),
      first: () => stmt.get(...args),
    };
  } }),
};
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const a = '76561198000000001';
const b = '76561198000000002';
const c = '76561198000000003';
const stats = { wardogLevel: 12, careerXp: 3000, cash: 0, gold: 4, unlocks: 15,
  syncedAt: '2026-12-16T23:00:00Z', roles: { recon: { level: 5, xp: 1250 } } };
const first = new Date('2026-12-16T17:59:59-06:00');
const reset = new Date('2026-12-16T18:00:00-06:00');
const page = (limit = 30, before = '9999-12-31') => historyPage(DB, a, before, limit);
try {
  sql.exec(read('schema.sql').split('CREATE TABLE IF NOT EXISTS member_history')[0]);
  for (const key of ['day:2026-12-15', 'week:2026-12-14']) {
    sql.prepare('INSERT INTO baselines VALUES (?, ?, ?, ?)').run(a, key,
      JSON.stringify({ careerXp: 2400, wardogLevel: 11, unlocks: 14, roles: {} }), '2026-12-15T01:00:00Z');
  }
  const migration = read('migrations/0002_member_history.sql');
  sql.exec(migration);
  sql.exec(migration);
  const legacy = (await page()).snapshots;
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].careerXp, 2400);
  for (const key of ['cash', 'gold', 'roleXp', 'smonkDollars', 'syncedAt']) assert.equal(legacy[0][key], null);
  const claim = sql.prepare('INSERT INTO claims VALUES (?, ?, ?, ?, ?)');
  claim.run(a, 'bonus', 'first', 500, first.toISOString());
  claim.run(a, 'item', 'shop', -100, reset.toISOString());
  claim.run(b, 'bonus', 'first', 50, first.toISOString());
  await captureDay(DB, a, stats, first);
  await captureDay(DB, a, {}, reset);
  await captureDay(DB, a, { ...stats, careerXp: 4000 }, reset);
  await captureDay(DB, a, { ...stats, careerXp: 5000 }, reset);
  await captureDay(DB, b, stats, reset);
  const { snapshots, nextBefore } = await page(2);
  assert.deepEqual(snapshots.map(x => x.day), ['2026-12-17', '2026-12-16']);
  assert.deepEqual(snapshots.map(x => x.smonkDollars), [400, 500]);
  assert.equal(snapshots[0].careerXp, 4000);
  assert.equal(snapshots[0].roleXp.recon, 1250);
  assert.equal(snapshots[0].roles.recon, 5);
  assert.equal(snapshots[0].roles.pilot, null);
  assert.equal(snapshots[0].cash, 0);
  assert.equal(snapshots[0].gold, 4);
  assert.equal(snapshots[0].syncedAt, stats.syncedAt);
  assert.deepEqual(await page(2, nextBefore), { snapshots: legacy, nextBefore: null });

  const env = { DB };
  const response = await worker.fetch(new Request('https://example.org/history'), env);
  assert.equal(response.status, 401);
  const original = globalThis.fetch;
  sql.exec(read('migrations/0003_intelligence.sql'));
  let fail = true;
  globalThis.fetch = async url => {
    if (url.endsWith('/players.json')) return Response.json({ players: [a,b,c].map(steamId => ({ steamId })) });
    if (url.endsWith('.json')) return Response.json({});
    if (url.endsWith(a) && fail) return new Response(null, { status: 503 });
    if (url.endsWith(b)) return Response.json({ player: { stats: null } });
    return Response.json({ player: { stats } });
  };
  const run = async () => {
    let work;
    await worker.scheduled({ cron: '0 * * * *' }, env, { waitUntil(task) { work = task; } });
    await work;
  };
  try {
    await assert.rejects(run(), AggregateError);
    assert.equal((await historyPage(DB, c, '9999-12-31', 30)).snapshots.length, 1);
    fail = false;
    await run();
    await run();
    assert.equal(sql.prepare('SELECT count(*) n FROM baselines WHERE steam_id=?').get(c).n, 2);
    assert.equal(sql.prepare('SELECT count(*) n FROM member_history WHERE steam_id=?').get(c).n, 1);
    assert.equal(sql.prepare('SELECT count(*) n FROM member_history WHERE steam_id=?').get(b).n, 1);
    assert.equal(sql.prepare('SELECT count(*) n FROM claims').get().n, 3);
    stats.cash = 700000;
    stats.wardogLevel = 20;
    await run();
    await run();
    const news = await worker.fetch(new Request('https://example.org/intelligence'), env);
    const rows = await news.json();
    assert.equal(rows.filter(s => s.type === 'Windfall').length, 2);
    assert.equal(rows.filter(s => s.type === 'Promotion').length, 2);
    assert.ok(rows.every(s => !s.items && !s.stats_json));
  } finally {
    globalThis.fetch = original;
  }
} finally {
  sql.close();
}
