-- Expand the equipment slot constraint on existing banks.
CREATE TABLE shop_equipment_next (
  steam_id TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('frame', 'colour', 'font', 'effect')),
  item_id TEXT NOT NULL,
  PRIMARY KEY (steam_id, slot)
);
INSERT INTO shop_equipment_next (steam_id, slot, item_id)
SELECT steam_id, slot, item_id FROM shop_equipment;
DROP TABLE shop_equipment;
ALTER TABLE shop_equipment_next RENAME TO shop_equipment;
