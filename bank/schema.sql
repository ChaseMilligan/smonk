CREATE TABLE IF NOT EXISTS claims (
  steam_id TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  amount INTEGER NOT NULL,
  claimed_at TEXT NOT NULL,
  PRIMARY KEY (steam_id, challenge_id, period_key)
);
