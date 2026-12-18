BEGIN;

CREATE TABLE IF NOT EXISTS drive_upload_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  folder_name TEXT NOT NULL,
  session_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  expected_size BIGINT NOT NULL CHECK (expected_size >= 0),
  uploaded_bytes BIGINT NOT NULL DEFAULT 0 CHECK (uploaded_bytes >= 0),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  completed_at TIMESTAMPTZ,
  drive_file_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (uploaded_bytes <= expected_size)
);
CREATE INDEX IF NOT EXISTS idx_drive_upload_sessions_owner
  ON drive_upload_sessions(organization_id,user_id,expires_at);

CREATE TABLE IF NOT EXISTS drive_file_registry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  folder_name TEXT NOT NULL,
  drive_file_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  created_by UUID REFERENCES app_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (organization_id,drive_file_id)
);
CREATE INDEX IF NOT EXISTS idx_drive_file_registry_workshop
  ON drive_file_registry(organization_id,workshop_id) WHERE deleted_at IS NULL;

-- Safe for an environment where an earlier draft of this migration created the tables.
ALTER TABLE drive_upload_sessions ADD COLUMN IF NOT EXISTS folder_name TEXT;
UPDATE drive_upload_sessions s SET folder_name=COALESCE(w.name,'عام')
  FROM workshops w WHERE s.workshop_id=w.id AND s.folder_name IS NULL;
UPDATE drive_upload_sessions SET folder_name='عام' WHERE folder_name IS NULL;
ALTER TABLE drive_upload_sessions ALTER COLUMN folder_name SET NOT NULL;

ALTER TABLE drive_file_registry ADD COLUMN IF NOT EXISTS folder_name TEXT;
UPDATE drive_file_registry r SET folder_name=COALESCE(w.name,'عام')
  FROM workshops w WHERE r.workshop_id=w.id AND r.folder_name IS NULL;
UPDATE drive_file_registry SET folder_name='عام' WHERE folder_name IS NULL;
ALTER TABLE drive_file_registry ALTER COLUMN folder_name SET NOT NULL;

COMMIT;
