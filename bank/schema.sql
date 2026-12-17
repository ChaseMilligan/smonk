CREATE TABLE IF NOT EXISTS baselines (
  steam_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  stats_json TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  PRIMARY KEY (steam_id, period_key)
);

CREATE TABLE IF NOT EXISTS claims (
  steam_id TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  amount INTEGER NOT NULL,
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (steam_id, challenge_id, period_key)
);

CREATE TABLE IF NOT EXISTS shop_equipment (
  steam_id TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('frame', 'colour', 'font', 'effect')),
  item_id TEXT NOT NULL,
  PRIMARY KEY (steam_id, slot)
);
