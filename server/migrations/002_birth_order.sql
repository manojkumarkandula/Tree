-- Manual order among siblings (1 = eldest). Used when birth dates are missing or equal.
ALTER TABLE persons ADD COLUMN IF NOT EXISTS birth_order INTEGER;
