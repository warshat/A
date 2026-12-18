-- Firestore-compatible document bridge for staged migration of the existing UI.
-- The table is tenant-scoped; access is enforced by Worker routes, never by the browser.

BEGIN;

CREATE TABLE IF NOT EXISTS legacy_cloud_documents (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  collection_name TEXT NOT NULL,
  document_id TEXT NOT NULL,
  fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES app_users(id),
  updated_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (organization_id, collection_name, document_id),
  CHECK (length(collection_name) BETWEEN 1 AND 120),
  CHECK (length(document_id) BETWEEN 1 AND 500)
);

CREATE INDEX IF NOT EXISTS idx_legacy_cloud_documents_collection
  ON legacy_cloud_documents(organization_id, collection_name, updated_at DESC);

CREATE TABLE IF NOT EXISTS legacy_import_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  source_digest TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  imported_by UUID REFERENCES app_users(id),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb
);

COMMIT;
