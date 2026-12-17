CREATE TABLE IF NOT EXISTS member_history (
  steam_id TEXT NOT NULL,
  day TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  stats_json TEXT NOT NULL,
  smonk_dollars INTEGER,
  source TEXT NOT NULL CHECK (source IN ('baseline', 'tracker')),
  PRIMARY KEY (steam_id, day)
);

-- Keep actual daily observations only. Older baselines lack wallets and sync times.
INSERT OR IGNORE INTO member_history (steam_id, day, captured_at, stats_json, source)
SELECT steam_id, substr(period_key, 5), captured_at, stats_json, 'baseline'
FROM baselines
WHERE period_key = 'day:' || date(captured_at)
  AND json_valid(stats_json);
