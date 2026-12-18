# Incremental database migrations

Apply these files in numeric order after `database/schema.sql`, `database/002-organization-state.sql`, and `database/schema-v2.sql` on the dedicated Neon test branch only:

1. `010_account_login_names.sql`
2. `011_subaccounts_email_nullable.sql`
3. `012_zero_value_transactions.sql`
4. `013_cross_identity_uniqueness.sql`
5. `014_zero_value_exchanges.sql`
6. `015_legacy_document_store.sql`
7. `016_drive_bridge_registry.sql`
8. `017_auth_recovery_codes.sql`
9. `018_login_rate_limits.sql`

Do not skip a migration or run them out of order. Take a fresh backup first. None of these files should be applied to the production database until the test branch has passed the full migration and application checks.
