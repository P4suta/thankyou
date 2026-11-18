-- A note waits sealed until its maker opens it.
-- `read_at` holds the time of that first opening, and it stays empty before it.
ALTER TABLE notes ADD COLUMN read_at INTEGER;
