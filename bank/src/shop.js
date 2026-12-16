export const shopItems = [
  { id: 'lime', slot: 'colour', name: 'Smonk lime', price: 100 },
  { id: 'ice', slot: 'colour', name: 'Glacier', price: 100 },
  { id: 'peach', slot: 'colour', name: 'Sunset', price: 100 },
  { id: 'toxic', slot: 'frame', name: 'Toxic stripes', price: 150 },
  { id: 'aurora', slot: 'frame', name: 'Aurora', price: 150 },
  { id: 'ember', slot: 'frame', name: 'Ember', price: 150 },
  { id: 'circuit', slot: 'frame', name: 'Circuit', price: 350, tier: 'Deluxe' },
  { id: 'copper', slot: 'frame', name: 'Burnished Copper', price: 350, tier: 'Deluxe' },
  { id: 'rally', slot: 'frame', name: 'Rally', price: 350, tier: 'Deluxe' },
  { id: 'royal', slot: 'frame', name: 'Crown Jewels', price: 750, tier: 'Premium' },
  { id: 'frost', slot: 'frame', name: 'Frostbite', price: 750, tier: 'Premium' },
  { id: 'nova', slot: 'frame', name: 'Supernova', price: 750, tier: 'Premium' },
];

export async function rewardUpdate(db, steamId, syncedAt) {
  if (!syncedAt || !Number.isFinite(Date.parse(syncedAt))) return 0;
  const result = await db.prepare(
    `INSERT INTO claims (steam_id, challenge_id, period_key, amount, claimed_at)
     VALUES (?, 'stats-update', ?, 50, ?)
     ON CONFLICT (steam_id, challenge_id, period_key) DO NOTHING`
  ).bind(steamId, 'sync:' + new Date(syncedAt).toISOString(), new Date().toISOString()).run();
  return result.meta.changes ? 50 : 0;
}

export async function inventory(db, steamId) {
  const rows = await db.prepare(
    "SELECT challenge_id AS id FROM claims WHERE steam_id = ? AND period_key = 'shop'"
  ).bind(steamId).all();
  return rows.results.map(row => row.id);
}

export async function shopAction(db, steamId, action, id) {
  const item = shopItems.find(entry => entry.id === id);
  if (!item) return 'Unknown shop item.';
  if (action === 'buy') {
    // Check funds and debit in one statement. The claims key limits each item to one charge.
    const purchase = await db.prepare(
      `INSERT INTO claims (steam_id, challenge_id, period_key, amount, claimed_at)
       SELECT ?, ?, 'shop', ?, ?
       WHERE (SELECT COALESCE(SUM(amount), 0) FROM claims WHERE steam_id = ?) >= ?
       ON CONFLICT (steam_id, challenge_id, period_key) DO NOTHING`
    ).bind(steamId, item.id, -item.price, new Date().toISOString(), steamId, item.price).run();
    if (!purchase.meta.changes) return 'Already owned or not enough SMONK Dollars.';
  } else if (action === 'equip') {
    const result = await db.prepare(
      `INSERT INTO shop_equipment (steam_id, slot, item_id)
       SELECT steam_id, ?, challenge_id FROM claims
       WHERE steam_id = ? AND period_key = 'shop' AND challenge_id = ?
       ON CONFLICT (steam_id, slot) DO UPDATE SET item_id = excluded.item_id`
    ).bind(item.slot, steamId, item.id).run();
    if (!result.meta.changes) return 'Buy this item before equipping it.';
  } else if (action === 'remove') {
    await db.prepare('DELETE FROM shop_equipment WHERE steam_id = ? AND slot = ? AND item_id = ?')
      .bind(steamId, item.slot, item.id).run();
  } else {
    return 'Unknown shop action.';
  }
  return null;
}
