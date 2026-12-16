import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { inventory, rewardUpdate, shopAction } from './src/shop.js';

const sqlite = new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'));
const db = {
  prepare(sql) {
    const stmt = sqlite.prepare(sql);
    return { bind: (...args) => ({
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
assert.equal(await rewardUpdate(db, 'b', '2026-12-16T00:00:00Z'), 50);
assert.ok(await use('buy', 'toxic'));
assert.ok(await use('equip', 'ice'));
assert.ok(await use('buy', 'unknown'));
assert.equal(balance(), 50);
for (let i = 1; i <= 6; i++) {
  assert.equal(await rewardUpdate(db, 'a', '2026-12-16T00:0' + i + ':00Z'), 50);
}
assert.equal(await use('buy', 'lime'), null);
assert.ok(await use('buy', 'lime'));
assert.equal(balance(), 250);
assert.equal(await use('buy', 'toxic'), null);
assert.equal(await use('buy', 'ice'), null);
assert.equal(balance(), 0);
assert.deepEqual((await inventory(db, 'a')).sort(), ['ice', 'lime', 'toxic']);
assert.deepEqual(await inventory(db, 'b'), []);
for (const id of ['lime', 'toxic', 'ice']) assert.equal(await use('equip', id), null);
const equipped = () => sqlite.prepare('SELECT item_id FROM shop_equipment ORDER BY item_id').all().map(row => row.item_id);
assert.deepEqual(equipped(), ['ice', 'toxic']);
assert.equal(await use('remove', 'ice'), null);
assert.deepEqual(equipped(), ['toxic']);
assert.equal(balance(), 0);
sqlite.close();
