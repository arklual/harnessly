-- Cached per-machine settings bundle kept in the hub so Settings renders at once without
-- waiting on the remote machine. Additive nullable columns for zero-downtime rollout.
ALTER TABLE machine_cards ADD COLUMN settings_bundle TEXT;
ALTER TABLE machine_cards ADD COLUMN settings_bundle_at BIGINT;
