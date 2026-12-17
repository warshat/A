-- Warshat Cloud v2: additive schema for the complete workshop accounting app.
-- Apply only to the TEST Neon branch after reviewing the migration plan.
-- This file does not delete or rewrite any v1 records.

BEGIN;

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE organization_members
  ADD COLUMN IF NOT EXISTS legacy_user_id TEXT,
  ADD COLUMN IF NOT EXISTS allowed_workshops JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS member_status TEXT NOT NULL DEFAULT 'active'
    CHECK (member_status IN ('active','disabled'));

ALTER TABLE workshops
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS currency_mode TEXT NOT NULL DEFAULT 'DUAL'
    CHECK (currency_mode IN ('USD','SYP','DUAL')),
  ADD COLUMN IF NOT EXISTS company_name TEXT,
  ADD COLUMN IF NOT EXISTS engineer_name TEXT,
  ADD COLUMN IF NOT EXISTS workshop_number TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extra_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE categories
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extra_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE financial_transactions
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS profession_category TEXT,
  ADD COLUMN IF NOT EXISTS reference_number TEXT,
  ADD COLUMN IF NOT EXISTS extra_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE cash_transfers
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD'
    CHECK (currency IN ('USD','SYP')),
  ADD COLUMN IF NOT EXISTS extra_data JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Keep old attachment metadata classified as legacy. New R2 uploads must
-- explicitly set storage_provider='r2' and provide an object_key.
ALTER TABLE transaction_attachments
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS object_key TEXT,
  ADD COLUMN IF NOT EXISTS content_type TEXT,
  ADD COLUMN IF NOT EXISTS checksum_sha256 TEXT,
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'legacy'
    CHECK (storage_provider IN ('legacy','r2'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_organizations_legacy
  ON organizations(legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_workshops_org_legacy
  ON workshops(organization_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_org_legacy
  ON categories(organization_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_org_legacy
  ON financial_transactions(organization_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_transfers_org_legacy
  ON cash_transfers(organization_id, legacy_id) WHERE legacy_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS profession_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  legacy_id TEXT,
  name TEXT NOT NULL,
  phone TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (id, organization_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_profession_categories_legacy
  ON profession_categories(organization_id, legacy_id) WHERE legacy_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS profession_ledgers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  workshop_id UUID,
  legacy_id TEXT,
  teacher_name TEXT NOT NULL,
  phone TEXT,
  ledger_scope TEXT NOT NULL DEFAULT 'workshop'
    CHECK (ledger_scope IN ('workshop','external')),
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  FOREIGN KEY (workshop_id, organization_id)
    REFERENCES workshops(id, organization_id),
  CHECK (ledger_scope = 'external' OR workshop_id IS NOT NULL),
  UNIQUE (id, organization_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_profession_ledgers_legacy
  ON profession_ledgers(organization_id, COALESCE(workshop_id, '00000000-0000-0000-0000-000000000000'::uuid), legacy_id)
  WHERE legacy_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS profession_ledger_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  ledger_id UUID NOT NULL,
  legacy_id TEXT,
  item_name TEXT NOT NULL,
  unit TEXT,
  quantity NUMERIC(20,4),
  unit_price NUMERIC(20,4),
  currency TEXT NOT NULL CHECK (currency IN ('USD','SYP')),
  notes TEXT,
  item_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  linked_transaction_id UUID,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (ledger_id, organization_id)
    REFERENCES profession_ledgers(id, organization_id),
  FOREIGN KEY (linked_transaction_id, organization_id)
    REFERENCES financial_transactions(id, organization_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_profession_items_legacy
  ON profession_ledger_items(organization_id, ledger_id, legacy_id)
  WHERE legacy_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS profession_ledger_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  ledger_id UUID NOT NULL,
  legacy_id TEXT,
  amount NUMERIC(20,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('USD','SYP')),
  exchange_rate NUMERIC(20,6),
  notes TEXT,
  payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (ledger_id, organization_id)
    REFERENCES profession_ledgers(id, organization_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_profession_payments_legacy
  ON profession_ledger_payments(organization_id, ledger_id, legacy_id)
  WHERE legacy_id IS NOT NULL;

-- File bytes are stored in Cloudflare R2. PostgreSQL stores metadata/object keys only.
CREATE TABLE IF NOT EXISTS stored_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  workshop_id UUID,
  legacy_id TEXT,
  object_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 TEXT,
  category_name TEXT,
  description TEXT,
  uploaded_by UUID REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (workshop_id, organization_id)
    REFERENCES workshops(id, organization_id),
  UNIQUE (id, organization_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_stored_files_legacy
  ON stored_files(organization_id, legacy_id) WHERE legacy_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stored_files_workshop
  ON stored_files(organization_id, workshop_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS trash_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('workshop','transaction','category','file','profession_ledger')),
  entity_id UUID NOT NULL,
  legacy_id TEXT,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_by UUID REFERENCES app_users(id),
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  purge_after TIMESTAMPTZ,
  restored_at TIMESTAMPTZ,
  purged_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_trash_org_deleted
  ON trash_records(organization_id, deleted_at DESC)
  WHERE restored_at IS NULL AND purged_at IS NULL;

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS legacy_id TEXT,
  ADD COLUMN IF NOT EXISTS legacy_payload JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS organization_settings (
  organization_id UUID PRIMARY KEY REFERENCES organizations(id),
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profession_ledgers_workshop
  ON profession_ledgers(organization_id, workshop_id)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_profession_items_ledger
  ON profession_ledger_items(organization_id, ledger_id, item_date);
CREATE INDEX IF NOT EXISTS idx_profession_payments_ledger
  ON profession_ledger_payments(organization_id, ledger_id, payment_date);

COMMIT;
