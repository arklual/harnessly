-- Nested teams (departments -> teams -> sub-teams): additive nullable column so the previous release
-- continues running cleanly against a migrated database during blue-green rollout.
ALTER TABLE teams ADD COLUMN parent_team_id TEXT REFERENCES teams (id) ON DELETE SET NULL;
CREATE INDEX teams_parent ON teams (parent_team_id);
