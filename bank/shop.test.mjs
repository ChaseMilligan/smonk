import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { shopItems, inventory, rewardUpdate, updateBonusAvailable, shopAction } from './src/shop.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
const db = {
  prepare(sql) {
    const stmt = sqlite.prepare(sql);
    return { bind: (...args) => ({
      first: () => stmt.get(...args),
      run: () => ({ meta: stmt.run(...args) }),
      all: () => ({ results: stmt.all(...args) }),
    }) };
  },
};
const balance = () => sqlite.prepare("SELECT SUM(amount) AS balance FROM claims WHERE steam_id = 'a'").get().balance;
const use = (action, id) => shopAction(db, 'a', action, id);
assert.equal(await rewardUpdate(db, 'a', null), 0);
assert.equal(await rewardUpdate(db, 'a', 'bad'), 0);
assert.equal(await rewardUpdate(db, 'a', '2026-12-16T00:00:00Z'), 50);
assert.equal(await rewardUpdate(db, 'a', '2026-12-16T00:00:00.000Z'), 0);
assert.equal(await rewardUpdate(db, 'a', '2026-12-16T00:01:00Z'), 0);
assert.equal(await updateBonusAvailable(db, 'a', '2026-12-16'), false);
assert.equal(await updateBonusAvailable(db, 'a', '2026-12-17'), true);
assert.equal(await updateBonusAvailable(db, 'b', '2026-12-16'), true);
assert.equal(await rewardUpdate(db, 'b', '2026-12-16T00:00:00Z'), 50);
sqlite.prepare(
  "INSERT INTO claims (steam_id, challenge_id, period_key, amount, claimed_at) VALUES ('c', 'stats-update', 'sync:2026-12-16T03:00:00.000Z', 50, '2026-12-16T03:00:00.000Z')"
).run();
assert.equal(await updateBonusAvailable(db, 'c', '2026-12-16'), false);
assert.equal(await rewardUpdate(db, 'c', '2026-12-16T04:00:00Z'), 0);
assert.ok(await use('buy', 'toxic'));
assert.ok(await use('equip', 'ice'));
assert.ok(await use('buy', 'unknown'));
assert.equal(balance(), 50);
for (let dayOffset = 1; dayOffset <= 99; dayOffset++) {
  const syncedAt = new Date(Date.UTC(2026, 11, 16 + dayOffset, 0, 1)).toISOString();
  assert.equal(await rewardUpdate(db, 'a', syncedAt), 50);
}
assert.equal(balance(), 5000);
assert.equal(await use('buy', 'lime'), null);
assert.ok(await use('buy', 'lime'));
assert.equal(balance(), 4000);
assert.equal(await use('buy', 'toxic'), null);
assert.equal(await use('buy', 'ice'), null);
assert.equal(balance(), 1500);
assert.deepEqual((await inventory(db, 'a')).sort(), ['ice', 'lime', 'toxic']);
assert.deepEqual(await inventory(db, 'b'), []);
for (const id of ['lime', 'toxic', 'ice']) assert.equal(await use('equip', id), null);
const equipped = () => sqlite.prepare('SELECT item_id FROM shop_equipment ORDER BY item_id').all().map(row => row.item_id);
assert.deepEqual(equipped(), ['ice', 'toxic']);
assert.equal(await use('remove', 'ice'), null);
assert.deepEqual(equipped(), ['toxic']);
assert.equal(balance(), 1500);
const colours = shopItems.filter(item => item.slot === 'colour');
assert.equal(new Set(shopItems.map(item => item.id)).size, shopItems.length);
assert.deepEqual(colours.map(item => item.name),
  shopItems.filter(item => item.tier === 'Solid').map(item => item.name));
for (const item of shopItems) {
  const expectedPrice = item.slot === 'font' ? 2000 : item.slot === 'effect' ? 10000
    : item.slot === 'colour' ? 1000
    : item.tier === 'Solid' ? 1500
      : item.tier === 'Deluxe' ? 3500 : item.tier === 'Premium' ? 7500 : 42069;
  assert.equal(item.price, expectedPrice);
}
assert.equal(await rewardUpdate(db, 'a', '2027-03-25T01:00:00Z'), 0);
assert.equal(await rewardUpdate(db, 'a', '2027-03-25T02:00:00Z'), 0);
assert.equal(await rewardUpdate(db, 'a', '2027-03-26T01:00:00Z'), 50);
assert.equal(await use('buy', 'name-red'), null);
assert.equal(await use('equip', 'name-red'), null);
assert.deepEqual(equipped(), ['name-red', 'toxic']);
assert.equal(balance(), 550);
const tiers = { Deluxe: 9, Premium: 6, 'Ultra Premium': 3 };
for (const [tier, count] of Object.entries(tiers)) {
  assert.equal(shopItems.filter(item => item.tier === tier).length, count);
}
for (const frame of shopItems.filter(item => Object.hasOwn(tiers, item.tier))) {
  assert.equal(frame.slot, 'frame');
  assert.ok(await use('buy', frame.id));
  sqlite.prepare("INSERT INTO claims VALUES ('a', ?, 'test', ?, 'test')").run('credit-' + frame.id, frame.price - balance());
  assert.equal(await use('buy', frame.id), null);
  assert.equal(balance(), 0);
  assert.equal(await use('equip', frame.id), null);
  assert.ok(equipped().includes(frame.id));
}
const previous = equipped();
sqlite.exec(readFileSync(new URL('migrations/0001_name_styles.sql', import.meta.url), 'utf8'));
assert.deepEqual(equipped(), previous);
for (const slot of ['font', 'effect']) {
  const items = shopItems.filter(item => item.slot === slot);
  assert.equal(items.length, 6);
  for (const item of items) {
    assert.ok(await use('equip', item.id));
    assert.ok(await use('buy', item.id));
    sqlite.prepare("INSERT INTO claims VALUES ('a', ?, 'test', ?, 'test')").run('credit-' + item.id, item.price);
    assert.equal(await use('buy', item.id), null);
    assert.equal(balance(), 0);
    assert.equal(await use('equip', item.id), null);
    assert.ok(equipped().includes(item.id));
  }
}
assert.deepEqual(equipped(), [...previous, 'font-vt323', 'effect-laser-scan'].sort());
assert.equal(await use('remove', 'font-vt323'), null);
assert.deepEqual(equipped(), [...previous, 'effect-laser-scan'].sort());
sqlite.close();
