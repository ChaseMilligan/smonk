const frames = [
  { id: 'red', slot: 'frame', name: 'Red', price: 1500, tier: 'Solid' },
  { id: 'orange', slot: 'frame', name: 'Orange', price: 1500, tier: 'Solid' },
  { id: 'ember', slot: 'frame', name: 'Sunset', price: 1500, tier: 'Solid' },
  { id: 'yellow', slot: 'frame', name: 'Yellow', price: 1500, tier: 'Solid' },
  { id: 'toxic', slot: 'frame', name: 'Smonk lime', price: 1500, tier: 'Solid' },
  { id: 'green', slot: 'frame', name: 'Green', price: 1500, tier: 'Solid' },
  { id: 'mint', slot: 'frame', name: 'Mint', price: 1500, tier: 'Solid' },
  { id: 'teal', slot: 'frame', name: 'Teal', price: 1500, tier: 'Solid' },
  { id: 'aurora', slot: 'frame', name: 'Glacier', price: 1500, tier: 'Solid' },
  { id: 'blue', slot: 'frame', name: 'Blue', price: 1500, tier: 'Solid' },
  { id: 'indigo', slot: 'frame', name: 'Indigo', price: 1500, tier: 'Solid' },
  { id: 'violet', slot: 'frame', name: 'Violet', price: 1500, tier: 'Solid' },
  { id: 'magenta', slot: 'frame', name: 'Magenta', price: 1500, tier: 'Solid' },
  { id: 'pink', slot: 'frame', name: 'Pink', price: 1500, tier: 'Solid' },
  { id: 'brown', slot: 'frame', name: 'Brown', price: 1500, tier: 'Solid' },
  { id: 'white', slot: 'frame', name: 'White', price: 1500, tier: 'Solid' },
  { id: 'grey', slot: 'frame', name: 'Grey', price: 1500, tier: 'Solid' },
  { id: 'black', slot: 'frame', name: 'Black', price: 1500, tier: 'Solid' },
  { id: 'circuit', slot: 'frame', name: 'Circuit', price: 3500, tier: 'Deluxe' },
  { id: 'copper', slot: 'frame', name: 'Burnished Copper', price: 3500, tier: 'Deluxe' },
  { id: 'rally', slot: 'frame', name: 'Rally', price: 3500, tier: 'Deluxe' },
  { id: 'hazmat', slot: 'frame', name: 'Hazmat', price: 3500, tier: 'Deluxe' },
  { id: 'tartan', slot: 'frame', name: 'Highland Plaid', price: 3500, tier: 'Deluxe' },
  { id: 'carbon', slot: 'frame', name: 'Carbon Weave', price: 3500, tier: 'Deluxe' },
  { id: 'lagoon', slot: 'frame', name: 'Tidal Glass', price: 3500, tier: 'Deluxe' },
  { id: 'honeycomb', slot: 'frame', name: 'Honeycomb', price: 3500, tier: 'Deluxe' },
  { id: 'synth', slot: 'frame', name: 'Sunset Strip', price: 3500, tier: 'Deluxe' },
  { id: 'royal', slot: 'frame', name: 'Crown Jewels', price: 7500, tier: 'Premium' },
  { id: 'frost', slot: 'frame', name: 'Frostbite', price: 7500, tier: 'Premium' },
  { id: 'nova', slot: 'frame', name: 'Supernova', price: 7500, tier: 'Premium' },
  { id: 'serpent', slot: 'frame', name: 'Jade Viper', price: 7500, tier: 'Premium' },
  { id: 'corsair', slot: 'frame', name: 'Black Corsair', price: 7500, tier: 'Premium' },
  { id: 'tempest', slot: 'frame', name: 'Thunderhead', price: 7500, tier: 'Premium' },
  { id: 'fenrir', slot: 'frame', name: 'Fenrir', price: 42069, tier: 'Ultra Premium' },
  { id: 'phoenix', slot: 'frame', name: 'Ashen Phoenix', price: 42069, tier: 'Ultra Premium' },
  { id: 'eclipse', slot: 'frame', name: 'Lunar Eclipse', price: 42069, tier: 'Ultra Premium' },
];

// Keep existing purchases and equipped colours under their original IDs.
const originalColours = { toxic: 'lime', aurora: 'ice', ember: 'peach' };
export const shopItems = [
  ...frames.filter(frame => frame.tier === 'Solid').map(frame => ({
    id: originalColours[frame.id] || 'name-' + frame.id,
    slot: 'colour', name: frame.name, price: 1000,
  })),
  { id: 'font-black-ops-one', slot: 'font', name: 'Black Ops One', price: 2000 },
  { id: 'font-orbitron', slot: 'font', name: 'Orbitron', price: 2000 },
  { id: 'font-rye', slot: 'font', name: 'Rye', price: 2000 },
  { id: 'font-bungee', slot: 'font', name: 'Bungee', price: 2000 },
  // Retain the original ID for existing purchases and equipped fonts.
  { id: 'font-lobster', slot: 'font', name: 'DSEG14 Classic', price: 2000 },
  { id: 'font-vt323', slot: 'font', name: 'VT323', price: 2000 },
  { id: 'effect-neon-pulse', slot: 'effect', name: 'Neon Pulse', price: 10000 },
  { id: 'effect-signal-glitch', slot: 'effect', name: 'Signal Glitch', price: 10000 },
  { id: 'effect-ember-trail', slot: 'effect', name: 'Ember Trail', price: 10000 },
  { id: 'effect-echo', slot: 'effect', name: 'Echo', price: 10000 },
  { id: 'effect-hover', slot: 'effect', name: 'Hover', price: 10000 },
  { id: 'effect-laser-scan', slot: 'effect', name: 'Laser Scan', price: 10000 },
  ...frames,
];

// Match both daily keys and older keys containing a full sync timestamp.
const updateClaim = `SELECT 1 FROM claims WHERE steam_id = ? AND challenge_id = 'stats-update'
  AND substr(period_key, 6, 10) = ?`;

export async function updateBonusAvailable(db, steamId, day) {
  return !(await db.prepare(updateClaim + ' LIMIT 1').bind(steamId, day).first());
}

export async function rewardUpdate(db, steamId, syncedAt) {
  if (!syncedAt || !Number.isFinite(Date.parse(syncedAt))) return 0;
  const syncDay = new Date(syncedAt).toISOString().slice(0, 10);
  const result = await db.prepare(
    `INSERT INTO claims (steam_id, challenge_id, period_key, amount, claimed_at)
     SELECT ?, 'stats-update', ?, 50, ?
     WHERE NOT EXISTS (${updateClaim})
     ON CONFLICT (steam_id, challenge_id, period_key) DO NOTHING`
  ).bind(steamId, 'sync:' + syncDay, new Date().toISOString(), steamId, syncDay).run();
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
