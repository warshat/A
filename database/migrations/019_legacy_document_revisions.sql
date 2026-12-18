-- Monotonic per-document revisions for atomic optimistic concurrency control.
-- Existing documents start at revision 1; every successful update increments it.
BEGIN;

ALTER TABLE legacy_cloud_documents
  ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1;

ALTER TABLE legacy_cloud_documents
  DROP CONSTRAINT IF EXISTS legacy_cloud_documents_revision_check;
ALTER TABLE legacy_cloud_documents
  ADD CONSTRAINT legacy_cloud_documents_revision_check CHECK (revision >= 1);

COMMIT;
