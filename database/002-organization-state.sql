-- Warshat migration 002: transitional organization state storage.
-- This migration is additive. It does not delete or modify existing accounting records.
-- Apply to the TEST Neon branch only, after reviewing and receiving explicit approval.

BEGIN;

CREATE TABLE IF NOT EXISTS organization_state (
  organization_id UUID PRIMARY KEY
    REFERENCES organizations(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL DEFAULT 0
    CHECK (revision >= 0),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES app_users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
