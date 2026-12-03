ALTER TABLE analytics_events
  ADD COLUMN IF NOT EXISTS interaction jsonb;

CREATE INDEX IF NOT EXISTS analytics_events_interaction_date_idx
  ON analytics_events (created_at) WHERE interaction IS NOT NULL;
