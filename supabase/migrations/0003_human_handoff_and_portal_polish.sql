-- ============================================================================
-- VyayamOS: Human Handoff & 24h Bot Pause Migration (0003)
-- Supports Owner (Ganesh) <-> Lead (XYZ) seamless human takeover
-- ============================================================================

ALTER TABLE members
  ADD COLUMN IF NOT EXISTS needs_human_reply BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bot_paused_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_members_human_handoff
  ON members (gym_id, needs_human_reply)
  WHERE needs_human_reply = TRUE;
