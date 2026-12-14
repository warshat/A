-- Warshat: Secure Cloud Foundation
-- PostgreSQL / Neon
-- Version 1

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. الشركات
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    engineer_name TEXT,
    phone TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

-- 2. المستخدمون
CREATE TABLE IF NOT EXISTS app_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    disabled_at TIMESTAMPTZ
);

-- 3. ربط المستخدمين بالشركات وتحديد الصلاحيات
CREATE TABLE IF NOT EXISTS organization_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    user_id UUID NOT NULL REFERENCES app_users(id),
    role TEXT NOT NULL DEFAULT 'user'
        CHECK (role IN ('owner', 'manager', 'user')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, user_id),
    UNIQUE (id, organization_id)
);

-- 4. جلسات تسجيل الدخول
CREATE TABLE IF NOT EXISTS user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES app_users(id),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
);

-- 5. الورشات
CREATE TABLE IF NOT EXISTS workshops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    name TEXT NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    UNIQUE (id, organization_id)
);

-- 6. صناديق كل ورشة
CREATE TABLE IF NOT EXISTS cashboxes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    workshop_id UUID NOT NULL,
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'SYP')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    FOREIGN KEY (workshop_id, organization_id)
        REFERENCES workshops(id, organization_id),

    UNIQUE (workshop_id, currency),
    UNIQUE (id, organization_id)
);

-- 7. التصنيفات العامة وتصنيفات الورشات
CREATE TABLE IF NOT EXISTS categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    workshop_id UUID,
    name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('general', 'workshop')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,

    FOREIGN KEY (workshop_id, organization_id)
        REFERENCES workshops(id, organization_id),

    CHECK (
        (scope = 'general' AND workshop_id IS NULL)
        OR
        (scope = 'workshop' AND workshop_id IS NOT NULL)
    ),

    UNIQUE (id, organization_id)
);

-- 8. الإيرادات والمصروفات
CREATE TABLE IF NOT EXISTS financial_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    workshop_id UUID NOT NULL,
    cashbox_id UUID NOT NULL,
    category_id UUID,
    transaction_type TEXT NOT NULL
        CHECK (transaction_type IN ('income', 'expense')),
    amount NUMERIC(20, 2) NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'SYP')),
    description TEXT,
    transaction_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,

    FOREIGN KEY (workshop_id, organization_id)
        REFERENCES workshops(id, organization_id),

    FOREIGN KEY (cashbox_id, organization_id)
        REFERENCES cashboxes(id, organization_id),

    FOREIGN KEY (category_id, organization_id)
        REFERENCES categories(id, organization_id),

    UNIQUE (id, organization_id)
);
-- 9. التحويلات بين الصناديق
CREATE TABLE IF NOT EXISTS cash_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    from_cashbox_id UUID NOT NULL,
    to_cashbox_id UUID NOT NULL,
    amount_out NUMERIC(20, 2) NOT NULL CHECK (amount_out > 0),
    amount_in NUMERIC(20, 2) NOT NULL CHECK (amount_in > 0),
    description TEXT,
    transfer_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by UUID REFERENCES app_users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,

    FOREIGN KEY (from_cashbox_id, organization_id)
        REFERENCES cashboxes(id, organization_id),

    FOREIGN KEY (to_cashbox_id, organization_id)
        REFERENCES cashboxes(id, organization_id),

    CHECK (from_cashbox_id <> to_cashbox_id)
);

-- 10. صور ومرفقات الحركات
CREATE TABLE IF NOT EXISTS transaction_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    transaction_id UUID NOT NULL,
    file_url TEXT NOT NULL,
    file_name TEXT,
    file_size_bytes BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    FOREIGN KEY (transaction_id, organization_id)
        REFERENCES financial_transactions(id, organization_id)
        ON DELETE CASCADE
);

-- 11. سجل العمليات المهمة
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id),
    user_id UUID REFERENCES app_users(id),
    action TEXT NOT NULL,
    table_name TEXT NOT NULL,
    record_id UUID,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. فهارس لتسريع البحث
CREATE INDEX IF NOT EXISTS idx_members_user
    ON organization_members(user_id);

CREATE INDEX IF NOT EXISTS idx_workshops_org
    ON workshops(organization_id);

CREATE INDEX IF NOT EXISTS idx_cashboxes_workshop
    ON cashboxes(workshop_id);

CREATE INDEX IF NOT EXISTS idx_transactions_workshop_date
    ON financial_transactions(workshop_id, transaction_date);

CREATE INDEX IF NOT EXISTS idx_transactions_org
    ON financial_transactions(organization_id);

CREATE INDEX IF NOT EXISTS idx_transfers_org_date
    ON cash_transfers(organization_id, transfer_date);

CREATE INDEX IF NOT EXISTS idx_attachments_transaction
    ON transaction_attachments(transaction_id);

-- 13. أرصدة صناديق الورشات
-- الإيرادات تزيد الرصيد والمصروفات تنقصه.
-- التحويلات تنقص صندوق المصدر وتزيد صندوق الوجهة.

CREATE OR REPLACE VIEW cashbox_balances AS
SELECT
    c.id AS cashbox_id,
    c.organization_id,
    c.workshop_id,
    c.currency,
    COALESCE(SUM(movement.amount_change), 0)::NUMERIC(20, 2)
        AS balance
FROM cashboxes c
LEFT JOIN (
    SELECT
        cashbox_id,
        amount AS amount_change
    FROM financial_transactions
    WHERE transaction_type = 'income'
      AND deleted_at IS NULL

    UNION ALL

    SELECT
        cashbox_id,
        -amount AS amount_change
    FROM financial_transactions
    WHERE transaction_type = 'expense'
      AND deleted_at IS NULL

    UNION ALL

    SELECT
        from_cashbox_id AS cashbox_id,
        -amount_out AS amount_change
    FROM cash_transfers
    WHERE deleted_at IS NULL

    UNION ALL

    SELECT
        to_cashbox_id AS cashbox_id,
        amount_in AS amount_change
    FROM cash_transfers
    WHERE deleted_at IS NULL
) movement ON movement.cashbox_id = c.id
GROUP BY
    c.id,
    c.organization_id,
    c.workshop_id,
    c.currency;

-- 14. الصندوق العام للشركة:
-- مجموع صناديق الورشات، وليس صندوقاً مستقلاً.

CREATE OR REPLACE VIEW organization_cashbox_totals AS
SELECT
    organization_id,
    currency,
    SUM(balance)::NUMERIC(20, 2) AS total_balance
FROM cashbox_balances
GROUP BY organization_id, currency;

-- نهاية الإصدار الأول
